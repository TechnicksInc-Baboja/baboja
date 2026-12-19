"""Regression tests for wallet/paystack security fixes.

Covers:
* the Paystack callback no longer reflects an attacker-controlled
  ``frontend_url`` into HTML/JS (reflected XSS / open redirect);
* withdrawals reserve funds atomically before calling Paystack, so a failed
  transfer is compensated and concurrent requests cannot overdraw.
"""
from decimal import Decimal
import itertools
import threading
from unittest import skipUnless
from unittest.mock import Mock, patch

import requests
from django.conf import settings
from django.contrib.auth import get_user_model
from django.db import close_old_connections, connection
from django.test import SimpleTestCase, TestCase, TransactionTestCase, override_settings
from rest_framework.test import APIClient, APITestCase

from transactions.models import Transaction, Wallet
from transactions.paystack import (
    PAYSTACK_FINALIZE_TRANSFER_URL,
    PAYSTACK_RESEND_TRANSFER_OTP_URL,
    PaystackAmbiguousError,
    PaystackRejectedError,
    PaystackTransferNotFoundError,
    TransferResult,
    create_transfer_recipient,
    finalize_transfer,
    initiate_transfer,
    names_match,
    resend_transfer_otp,
    safe_paystack_error_message,
    verify_transfer,
)
from transactions.utils import MAX_WALLET_AMOUNT, parse_wallet_amount

User = get_user_model()

CALLBACK_URL = "/api/paystack/callback/"
WITHDRAW_URL = "/api/wallet/withdraw/"
DEPOSIT_URL = "/api/wallet/deposit/"

WITHDRAW_PAYLOAD = {
    "amount": "250.00",
    "account_number": "0123456789",
    "bank_code": "058",
    "account_name": "Test User",
    "idempotency_key": "wallet-withdraw-test",
}


class PaystackCallbackRedirectTests(TestCase):
    """The callback must never honour an origin we did not configure."""

    def test_untrusted_frontend_url_falls_back_to_trusted_setting(self):
        response = self.client.get(
            CALLBACK_URL,
            {"frontend_url": "https://evil.example"},
        )

        body = response.content.decode()
        self.assertEqual(response.status_code, 200)
        self.assertNotIn("evil.example", body)
        self.assertIn(settings.FRONTEND_URL, body)

    def test_javascript_scheme_is_rejected(self):
        response = self.client.get(
            CALLBACK_URL,
            {"frontend_url": "javascript:alert(1)"},
        )

        body = response.content.decode()
        self.assertNotIn("javascript:alert", body)
        self.assertIn(settings.FRONTEND_URL, body)

    @override_settings(FRONTEND_ALLOWED_ORIGINS="https://app.example.com")
    def test_allowlisted_origin_is_honoured(self):
        response = self.client.get(
            CALLBACK_URL,
            {"frontend_url": "https://app.example.com"},
        )

        body = response.content.decode()
        self.assertIn("https://app.example.com/wallet?deposit=failed", body)

    @override_settings(FRONTEND_ALLOWED_ORIGINS="https://app.example.com")
    def test_markup_in_allowlisted_path_is_escaped(self):
        payload = 'https://app.example.com/"><script>alert(1)</script>'
        response = self.client.get(CALLBACK_URL, {"frontend_url": payload})

        body = response.content.decode()
        # The raw attribute/script break-out must not survive.
        self.assertNotIn("</script>alert(1)", body)
        # It is HTML-escaped in the meta tag ...
        self.assertIn("&quot;&gt;&lt;script&gt;", body)
        # ... and quote/`</`-escaped in the JS string.
        self.assertIn('\\"><script>alert(1)', body)
        self.assertIn("<\\/script>", body)


class WalletAmountParsingTests(SimpleTestCase):
    def test_accepts_storage_limit_and_normalizes_to_cents(self):
        self.assertEqual(
            parse_wallet_amount("9999999999.99"),
            MAX_WALLET_AMOUNT,
        )
        self.assertEqual(parse_wallet_amount("1"), Decimal("1.00"))


