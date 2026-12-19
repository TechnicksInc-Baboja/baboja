import hashlib
import hmac
import json
from decimal import Decimal
from unittest.mock import patch

from django.conf import settings
from django.contrib.auth import get_user_model
from django.utils import timezone
from rest_framework.test import APITestCase

from accounts.models import (
    AuditLog,
    StaffPermission,
    StaffPermissionAssignment,
    StaffProfile,
)
from marketplace.models import Notification
from transactions.models import Transaction, Wallet
from transactions.paystack import PaystackAmbiguousError, PaystackRejectedError, TransferResult

User = get_user_model()

WITHDRAW_URL = "/api/wallet/withdraw/"
WEBHOOK_URL = "/api/paystack/webhook/"
FINALIZE_URL = "/api/admin/wallets/{wallet}/withdrawals/{transaction}/finalize-otp/"
RESEND_URL = "/api/admin/wallets/{wallet}/withdrawals/{transaction}/resend-otp/"
IDEMPOTENCY_KEY = "wd-otp-regression"


class WithdrawalOtpFlowTests(APITestCase):
    def setUp(self):
        self.owner = User.objects.create_user(
            email="otp-owner@test.com",
            username="otp-owner",
            password="testpass123",
            is_buyer=True,
        )
        self.admin = User.objects.create_superuser(
            email="otp-admin@test.com",
            username="otp-admin",
            password="testpass123",
        )
        self.wallet = Wallet.objects.create(user=self.owner, balance=Decimal("750.00"))
        canonical_request = json.dumps(
            {
                "amount": "250",
                "account_number": "0123456789",
                "bank_code": "058",
                "account_name": "Test User",
            },
            sort_keys=True,
            separators=(",", ":"),
        )
        self.tx = Transaction.objects.create(
            wallet=self.wallet,
            type=Transaction.Type.WITHDRAWAL,
            amount=Decimal("250.00"),
            status=Transaction.Status.PENDING,
            reference="wd_otp_reference",
            withdrawal_idempotency_key=IDEMPOTENCY_KEY,
            withdrawal_request_hash=hashlib.sha256(canonical_request.encode()).hexdigest(),
            withdrawal_recipient_code="RCP_OTP",
            withdrawal_attempted_at=timezone.now(),
            withdrawal_transfer_code="TRF_OTP_CODE",
            withdrawal_provider_status="otp",
            withdrawal_otp_required_at=timezone.now(),
            withdrawal_otp_last_sent_at=timezone.now(),
        )

    def _transaction(self):
        return Transaction.objects.get(pk=self.tx.pk)

    def _withdraw_payload(self):
        return {
            "amount": "250.00",
            "account_number": "0123456789",
            "bank_code": "058",
            "account_name": "Test User",
            "idempotency_key": IDEMPOTENCY_KEY,
        }

    def test_user_retry_reports_otp_without_redispatching(self):
        self.client.force_authenticate(user=self.owner)

        with patch("transactions.views._dispatch_withdrawal") as dispatch:
            response = self.client.post(
                WITHDRAW_URL, self._withdraw_payload(), format="json"
            )

        self.assertEqual(response.status_code, 202)
        self.assertTrue(response.data["transaction"]["otp_required"])
        self.assertEqual(response.data["transaction"]["provider_status"], "otp")
        self.assertIn("business phone", response.data["message"])
        dispatch.assert_not_called()
        self.assertEqual(self._transaction().status, Transaction.Status.PENDING)

    def test_non_staff_cannot_finalize_or_resend_otp(self):
        self.client.force_authenticate(user=self.owner)

        finalize = self.client.post(
            FINALIZE_URL.format(wallet=self.wallet.pk, transaction=self.tx.pk),
            {"otp": "123456"},
            format="json",
        )
        resend = self.client.post(
            RESEND_URL.format(wallet=self.wallet.pk, transaction=self.tx.pk),
            format="json",
        )

        self.assertEqual(finalize.status_code, 403)
        self.assertEqual(resend.status_code, 403)
        self.assertEqual(self._transaction().status, Transaction.Status.PENDING)

    def test_wallet_manager_cannot_finalize_or_resend_otp(self):
        wallet_manager = User.objects.create_user(
            email="otp-manager@test.com",
            username="otp-manager",
            password="testpass123",
            is_staff=True,
        )
        profile = StaffProfile.objects.create(
            user=wallet_manager, role=StaffProfile.Role.FINANCE_OFFICER,
        )
        permission = StaffPermission.objects.get(codename="manage_wallets")
        StaffPermissionAssignment.objects.create(
            staff_profile=profile, permission=permission,
        )
        self.client.force_authenticate(user=wallet_manager)

        finalize = self.client.post(
            FINALIZE_URL.format(wallet=self.wallet.pk, transaction=self.tx.pk),
            {"otp": "123456"},
            format="json",
        )
        resend = self.client.post(
            RESEND_URL.format(wallet=self.wallet.pk, transaction=self.tx.pk),
            format="json",
        )

        self.assertEqual(finalize.status_code, 403)
        self.assertEqual(resend.status_code, 403)
        self.assertEqual(self._transaction().status, Transaction.Status.PENDING)
        self.assertEqual(self._transaction().withdrawal_provider_status, "otp")

    def test_admin_finalization_completes_and_audits_without_otp(self):
        self.client.force_authenticate(user=self.admin)
        with patch(
            "transactions.views_admin.finalize_transfer",
            return_value=TransferResult(
                reference="TRF_OTP",
                fee=Decimal("10.00"),
                status="success",
                transfer_code="TRF_OTP_CODE",
            ),
        ) as finalize:
            response = self.client.post(
                FINALIZE_URL.format(wallet=self.wallet.pk, transaction=self.tx.pk),
                {"otp": "123456"},
                format="json",
            )

        self.assertEqual(response.status_code, 200)
        tx = self._transaction()
        self.assertEqual(tx.status, Transaction.Status.COMPLETED)
        self.assertEqual(tx.withdrawal_provider_status, "success")
        self.assertEqual(tx.fee, Decimal("10.00"))
        self.assertEqual(Wallet.objects.get(pk=self.wallet.pk).balance, Decimal("750.00"))
        finalize.assert_called_once_with(
            "TRF_OTP_CODE", "123456", reference="wd_otp_reference"
        )
        audit = AuditLog.objects.get(action="withdrawal_otp_finalization")
        self.assertNotIn("123456", json.dumps(audit.details))
        self.assertNotIn("123456", audit.description)

    def test_invalid_otp_keeps_reservation_and_allows_correction(self):
        self.client.force_authenticate(user=self.admin)
        with patch(
            "transactions.views_admin.finalize_transfer",
            side_effect=PaystackRejectedError("Invalid OTP"),
        ):
            response = self.client.post(
                FINALIZE_URL.format(wallet=self.wallet.pk, transaction=self.tx.pk),
                {"otp": "000000"},
                format="json",
            )

        self.assertEqual(response.status_code, 400)
        tx = self._transaction()
        self.assertEqual(tx.status, Transaction.Status.PENDING)
        self.assertEqual(tx.withdrawal_provider_status, "otp")
        self.assertIsNone(tx.withdrawal_processing_started_at)
        self.assertEqual(Wallet.objects.get(pk=self.wallet.pk).balance, Decimal("750.00"))

    def test_otp_validation_rejects_non_numeric_input_before_provider_call(self):
        self.client.force_authenticate(user=self.admin)
        with patch("transactions.views_admin.finalize_transfer") as finalize:
            response = self.client.post(
                FINALIZE_URL.format(wallet=self.wallet.pk, transaction=self.tx.pk),
                {"otp": "12ab56"},
                format="json",
            )

        self.assertEqual(response.status_code, 400)
        finalize.assert_not_called()

    def test_pending_finalization_response_does_not_complete_withdrawal(self):
        self.client.force_authenticate(user=self.admin)
        with patch(
            "transactions.views_admin.finalize_transfer",
            return_value=TransferResult(
                reference="TRF_OTP",
                fee=Decimal("0.00"),
                status="pending",
                transfer_code="TRF_OTP_CODE",
            ),
        ):
            response = self.client.post(
                FINALIZE_URL.format(wallet=self.wallet.pk, transaction=self.tx.pk),
                {"otp": "123456"},
                format="json",
            )

        self.assertEqual(response.status_code, 202)
        tx = self._transaction()
        self.assertEqual(tx.status, Transaction.Status.PENDING)
        self.assertEqual(tx.withdrawal_provider_status, "pending")
        self.assertEqual(Wallet.objects.get(pk=self.wallet.pk).balance, Decimal("750.00"))

    def test_ambiguous_finalization_keeps_claim_for_reconciliation(self):
        self.client.force_authenticate(user=self.admin)
        with patch(
            "transactions.views_admin.finalize_transfer",
            side_effect=PaystackAmbiguousError("timeout"),
        ):
            response = self.client.post(
                FINALIZE_URL.format(wallet=self.wallet.pk, transaction=self.tx.pk),
                {"otp": "123456"},
                format="json",
            )

        self.assertEqual(response.status_code, 503)
        tx = self._transaction()
        self.assertEqual(tx.status, Transaction.Status.PENDING)
        self.assertIsNotNone(tx.withdrawal_processing_started_at)
        self.assertEqual(Wallet.objects.get(pk=self.wallet.pk).balance, Decimal("750.00"))
        audit = AuditLog.objects.get(action="withdrawal_otp_finalization")
        self.assertNotIn("123456", json.dumps(audit.details))

    def test_resend_otp_updates_timestamp_and_notifies_user(self):
        self.client.force_authenticate(user=self.admin)
        previous = self.tx.withdrawal_otp_last_sent_at
        with patch("transactions.views_admin.resend_transfer_otp", return_value=True) as resend:
            response = self.client.post(
                RESEND_URL.format(wallet=self.wallet.pk, transaction=self.tx.pk),
                format="json",
            )

        self.assertEqual(response.status_code, 200)
        tx = self._transaction()
        self.assertGreater(tx.withdrawal_otp_last_sent_at, previous)
        self.assertIsNone(tx.withdrawal_processing_started_at)
        resend.assert_called_once_with("TRF_OTP_CODE")
        notification = Notification.objects.get(
            recipient=self.owner, title="Withdrawal OTP Resent"
        )
        self.assertIn("business phone", notification.message)

    def test_finalize_endpoint_rejects_transaction_from_another_wallet(self):
        other = User.objects.create_user(
            email="other-wallet@test.com",
            username="other-wallet",
            password="testpass123",
        )
        other_wallet = Wallet.objects.create(user=other, balance=Decimal("0.00"))
        self.client.force_authenticate(user=self.admin)

        response = self.client.post(
            FINALIZE_URL.format(wallet=other_wallet.pk, transaction=self.tx.pk),
            {"otp": "123456"},
            format="json",
        )

        self.assertEqual(response.status_code, 404)
        self.assertEqual(self._transaction().status, Transaction.Status.PENDING)


