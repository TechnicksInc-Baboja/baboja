"""Pending withdrawals must be resolvable after a Paystack timeout.

``WalletWithdrawView`` reserves the money and leaves the row PENDING when the
transfer outcome is unknown. ``reconcile_withdrawals`` is the missing safety
valve: it asks Paystack by reference and either completes the withdrawal or
returns the reserved funds.
"""
from decimal import Decimal
from datetime import timedelta
from unittest.mock import Mock, patch

import requests
from django.contrib.auth import get_user_model
from django.core.management import call_command
from django.test import TestCase
from django.utils import timezone

from marketplace.models import Notification
from transactions.models import Transaction, Wallet
from transactions.paystack import PaystackTransferNotFoundError
from transactions.tasks import dispatch_pending_withdrawals, process_withdrawal

User = get_user_model()

COMMAND = "transactions.management.commands.reconcile_withdrawals.verify_transfer"


class ReconcileWithdrawalsTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email="reconcile@test.com",
            password="testpass123",
            username="reconcile",
            is_buyer=True,
        )
        # The withdrawal has already been reserved: 1000 - 250.
        self.wallet = Wallet.objects.create(user=self.user, balance=Decimal("750.00"))
        self.tx = Transaction.objects.create(
            wallet=self.wallet,
            type=Transaction.Type.WITHDRAWAL,
            amount=Decimal("250.00"),
            status=Transaction.Status.PENDING,
            reference="wd_test_reference",
        )
        Transaction.objects.filter(pk=self.tx.pk).update(
            created_at=timezone.now() - timedelta(minutes=3)
        )

    def _tx(self):
        return Transaction.objects.get(pk=self.tx.pk)

    def _simulate_paystack_408(self):
        Transaction.objects.filter(pk=self.tx.pk).update(
            withdrawal_recipient_code="RCP_1"
        )
        response = Mock()
        response.status_code = 408
        response.raise_for_status.side_effect = requests.HTTPError(
            "408 Request Timeout", response=response
        )

        with patch(
            "transactions.paystack.requests.post", return_value=response
        ) as mock_post:
            result = process_withdrawal.run(self.tx.pk)

        self.assertEqual(result, "pending_reconciliation")
        mock_post.assert_called_once()
        tx = self._tx()
        self.assertEqual(tx.status, Transaction.Status.PENDING)
        self.assertIsNone(tx.withdrawal_processing_started_at)
        self.assertIsNotNone(tx.withdrawal_attempted_at)
        self.assertEqual(Wallet.objects.get(pk=self.wallet.pk).balance, Decimal("750.00"))

    @patch(COMMAND)
    def test_success_completes_without_crediting_again(self, mock_verify):
        mock_verify.return_value = {
            "status": "success",
            "reference": "TRF_1",
            "fee": 1000,
        }

        call_command("reconcile_withdrawals", verbosity=0)

        tx = self._tx()
        self.assertEqual(tx.status, Transaction.Status.COMPLETED)
        self.assertEqual(tx.reference, "TRF_1")
        self.assertEqual(tx.fee, Decimal("10.00"))
        self.assertEqual(Wallet.objects.get(pk=self.wallet.pk).balance, Decimal("750.00"))

    @patch(COMMAND)
    def test_http_408_then_verified_success_completes_without_refund(self, mock_verify):
        self._simulate_paystack_408()
        Transaction.objects.filter(pk=self.tx.pk).update(
            withdrawal_attempted_at=timezone.now() - timedelta(minutes=3)
        )
        mock_verify.return_value = {
            "status": "success",
            "reference": "TRF_408",
            "fee": 1000,
        }

        call_command("reconcile_withdrawals", verbosity=0)

        tx = self._tx()
        self.assertEqual(tx.status, Transaction.Status.COMPLETED)
        self.assertEqual(tx.reference, "TRF_408")
        self.assertEqual(tx.fee, Decimal("10.00"))
        self.assertEqual(Wallet.objects.get(pk=self.wallet.pk).balance, Decimal("750.00"))

    @patch(COMMAND)
    def test_http_408_then_verified_failure_returns_reserved_funds(self, mock_verify):
        self._simulate_paystack_408()
        Transaction.objects.filter(pk=self.tx.pk).update(
            withdrawal_attempted_at=timezone.now() - timedelta(minutes=3)
        )
        mock_verify.return_value = {"status": "failed"}

        call_command("reconcile_withdrawals", verbosity=0)

        tx = self._tx()
        self.assertEqual(tx.status, Transaction.Status.FAILED)
        self.assertEqual(
            tx.withdrawal_failure_reason,
            "Paystack reported this withdrawal as failed.",
        )
        self.assertEqual(Wallet.objects.get(pk=self.wallet.pk).balance, Decimal("1000.00"))

    @patch(COMMAND)
    def test_failed_transfer_returns_the_reserved_funds(self, mock_verify):
        mock_verify.return_value = {"status": "failed"}

        call_command("reconcile_withdrawals", verbosity=0)

        self.assertEqual(self._tx().status, Transaction.Status.FAILED)
        self.assertEqual(
            self._tx().withdrawal_failure_reason,
            "Paystack reported this withdrawal as failed.",
        )
        self.assertEqual(Wallet.objects.get(pk=self.wallet.pk).balance, Decimal("1000.00"))

    @patch(COMMAND)
    def test_still_pending_leaves_the_hold_in_place(self, mock_verify):
        mock_verify.return_value = {"status": "pending"}

        call_command("reconcile_withdrawals", verbosity=0)

        self.assertEqual(self._tx().status, Transaction.Status.PENDING)
        self.assertEqual(Wallet.objects.get(pk=self.wallet.pk).balance, Decimal("750.00"))

    @patch(COMMAND, side_effect=PaystackTransferNotFoundError("Transfer not found"))
    def test_old_missing_transfer_is_reset_for_normal_redispatch(self, mock_verify):
        Transaction.objects.filter(pk=self.tx.pk).update(
            withdrawal_attempted_at=timezone.now() - timedelta(minutes=11),
            withdrawal_recipient_code="RCP_1",
        )

        call_command("reconcile_withdrawals", verbosity=0)

        tx = self._tx()
        self.assertEqual(tx.status, Transaction.Status.PENDING)
        self.assertIsNone(tx.withdrawal_attempted_at)
        self.assertIsNone(tx.withdrawal_processing_started_at)
        self.assertEqual(Wallet.objects.get(pk=self.wallet.pk).balance, Decimal("750.00"))

        with patch("transactions.tasks.process_withdrawal.delay") as dispatch:
            self.assertEqual(dispatch_pending_withdrawals.run(), 1)
        dispatch.assert_called_once_with(self.tx.pk)
        mock_verify.assert_called_once_with(self.tx.reference)

    @patch(COMMAND, side_effect=PaystackTransferNotFoundError("Transfer not found"))
    def test_recent_missing_transfer_is_not_retried_yet(self, mock_verify):
        attempted_at = timezone.now() - timedelta(minutes=5)
        Transaction.objects.filter(pk=self.tx.pk).update(
            withdrawal_attempted_at=attempted_at,
            withdrawal_recipient_code="RCP_1",
        )

        call_command("reconcile_withdrawals", verbosity=0)

        tx = self._tx()
        self.assertEqual(tx.status, Transaction.Status.PENDING)
        self.assertEqual(tx.withdrawal_attempted_at, attempted_at)
        self.assertEqual(Wallet.objects.get(pk=self.wallet.pk).balance, Decimal("750.00"))
        mock_verify.assert_called_once_with(self.tx.reference)

    @patch(COMMAND)
    def test_otp_state_is_recorded_and_notification_is_not_duplicated(self, mock_verify):
        Transaction.objects.filter(pk=self.tx.pk).update(
            withdrawal_attempted_at=timezone.now() - timedelta(minutes=3)
        )
        mock_verify.return_value = {
            "status": "otp",
            "reference": "wd_test_reference",
            "transfer_code": "TRF_OTP_CODE",
        }

        call_command("reconcile_withdrawals", verbosity=0)
        call_command("reconcile_withdrawals", verbosity=0)

        tx = self._tx()
        self.assertEqual(tx.status, Transaction.Status.PENDING)
        self.assertEqual(tx.withdrawal_provider_status, "otp")
        self.assertEqual(tx.withdrawal_transfer_code, "TRF_OTP_CODE")
        self.assertIsNotNone(tx.withdrawal_otp_required_at)
        self.assertEqual(Wallet.objects.get(pk=self.wallet.pk).balance, Decimal("750.00"))
        self.assertEqual(
            Notification.objects.filter(
                recipient=self.user,
                type=Notification.Type.WALLET_WITHDRAWAL,
                title="Withdrawal OTP Required",
            ).count(),
            1,
        )

    @patch(COMMAND)
    def test_legacy_false_completion_is_restored_to_pending_for_otp(self, mock_verify):
        Transaction.objects.filter(pk=self.tx.pk).update(
            status=Transaction.Status.COMPLETED,
            withdrawal_attempted_at=timezone.now() - timedelta(minutes=3),
        )
        mock_verify.return_value = {
            "status": "otp",
            "reference": "wd_test_reference",
            "transfer_code": "TRF_LEGACY_CODE",
        }

        call_command("reconcile_withdrawals", verbosity=0)

        tx = self._tx()
        self.assertEqual(tx.status, Transaction.Status.PENDING)
        self.assertEqual(tx.withdrawal_provider_status, "otp")
        self.assertEqual(tx.withdrawal_transfer_code, "TRF_LEGACY_CODE")
        self.assertEqual(Wallet.objects.get(pk=self.wallet.pk).balance, Decimal("750.00"))

    @patch(COMMAND)
    def test_legacy_false_completion_is_refunded_only_after_verified_failure(self, mock_verify):
        Transaction.objects.filter(pk=self.tx.pk).update(
            status=Transaction.Status.COMPLETED,
            withdrawal_attempted_at=timezone.now() - timedelta(minutes=3),
        )
        mock_verify.return_value = {"status": "failed"}

        call_command("reconcile_withdrawals", verbosity=0)

        tx = self._tx()
        self.assertEqual(tx.status, Transaction.Status.FAILED)
        self.assertEqual(tx.withdrawal_provider_status, "failed")
        self.assertEqual(Wallet.objects.get(pk=self.wallet.pk).balance, Decimal("1000.00"))

    @patch(COMMAND)
    def test_dry_run_reports_without_writing(self, mock_verify):
        mock_verify.return_value = {"status": "failed"}

        call_command("reconcile_withdrawals", "--dry-run", verbosity=0)

        self.assertEqual(self._tx().status, Transaction.Status.PENDING)
        self.assertEqual(Wallet.objects.get(pk=self.wallet.pk).balance, Decimal("750.00"))