class WalletDepositUrlTests(APITestCase):
    """Deposits must not hand Paystack an arbitrary redirect target."""

    def setUp(self):
        self.user = User.objects.create_user(
            email="depositor@test.com",
            password="testpass123",
            username="depositor",
            is_buyer=True,
        )
        self.client.force_authenticate(user=self.user)

    @patch("transactions.views.initialize_transaction")
    def test_untrusted_frontend_url_is_ignored(self, mock_initialize):
        mock_initialize.return_value = ("https://paystack.test/auth", "ref_1", "code_1")

        response = self.client.post(
            DEPOSIT_URL,
            {"amount": "100.00", "frontend_url": "https://evil.example"},
            format="json",
        )

        self.assertEqual(response.status_code, 200)
        callback_url = mock_initialize.call_args.kwargs["callback_url"]
        self.assertTrue(callback_url.startswith(settings.FRONTEND_URL))
        self.assertNotIn("evil.example", callback_url)

    @patch("transactions.views.initialize_transaction")
    def test_unsafe_amounts_are_rejected_before_paystack(self, mock_initialize):
        unsafe_amounts = (
            "NaN",
            "Infinity",
            "-Infinity",
            "1.001",
            "10000000000.00",
            "1" * 65,
            "1e1000000",
            "1e-1000000",
        )

        for amount in unsafe_amounts:
            with self.subTest(amount=amount):
                response = self.client.post(
                    DEPOSIT_URL,
                    {"amount": amount},
                    format="json",
                )
                self.assertEqual(response.status_code, 400, response.data)

        mock_initialize.assert_not_called()
        self.assertFalse(Transaction.objects.exists())