class TransferWebhookTests(APITestCase):
    def setUp(self):
        self.owner = User.objects.create_user(
            email="webhook-owner@test.com",
            username="webhook-owner",
            password="testpass123",
        )
        self.wallet = Wallet.objects.create(user=self.owner, balance=Decimal("750.00"))
        self.tx = Transaction.objects.create(
            wallet=self.wallet,
            type=Transaction.Type.WITHDRAWAL,
            amount=Decimal("250.00"),
            status=Transaction.Status.PENDING,
            reference="wd_webhook_reference",
            withdrawal_attempted_at=timezone.now(),
            withdrawal_transfer_code="TRF_WEBHOOK_CODE",
            withdrawal_provider_status="otp",
            withdrawal_otp_required_at=timezone.now(),
        )

    def _post_event(self, event):
        body = json.dumps({
            "event": event,
            "data": {"reference": "wd_webhook_reference"},
        }).encode()
        signature = hmac.new(
            settings.PAYSTACK_SECRET_KEY.encode(), body, hashlib.sha256
        ).hexdigest()
        return self.client.post(
            WEBHOOK_URL,
            body,
            content_type="application/json",
            HTTP_X_PAYSTACK_SIGNATURE=signature,
        )

    @patch("transactions.views.verify_transfer")
    def test_verified_success_webhook_completes_pending_otp(self, verify):
        verify.return_value = {
            "status": "success",
            "reference": "TRF_WEBHOOK",
            "transfer_code": "TRF_WEBHOOK_CODE",
            "fee": 1000,
        }

        response = self._post_event("transfer.success")

        self.assertEqual(response.status_code, 200)
        tx = Transaction.objects.get(pk=self.tx.pk)
        self.assertEqual(tx.status, Transaction.Status.COMPLETED)
        self.assertEqual(tx.withdrawal_provider_status, "success")
        self.assertEqual(tx.reference, "TRF_WEBHOOK")
        self.assertEqual(Wallet.objects.get(pk=self.wallet.pk).balance, Decimal("750.00"))

    @patch("transactions.views.verify_transfer")
    def test_verified_failed_webhook_returns_reserved_funds(self, verify):
        verify.return_value = {"status": "failed"}

        response = self._post_event("transfer.failed")

        self.assertEqual(response.status_code, 200)
        tx = Transaction.objects.get(pk=self.tx.pk)
        self.assertEqual(tx.status, Transaction.Status.FAILED)
        self.assertEqual(tx.withdrawal_provider_status, "failed")
        self.assertEqual(Wallet.objects.get(pk=self.wallet.pk).balance, Decimal("1000.00"))

    @patch("transactions.views.verify_transfer", side_effect=RuntimeError(" unavailable "))
    def test_webhook_verification_failure_is_retryable_and_does_not_mutate(self, verify):
        response = self._post_event("transfer.success")

        self.assertEqual(response.status_code, 503)
        tx = Transaction.objects.get(pk=self.tx.pk)
        self.assertEqual(tx.status, Transaction.Status.PENDING)
        self.assertEqual(tx.withdrawal_provider_status, "otp")
        self.assertEqual(Wallet.objects.get(pk=self.wallet.pk).balance, Decimal("750.00"))
