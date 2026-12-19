from decimal import Decimal
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase

from marketplace.models import Notification
from transactions.models import Transaction, Wallet
from transactions.paystack import PaystackAmbiguousError, PaystackRejectedError, TransferResult
from transactions.tasks import (
    _mark_withdrawal_provider_state,
    dispatch_pending_withdrawals,
    process_withdrawal,
)
from transactions.withdrawals import (
    decrypt_withdrawal_details,
    encrypt_withdrawal_details,
)

User = get_user_model()


class ProcessWithdrawalTaskTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email="async-withdrawer@test.com",
            password="testpass123",
            username="async-withdrawer",
            is_buyer=True,
        )
        self.wallet = Wallet.objects.create(
            user=self.user, balance=Decimal("750.00")
        )
        self.tx = Transaction.objects.create(
            wallet=self.wallet,
            type=Transaction.Type.WITHDRAWAL,
            amount=Decimal("250.00"),
            status=Transaction.Status.PENDING,
            reference="wd_async_reference",
            withdrawal_recipient_code="RCP_1",
        )

    def _transaction(self):
        return Transaction.objects.get(pk=self.tx.pk)

    def test_success_completes_once_without_debiting_again(self):
        with patch(
            "transactions.tasks.initiate_transfer",
            return_value=TransferResult(
                reference="TRF_1",
                fee=Decimal("10.00"),
                status="success",
                transfer_code="TRF_CODE_1",
            ),
        ) as initiate:
            result = process_withdrawal.run(self.tx.pk)

        self.assertEqual(result, "completed")
        tx = self._transaction()
        self.assertEqual(tx.status, Transaction.Status.COMPLETED)
        self.assertEqual(tx.reference, "TRF_1")
        self.assertEqual(tx.fee, Decimal("10.00"))
        self.assertNotEqual(tx.withdrawal_attempted_at, None)
        self.assertEqual(Wallet.objects.get(pk=self.wallet.pk).balance, Decimal("750.00"))
        initiate.assert_called_once_with(
            amount=Decimal("250.00"),
            recipient_code="RCP_1",
            reason=f"Wallet withdrawal by {self.user.email}",
            reference="wd_async_reference",
        )

        self.assertEqual(process_withdrawal.run(self.tx.pk), "not_pending")
        initiate.assert_called_once()

    def test_otp_keeps_funds_reserved_and_notifies_once(self):
        staff = User.objects.create_superuser(
            email="otp-admin@test.com", username="otp-admin", password="testpass123"
        )
        otp_result = TransferResult(
            reference="TRF_OTP",
            fee=Decimal("0.00"),
            status="otp",
            transfer_code="TRF_OTP_CODE",
        )
        with patch(
            "transactions.tasks.initiate_transfer", return_value=otp_result
        ) as initiate:
            result = process_withdrawal.run(self.tx.pk)
            retry_result = process_withdrawal.run(self.tx.pk)

        tx = self._transaction()
        self.assertEqual(result, "awaiting_otp")
        self.assertEqual(retry_result, "already_attempted")
        self.assertEqual(tx.status, Transaction.Status.PENDING)
        self.assertEqual(tx.withdrawal_provider_status, "otp")
        self.assertEqual(tx.withdrawal_transfer_code, "TRF_OTP_CODE")
        self.assertIsNotNone(tx.withdrawal_otp_required_at)
        self.assertIsNotNone(tx.withdrawal_otp_last_sent_at)
        self.assertEqual(Wallet.objects.get(pk=self.wallet.pk).balance, Decimal("750.00"))
        initiate.assert_called_once()

        user_notifications = Notification.objects.filter(
            recipient=self.user,
            type=Notification.Type.WALLET_WITHDRAWAL,
            title="Withdrawal OTP Required",
        )
        self.assertEqual(user_notifications.count(), 1)
        self.assertIn("business phone", user_notifications.get().message)
        self.assertFalse(
            Notification.objects.filter(
                recipient=self.user, title="Withdrawal Successful"
            ).exists()
        )
        staff_notification = Notification.objects.get(
            recipient=staff,
            type=Notification.Type.TRANSACTION_ACTIVITY,
            title="Withdrawal OTP Required",
        )
        self.assertIn("Admin → Wallets", staff_notification.message)

        _mark_withdrawal_provider_state(self.tx.pk, otp_result)
        self.assertEqual(user_notifications.count(), 1)

    def test_pending_provider_state_never_completes_locally(self):
        with patch(
            "transactions.tasks.initiate_transfer",
            return_value=TransferResult(
                reference="TRF_PENDING",
                fee=Decimal("0.00"),
                status="pending",
                transfer_code="TRF_PENDING_CODE",
            ),
        ):
            result = process_withdrawal.run(self.tx.pk)

        tx = self._transaction()
        self.assertEqual(result, "pending_reconciliation")
        self.assertEqual(tx.status, Transaction.Status.PENDING)
        self.assertEqual(tx.withdrawal_provider_status, "pending")
        self.assertEqual(tx.withdrawal_transfer_code, "TRF_PENDING_CODE")
        self.assertEqual(Wallet.objects.get(pk=self.wallet.pk).balance, Decimal("750.00"))
        self.assertFalse(
            Notification.objects.filter(title="Withdrawal Successful").exists()
        )

    def test_provider_failed_state_returns_reserved_funds(self):
        with patch(
            "transactions.tasks.initiate_transfer",
            return_value=TransferResult(
                reference="TRF_FAILED", fee=Decimal("0.00"), status="failed"
            ),
        ):
            result = process_withdrawal.run(self.tx.pk)

        tx = self._transaction()
        self.assertEqual(result, "failed")
        self.assertEqual(tx.status, Transaction.Status.FAILED)
        self.assertEqual(tx.withdrawal_provider_status, "failed")
        self.assertEqual(Wallet.objects.get(pk=self.wallet.pk).balance, Decimal("1000.00"))

    def test_provider_reversed_state_returns_reserved_funds(self):
        with patch(
            "transactions.tasks.initiate_transfer",
            return_value=TransferResult(
                reference="TRF_REVERSED", fee=Decimal("0.00"), status="reversed"
            ),
        ):
            result = process_withdrawal.run(self.tx.pk)

        self.assertEqual(result, "failed")
        self.assertEqual(self._transaction().status, Transaction.Status.FAILED)
        self.assertEqual(Wallet.objects.get(pk=self.wallet.pk).balance, Decimal("1000.00"))

    def test_worker_resolves_bank_and_initiates_transfer_off_request_path(self):
        self.tx.withdrawal_recipient_code = ""
        self.tx.withdrawal_encrypted_details = encrypt_withdrawal_details(
            "Test User", "0123456789", "058"
        )
        self.tx.save(update_fields=(
            "withdrawal_recipient_code", "withdrawal_encrypted_details"
        ))

        with patch(
            "transactions.tasks.create_transfer_recipient",
            return_value="RCP_1",
        ) as create_recipient, patch(
            "transactions.tasks.initiate_transfer",
            return_value=TransferResult(
                reference="TRF_1", fee=Decimal("0.00"), status="success"
            ),
        ) as initiate:
            result = process_withdrawal.run(self.tx.pk)

        self.assertEqual(result, "completed")
        create_recipient.assert_called_once_with(
            name="Test User",
            account_number="0123456789",
            bank_code="058",
        )
        initiate.assert_called_once()
        tx = self._transaction()
        self.assertEqual(tx.withdrawal_encrypted_details, "")
        self.assertEqual(tx.withdrawal_recipient_code, "")

    def test_ambiguous_transfer_keeps_reservation_and_is_not_retried(self):
        with patch(
            "transactions.tasks.initiate_transfer",
            side_effect=PaystackAmbiguousError("timeout"),
        ) as initiate:
            result = process_withdrawal.run(self.tx.pk)
            retry_result = process_withdrawal.run(self.tx.pk)

        tx = self._transaction()
        self.assertEqual(result, "pending_reconciliation")
        self.assertEqual(retry_result, "already_attempted")
        self.assertEqual(tx.status, Transaction.Status.PENDING)
        self.assertIsNone(tx.withdrawal_processing_started_at)
        self.assertIsNotNone(tx.withdrawal_attempted_at)
        self.assertEqual(Wallet.objects.get(pk=self.wallet.pk).balance, Decimal("750.00"))
        initiate.assert_called_once()

    def test_definitive_rejection_returns_reserved_funds(self):
        with patch(
            "transactions.tasks.initiate_transfer",
            side_effect=PaystackRejectedError("rejected"),
        ):
            result = process_withdrawal.run(self.tx.pk)

        tx = self._transaction()
        self.assertEqual(result, "failed")
        self.assertEqual(tx.status, Transaction.Status.FAILED)
        self.assertEqual(tx.withdrawal_failure_reason, "rejected")
        self.assertEqual(tx.withdrawal_recipient_code, "")
        self.assertEqual(Wallet.objects.get(pk=self.wallet.pk).balance, Decimal("1000.00"))

    def test_account_validation_failure_runs_in_worker_and_returns_funds(self):
        self.tx.withdrawal_recipient_code = ""
        self.tx.withdrawal_encrypted_details = encrypt_withdrawal_details(
            "Test User", "0123456789", "058"
        )
        self.tx.save(update_fields=(
            "withdrawal_recipient_code", "withdrawal_encrypted_details"
        ))
        with patch(
            "transactions.tasks.create_transfer_recipient",
            side_effect=ValueError("The account name does not match."),
        ), patch("transactions.tasks.initiate_transfer") as initiate:
            result = process_withdrawal.run(self.tx.pk)

        self.assertEqual(result, "failed")
        failed_tx = self._transaction()
        self.assertEqual(failed_tx.status, Transaction.Status.FAILED)
        self.assertEqual(
            failed_tx.withdrawal_failure_reason,
            "The account name does not match.",
        )
        self.assertEqual(failed_tx.withdrawal_encrypted_details, "")
        self.assertEqual(Wallet.objects.get(pk=self.wallet.pk).balance, Decimal("1000.00"))
        initiate.assert_not_called()

    def test_encrypted_account_details_round_trip_without_plaintext_storage(self):
        encrypted = encrypt_withdrawal_details("Test User", "0123456789", "058")

        self.assertNotIn("0123456789", encrypted)
        self.assertEqual(
            decrypt_withdrawal_details(encrypted),
            {
                "account_name": "Test User",
                "account_number": "0123456789",
                "bank_code": "058",
            },
        )

    def test_dispatcher_requeues_unattempted_pending_withdrawals(self):
        with patch("transactions.tasks.process_withdrawal.delay") as dispatch:
            queued = dispatch_pending_withdrawals.run()

        self.assertEqual(queued, 1)
        dispatch.assert_called_once_with(self.tx.pk)