class PaystackTransferClassificationTests(SimpleTestCase):
    """``initiate_transfer`` must tell "rejected" apart from "unknown"."""

    def _response(self, status_code=200, payload=None):
        response = Mock()
        response.status_code = status_code
        response.json.return_value = payload or {
            "status": True,
            "data": {"reference": "TRF_1", "status": "success"},
        }
        if status_code >= 400:
            response.raise_for_status.side_effect = requests.HTTPError(
                f"{status_code} error", response=response
            )
        else:
            response.raise_for_status.return_value = None
        return response

    @patch("transactions.paystack.requests.post")
    def test_timeout_is_ambiguous(self, mock_post):
        mock_post.side_effect = requests.Timeout("timed out")

        with self.assertRaises(PaystackAmbiguousError):
            initiate_transfer(Decimal("10.00"), "RCP_1", reference="wd_1")

    @patch("transactions.paystack.requests.post")
    def test_connection_error_is_ambiguous(self, mock_post):
        mock_post.side_effect = requests.ConnectionError("reset")

        with self.assertRaises(PaystackAmbiguousError):
            initiate_transfer(Decimal("10.00"), "RCP_1", reference="wd_1")

    @patch("transactions.paystack.requests.post")
    def test_server_error_is_ambiguous(self, mock_post):
        mock_post.return_value = self._response(502)

        with self.assertRaises(PaystackAmbiguousError):
            initiate_transfer(Decimal("10.00"), "RCP_1", reference="wd_1")

    @patch("transactions.paystack.requests.post")
    def test_http_408_is_ambiguous(self, mock_post):
        mock_post.return_value = self._response(408)

        with self.assertRaises(PaystackAmbiguousError):
            initiate_transfer(Decimal("10.00"), "RCP_1", reference="wd_1")

    @patch("transactions.paystack.requests.post")
    def test_client_error_is_rejected(self, mock_post):
        mock_post.return_value = self._response(400)

        with self.assertRaises(PaystackRejectedError):
            initiate_transfer(Decimal("10.00"), "RCP_1", reference="wd_1")

    @patch("transactions.paystack.requests.post")
    def test_paystack_status_false_is_rejected(self, mock_post):
        mock_post.return_value = self._response(
            200, {"status": False, "message": "Insufficient balance"}
        )

        with self.assertRaises(PaystackRejectedError):
            initiate_transfer(Decimal("10.00"), "RCP_1", reference="wd_1")

    @patch("transactions.paystack.requests.post")
    def test_success_sends_reference_and_returns_it(self, mock_post):
        mock_post.return_value = self._response()

        result = initiate_transfer(Decimal("10.00"), "RCP_1", reference="wd_1")

        self.assertEqual(
            result,
            TransferResult(reference="TRF_1", fee=Decimal("0.00"), status="success"),
        )
        self.assertEqual(mock_post.call_args.kwargs["json"]["reference"], "wd_1")
        self.assertEqual(mock_post.call_args.kwargs["timeout"], 30)

    @patch("transactions.paystack.requests.post")
    def test_otp_response_preserves_provider_state_and_transfer_code(self, mock_post):
        mock_post.return_value = self._response(
            200,
            {
                "status": True,
                "data": {
                    "reference": "TRF_OTP",
                    "status": "otp",
                    "transfer_code": "TRF_OTP_CODE",
                },
            },
        )

        result = initiate_transfer(Decimal("10.00"), "RCP_1", reference="wd_otp")

        self.assertEqual(result.status, "otp")
        self.assertEqual(result.transfer_code, "TRF_OTP_CODE")
        self.assertEqual(result.reference, "TRF_OTP")

    @patch("transactions.paystack.requests.post")
    def test_missing_provider_status_is_ambiguous(self, mock_post):
        mock_post.return_value = self._response(
            200, {"status": True, "data": {"reference": "TRF_UNKNOWN"}}
        )

        with self.assertRaises(PaystackAmbiguousError):
            initiate_transfer(Decimal("10.00"), "RCP_1", reference="wd_unknown")

    @patch("transactions.paystack.requests.post")
    def test_finalize_posts_otp_for_the_bound_transfer(self, mock_post):
        mock_post.return_value = self._response(
            200,
            {
                "status": True,
                "data": {
                    "reference": "TRF_OTP",
                    "status": "success",
                    "transfer_code": "TRF_OTP_CODE",
                },
            },
        )

        result = finalize_transfer(
            "TRF_OTP_CODE", "123456", reference="wd_otp"
        )

        self.assertEqual(result.status, "success")
        self.assertEqual(mock_post.call_args.args[0], PAYSTACK_FINALIZE_TRANSFER_URL)
        self.assertEqual(
            mock_post.call_args.kwargs["json"],
            {"transfer_code": "TRF_OTP_CODE", "otp": "123456"},
        )

    @patch("transactions.paystack.requests.post")
    def test_resend_otp_posts_transfer_code_and_reason(self, mock_post):
        mock_post.return_value = self._response(
            200, {"status": True, "data": {"message": "OTP sent"}}
        )

        self.assertTrue(resend_transfer_otp("TRF_OTP_CODE"))

        self.assertEqual(mock_post.call_args.args[0], PAYSTACK_RESEND_TRANSFER_OTP_URL)
        self.assertEqual(
            mock_post.call_args.kwargs["json"],
            {"transfer_code": "TRF_OTP_CODE", "reason": "resend_otp"},
        )


class PaystackTransferVerificationTests(SimpleTestCase):
    @patch("transactions.paystack.requests.get")
    def test_explicit_missing_transfer_response_is_classified(self, mock_get):
        response = Mock()
        response.status_code = 404
        response.json.return_value = {
            "status": False,
            "message": "Transfer not found",
        }
        response.raise_for_status.side_effect = requests.HTTPError(
            "404 Not Found", response=response,
        )
        mock_get.return_value = response

        with self.assertRaises(PaystackTransferNotFoundError):
            verify_transfer("wd_missing")

    @patch("transactions.paystack.requests.get")
    def test_explicit_missing_transfer_api_result_is_classified(self, mock_get):
        response = Mock()
        response.status_code = 200
        response.json.return_value = {
            "status": False,
            "message": "Transfer reference does not exist",
        }
        response.raise_for_status.return_value = None
        mock_get.return_value = response

        with self.assertRaises(PaystackTransferNotFoundError):
            verify_transfer("wd_missing")

    @patch("transactions.paystack.requests.get")
    def test_generic_not_found_response_is_not_treated_as_safe_to_retry(self, mock_get):
        response = Mock()
        response.status_code = 404
        response.json.return_value = {"message": "Endpoint not found"}
        response.raise_for_status.side_effect = requests.HTTPError(
            "404 Not Found", response=response,
        )
        mock_get.return_value = response

        with self.assertRaises(requests.HTTPError):
            verify_transfer("wd_missing")


class CreateTransferRecipientTests(SimpleTestCase):
    """Withdrawals must verify the account holder's name first."""

    def _response(self, payload):
        response = Mock()
        response.json.return_value = payload
        response.raise_for_status.return_value = None
        return response

    @patch("transactions.paystack.requests.post")
    @patch("transactions.paystack.requests.get")
    def test_matching_name_creates_recipient_with_resolved_name(self, mock_get, mock_post):
        mock_get.return_value = self._response(
            {"status": True, "data": {"account_name": "TEST USER"}}
        )
        mock_post.return_value = self._response(
            {"status": True, "data": {"recipient_code": "RCP_1"}}
        )

        code = create_transfer_recipient("Test User", "0123456789", "058")

        self.assertEqual(code, "RCP_1")
        self.assertEqual(mock_post.call_args.kwargs["json"]["name"], "TEST USER")

    @patch("transactions.paystack.requests.post")
    @patch("transactions.paystack.requests.get")
    def test_mismatched_name_is_rejected_before_creating_recipient(self, mock_get, mock_post):
        mock_get.return_value = self._response(
            {"status": True, "data": {"account_name": "JOHN DOE"}}
        )

        with self.assertLogs("transactions.paystack", level="WARNING") as logs:
            with self.assertRaises(ValueError) as ctx:
                create_transfer_recipient("Jane Smith", "0123456789", "058")

        self.assertIn("does not match", str(ctx.exception))
        self.assertIn("account_verification", logs.output[0])
        self.assertIn("error_type=ValueError", logs.output[0])
        self.assertNotIn("JOHN DOE", logs.output[0])
        mock_post.assert_not_called()

    @patch("transactions.paystack.requests.get")
    def test_account_verification_failure_logs_stage_without_account_details(self, mock_get):
        response = self._response({"message": "Account 0123456789 was not found."})
        response.status_code = 400
        response.raise_for_status.side_effect = requests.HTTPError(
            "400 response", response=response,
        )
        mock_get.return_value = response

        with self.assertLogs("transactions.paystack", level="WARNING") as logs:
            with self.assertRaises(requests.HTTPError):
                create_transfer_recipient("Test User", "0123456789", "035")

        self.assertIn("account_verification", logs.output[0])
        self.assertIn("error_type=HTTPError", logs.output[0])
        self.assertIn("http_status=400", logs.output[0])
        self.assertNotIn("0123456789", logs.output[0])
        self.assertNotIn("Test User", logs.output[0])

    @patch("transactions.paystack.requests.post")
    @patch("transactions.paystack.requests.get")
    def test_recipient_creation_failure_logs_stage_without_account_details(
        self, mock_get, mock_post,
    ):
        mock_get.return_value = self._response(
            {"status": True, "data": {"account_name": "TEST USER"}}
        )
        response = self._response({"message": "Recipient rejected"})
        response.status_code = 403
        response.raise_for_status.side_effect = requests.HTTPError(
            "403 response", response=response,
        )
        mock_post.return_value = response

        with self.assertLogs("transactions.paystack", level="WARNING") as logs:
            with self.assertRaises(requests.HTTPError):
                create_transfer_recipient("Test User", "0123456789", "035")

        self.assertIn("recipient_creation", logs.output[0])
        self.assertIn("error_type=HTTPError", logs.output[0])
        self.assertIn("http_status=403", logs.output[0])
        self.assertNotIn("0123456789", logs.output[0])
        self.assertNotIn("Test User", logs.output[0])

    def test_names_match_tolerates_middle_names_and_case(self):
        self.assertTrue(names_match("john doe", "John Paul Doe"))
        self.assertFalse(names_match("Jon Doe", "John Doe"))
        self.assertFalse(names_match("", "John Doe"))

    def test_names_match_rejects_a_single_shared_name_with_extra_names(self):
        self.assertFalse(names_match("John", "John Smith"))
        self.assertFalse(names_match("John Smith", "John"))
        self.assertTrue(names_match("John", "JOHN"))


class PaystackFailureMessageTests(SimpleTestCase):
    def test_provider_message_does_not_expose_account_numbers_or_request_url(self):
        response = Mock()
        response.status_code = 400
        response.json.return_value = {
            "message": "Account 0123456789 is invalid. See https://paystack.test/account."
        }
        error = requests.HTTPError(
            "400 Client Error for https://paystack.test/bank/resolve?account_number=0123456789",
            response=response,
        )

        message = safe_paystack_error_message(error, "Verification failed.")

        self.assertEqual(
            message,
            "Account [number removed] is invalid. See [link removed]",
        )
        self.assertNotIn("0123456789", message)
        self.assertNotIn("https://", message)

    def test_authentication_failure_points_to_dashboard_configuration(self):
        response = Mock()
        response.status_code = 401
        error = requests.HTTPError("401 Unauthorized", response=response)

        message = safe_paystack_error_message(error, "Verification failed.")

        self.assertIn("Paystack dashboard", message)
        self.assertNotIn("Bearer", message)


class WalletWithdrawTests(APITestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email="withdrawer@test.com",
            password="testpass123",
            username="withdrawer",
            is_buyer=True,
        )
        self.wallet = Wallet.objects.create(
            user=self.user, balance=Decimal("1000.00")
        )
        self.client.force_authenticate(user=self.user)

    def _balance(self):
        return Wallet.objects.get(pk=self.wallet.pk).balance

    @patch("transactions.views._dispatch_withdrawal", return_value=True)
    def test_withdrawal_reserves_funds_and_queues_transfer(self, mock_dispatch):
        response = self.client.post(WITHDRAW_URL, WITHDRAW_PAYLOAD, format="json")

        self.assertEqual(response.status_code, 202)
        self.assertEqual(self._balance(), Decimal("750.00"))
        tx = Transaction.objects.get(wallet=self.wallet, type=Transaction.Type.WITHDRAWAL)
        self.assertEqual(tx.status, Transaction.Status.PENDING)
        self.assertTrue(tx.reference.startswith("wd_"))
        self.assertTrue(tx.withdrawal_encrypted_details)
        self.assertNotIn("0123456789", tx.withdrawal_encrypted_details)
        mock_dispatch.assert_called_once_with(tx.pk)

    @patch(
        "transactions.tasks.create_transfer_recipient",
        side_effect=ValueError("The account name does not match this bank account."),
    )
    @patch("transactions.views._dispatch_withdrawal")
    def test_synchronous_failure_returns_failed_transaction_and_reason(
        self, mock_dispatch, mock_create_recipient
    ):
        from transactions.tasks import process_withdrawal

        mock_dispatch.side_effect = lambda tx_id: bool(process_withdrawal.run(tx_id))

        response = self.client.post(WITHDRAW_URL, WITHDRAW_PAYLOAD, format="json")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["transaction"]["status"], "failed")
        self.assertEqual(
            response.data["transaction"]["failure_reason"],
            "The account name does not match this bank account.",
        )
        self.assertIn("returned to your wallet", response.data["message"])
        self.assertEqual(self._balance(), Decimal("1000.00"))
        tx = Transaction.objects.get(wallet=self.wallet)
        self.assertIsNone(tx.withdrawal_attempted_at)
        self.assertEqual(tx.withdrawal_encrypted_details, "")
        mock_create_recipient.assert_called_once()

    @patch("transactions.views._dispatch_withdrawal")
    def test_insufficient_balance_never_queues_transfer(self, mock_dispatch):
        self.wallet.balance = Decimal("100.00")
        self.wallet.save(update_fields=("balance",))

        response = self.client.post(WITHDRAW_URL, WITHDRAW_PAYLOAD, format="json")

        self.assertEqual(response.status_code, 400)
        mock_dispatch.assert_not_called()
        self.assertEqual(self._balance(), Decimal("100.00"))
        self.assertFalse(
            Transaction.objects.filter(
                wallet=self.wallet, type=Transaction.Type.WITHDRAWAL
            ).exists()
        )

    @patch("transactions.views._dispatch_withdrawal", return_value=False)
    def test_queue_failure_keeps_durable_pending_reservation(self, mock_dispatch):
        response = self.client.post(WITHDRAW_URL, WITHDRAW_PAYLOAD, format="json")

        self.assertEqual(response.status_code, 202)
        self.assertIn("retry automatically", response.data["message"])
        self.assertEqual(self._balance(), Decimal("750.00"))
        tx = Transaction.objects.get(wallet=self.wallet, type=Transaction.Type.WITHDRAWAL)
        self.assertEqual(tx.status, Transaction.Status.PENDING)

    @patch("transactions.views._dispatch_withdrawal")
    def test_funds_are_reserved_before_the_transfer_is_queued(
        self, mock_dispatch
    ):
        observed = {}

        def _inspect(transaction_id):
            tx = Transaction.objects.get(pk=transaction_id)
            observed["tx_status"] = tx.status
            observed["balance"] = Wallet.objects.get(pk=self.wallet.pk).balance
            observed["reference"] = tx.reference
            return True

        mock_dispatch.side_effect = _inspect

        response = self.client.post(WITHDRAW_URL, WITHDRAW_PAYLOAD, format="json")

        self.assertEqual(response.status_code, 202)
        self.assertEqual(observed["tx_status"], Transaction.Status.PENDING)
        self.assertEqual(observed["balance"], Decimal("750.00"))
        self.assertTrue(observed["reference"].startswith("wd_"))

    @patch("transactions.views._dispatch_withdrawal", return_value=True)
    def test_second_withdrawal_beyond_remaining_balance_is_rejected(
        self, mock_dispatch
    ):
        first = self.client.post(
            WITHDRAW_URL,
            {
                **WITHDRAW_PAYLOAD,
                "amount": "600.00",
                "idempotency_key": "withdraw-first",
            },
            format="json",
        )
        second = self.client.post(
            WITHDRAW_URL,
            {
                **WITHDRAW_PAYLOAD,
                "amount": "600.00",
                "idempotency_key": "withdraw-second",
            },
            format="json",
        )

        self.assertEqual(first.status_code, 202)
        self.assertEqual(second.status_code, 400)
        self.assertEqual(self._balance(), Decimal("400.00"))
        self.assertEqual(
            Transaction.objects.filter(
                wallet=self.wallet,
                type=Transaction.Type.WITHDRAWAL,
                status=Transaction.Status.PENDING,
            ).count(),
            1,
        )


class WalletWithdrawIdempotencyTests(APITestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email="idempotent-withdrawer@test.com",
            password="testpass123",
            username="idempotent-withdrawer",
            is_buyer=True,
        )
        self.wallet = Wallet.objects.create(user=self.user, balance=Decimal("1000.00"))
        self.client.force_authenticate(user=self.user)
        self.payload = {**WITHDRAW_PAYLOAD, "idempotency_key": "withdraw-request-123"}

    def _balance(self):
        return Wallet.objects.get(pk=self.wallet.pk).balance

    @patch("transactions.views._dispatch_withdrawal")
    def test_unsafe_amounts_are_rejected_before_reserving_or_dispatching(
        self, mock_dispatch
    ):
        unsafe_amounts = (
            "NaN",
            "Infinity",
            "-Infinity",
            "1.001",
            "10000000000.00",
            "1" * 65,
            "1e1000000",
            "1e-1000000",
        )

        for index, amount in enumerate(unsafe_amounts):
            with self.subTest(amount=amount):
                response = self.client.post(
                    WITHDRAW_URL,
                    {**self.payload, "amount": amount, "idempotency_key": f"unsafe-{index}"},
                    format="json",
                )
                self.assertEqual(response.status_code, 400, response.data)

        mock_dispatch.assert_not_called()
        self.assertEqual(self._balance(), Decimal("1000.00"))
        self.assertFalse(Transaction.objects.exists())

    @patch("transactions.views._dispatch_withdrawal", return_value=True)
    def test_pending_retry_returns_same_withdrawal_without_duplicate_reservation(
        self, mock_dispatch
    ):
        from marketplace.models import Notification

        first = self.client.post(WITHDRAW_URL, self.payload, format="json")
        second = self.client.post(WITHDRAW_URL, self.payload, format="json")

        self.assertEqual(first.status_code, 202)
        self.assertEqual(second.status_code, 202)
        self.assertEqual(first.data["transaction"]["id"], second.data["transaction"]["id"])
        self.assertEqual(self._balance(), Decimal("750.00"))
        self.assertEqual(mock_dispatch.call_count, 1)
        self.assertEqual(
            Transaction.objects.filter(wallet=self.wallet, type=Transaction.Type.WITHDRAWAL).count(),
            1,
        )
        self.assertEqual(
            Notification.objects.filter(
                recipient=self.user,
                type=Notification.Type.WALLET_WITHDRAWAL,
            ).count(),
            0,
        )

    @patch("transactions.views._dispatch_withdrawal", return_value=True)
    def test_same_key_with_different_details_is_rejected(
        self, mock_dispatch
    ):
        first = self.client.post(WITHDRAW_URL, self.payload, format="json")
        changed = self.client.post(
            WITHDRAW_URL,
            {**self.payload, "account_number": "0987654321"},
            format="json",
        )

        self.assertEqual(first.status_code, 202)
        self.assertEqual(changed.status_code, 409)
        self.assertEqual(self._balance(), Decimal("750.00"))
        self.assertEqual(mock_dispatch.call_count, 1)

    @patch("transactions.views._dispatch_withdrawal", return_value=True)
    def test_failed_withdrawal_can_retry_same_key(
        self, mock_dispatch
    ):
        first = self.client.post(WITHDRAW_URL, self.payload, format="json")
        tx = Transaction.objects.get(wallet=self.wallet)
        tx.status = Transaction.Status.FAILED
        tx.withdrawal_failure_reason = "Previous verification failed."
        tx.save(update_fields=("status", "withdrawal_failure_reason"))
        Wallet.objects.filter(pk=self.wallet.pk).update(balance=Decimal("1000.00"))
        second = self.client.post(WITHDRAW_URL, self.payload, format="json")

        self.assertEqual(first.status_code, 202)
        self.assertEqual(second.status_code, 202)
        self.assertEqual(self._balance(), Decimal("750.00"))
        self.assertEqual(mock_dispatch.call_count, 2)
        tx = Transaction.objects.get(wallet=self.wallet)
        self.assertEqual(tx.status, Transaction.Status.PENDING)
        self.assertEqual(tx.withdrawal_failure_reason, "")
        self.assertTrue(tx.reference.startswith("wd_"))

    @patch("transactions.views._dispatch_withdrawal")
    def test_invalid_idempotency_key_is_rejected_before_paystack(
        self, mock_dispatch
    ):
        missing_key_payload = {
            key: value
            for key, value in WITHDRAW_PAYLOAD.items()
            if key != "idempotency_key"
        }
        missing_key_response = self.client.post(
            WITHDRAW_URL, missing_key_payload, format="json"
        )
        response = self.client.post(
            WITHDRAW_URL,
            {**WITHDRAW_PAYLOAD, "idempotency_key": "x" * 65},
            format="json",
        )

        self.assertEqual(missing_key_response.status_code, 400)
        self.assertIn("idempotency_key", missing_key_response.data)
        self.assertEqual(response.status_code, 400)
        self.assertIn("idempotency_key", response.data)
        mock_dispatch.assert_not_called()
        self.assertEqual(self._balance(), Decimal("1000.00"))

    @patch("transactions.views._dispatch_withdrawal", return_value=True)
    def test_idempotency_key_is_scoped_to_the_wallet(
        self, mock_dispatch
    ):
        other = User.objects.create_user(
            email="other-idempotent@test.com",
            password="testpass123",
            username="other-idempotent",
            is_buyer=True,
        )
        Wallet.objects.create(user=other, balance=Decimal("1000.00"))

        first = self.client.post(WITHDRAW_URL, self.payload, format="json")
        self.client.force_authenticate(user=other)
        second = self.client.post(WITHDRAW_URL, self.payload, format="json")

        self.assertEqual(first.status_code, 202)
        self.assertEqual(second.status_code, 202)
        self.assertNotEqual(first.data["transaction"]["id"], second.data["transaction"]["id"])
        self.assertEqual(mock_dispatch.call_count, 2)


@skipUnless(connection.vendor == "postgresql", "Row locking requires PostgreSQL")
class WalletWithdrawConcurrencyTests(TransactionTestCase):
    """Prove the wallet lock on a real PostgreSQL database.

    SQLite ignores ``select_for_update`` and serialises writers, so this test
    is skipped there; run it against Postgres before deploying.
    """

    def test_concurrent_retries_with_same_key_make_one_reservation(self):
        user = User.objects.create_user(
            email="concurrent-idempotent@test.com",
            password="testpass123",
            username="concurrent-idempotent",
            is_buyer=True,
        )
        wallet = Wallet.objects.create(user=user, balance=Decimal("1000.00"))
        statuses = []
        barrier = threading.Barrier(2)

        def _withdraw():
            close_old_connections()
            try:
                client = APIClient()
                client.force_authenticate(user=user)
                barrier.wait()
                response = client.post(
                    WITHDRAW_URL,
                    {**WITHDRAW_PAYLOAD, "idempotency_key": "concurrent-request"},
                    format="json",
                )
                statuses.append(response.status_code)
            finally:
                close_old_connections()

        with patch(
            "transactions.views._dispatch_withdrawal", return_value=True
        ) as mock_dispatch:
            threads = [threading.Thread(target=_withdraw) for _ in range(2)]
            for thread in threads:
                thread.start()
            for thread in threads:
                thread.join()

        self.assertEqual(sorted(statuses), [202, 202])
        client = APIClient()
        client.force_authenticate(user=user)
        replay = client.post(
            WITHDRAW_URL,
            {**WITHDRAW_PAYLOAD, "idempotency_key": "concurrent-request"},
            format="json",
        )
        self.assertEqual(replay.status_code, 202)
        self.assertLessEqual(mock_dispatch.call_count, 2)
        wallet.refresh_from_db()
        self.assertEqual(wallet.balance, Decimal("750.00"))
        self.assertEqual(
            Transaction.objects.filter(wallet=wallet, type=Transaction.Type.WITHDRAWAL).count(),
            1,
        )

    def test_two_concurrent_withdrawals_cannot_overdraw(self):
        user = User.objects.create_user(
            email="concurrent@test.com",
            password="testpass123",
            username="concurrent",
            is_buyer=True,
        )
        wallet = Wallet.objects.create(user=user, balance=Decimal("1000.00"))
        statuses = []
        barrier = threading.Barrier(2)
        refs = itertools.count(1)

        def _withdraw():
            close_old_connections()
            try:
                client = APIClient()
                client.force_authenticate(user=user)
                barrier.wait()
                response = client.post(
                    WITHDRAW_URL,
                    {
                        **WITHDRAW_PAYLOAD,
                        "amount": "600.00",
                        "idempotency_key": f"concurrent-request-{next(refs)}",
                    },
                    format="json",
                )
                statuses.append(response.status_code)
            finally:
                close_old_connections()

        with patch("transactions.views._dispatch_withdrawal", return_value=True):
            threads = [threading.Thread(target=_withdraw) for _ in range(2)]
            for thread in threads:
                thread.start()
            for thread in threads:
                thread.join()

        self.assertEqual(sorted(statuses), [202, 400])
        wallet.refresh_from_db()
        self.assertEqual(wallet.balance, Decimal("400.00"))
        self.assertEqual(
            Transaction.objects.filter(
                wallet=wallet,
                type=Transaction.Type.WITHDRAWAL,
                status=Transaction.Status.PENDING,
            ).count(),
            1,
        )
