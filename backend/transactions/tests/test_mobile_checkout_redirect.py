"""Mobile checkouts must be able to return to the app.

Paystack only accepts http(s) callback URLs, so a mobile deposit stores the
app's deep link on the transaction and sends Paystack back to this API. The
callback then forwards the browser to that deep link with a status marker. The
wallet is still credited by the backend, never by the redirect itself.
"""
from decimal import Decimal
from unittest.mock import patch

from django.contrib.auth import get_user_model
from rest_framework.test import APITestCase

from transactions.models import Transaction, Wallet

User = get_user_model()

CALLBACK_URL = "/api/paystack/callback/"
DEPOSIT_URL = "/api/wallet/deposit/"


class MobileDepositUrlTests(APITestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email="mobile@test.com",
            password="testpass123",
            username="mobile",
            is_buyer=True,
        )
        self.client.force_authenticate(user=self.user)

    @patch("transactions.views.initialize_transaction")
    def test_mobile_return_url_is_stored_and_paystack_uses_this_api(self, mock_initialize):
        mock_initialize.return_value = ("https://paystack.test/auth", "ref_mobile", "code_1")

        response = self.client.post(
            DEPOSIT_URL,
            {"amount": "500.00", "return_url": "mobile://wallet"},
            format="json",
        )

        self.assertEqual(response.status_code, 200)
        callback_url = mock_initialize.call_args.kwargs["callback_url"]
        self.assertEqual(callback_url, "http://testserver/api/paystack/callback/")
        tx = Transaction.objects.get(reference="ref_mobile")
        self.assertEqual(tx.mobile_return_url, "mobile://wallet")

    @patch("transactions.views.initialize_transaction")
    def test_web_deposit_keeps_the_website_callback(self, mock_initialize):
        mock_initialize.return_value = ("https://paystack.test/auth", "ref_web", "code_1")

        response = self.client.post(
            DEPOSIT_URL, {"amount": "500.00"}, format="json"
        )

        self.assertEqual(response.status_code, 200)
        callback_url = mock_initialize.call_args.kwargs["callback_url"]
        self.assertTrue(callback_url.endswith("/wallet"))
        self.assertNotIn("paystack/callback", callback_url)
        tx = Transaction.objects.get(reference="ref_web")
        self.assertEqual(tx.mobile_return_url, "")

    @patch("transactions.views.initialize_transaction")
    def test_unsupported_return_scheme_is_rejected(self, mock_initialize):
        response = self.client.post(
            DEPOSIT_URL,
            {"amount": "500.00", "return_url": "https://evil.example/wallet"},
            format="json",
        )

        self.assertEqual(response.status_code, 400)
        self.assertIn("return_url", response.data)
        mock_initialize.assert_not_called()
        self.assertFalse(Transaction.objects.exists())

    @patch("transactions.views.initialize_transaction")
    def test_fragment_is_stripped_from_the_return_url(self, mock_initialize):
        mock_initialize.return_value = ("https://paystack.test/auth", "ref_clean", "code_1")

        response = self.client.post(
            DEPOSIT_URL,
            {"amount": "500.00", "return_url": "mobile://wallet?from=app#frag"},
            format="json",
        )

        self.assertEqual(response.status_code, 200)
        tx = Transaction.objects.get(reference="ref_clean")
        self.assertEqual(tx.mobile_return_url, "mobile://wallet?from=app")

    @patch("transactions.views.initialize_transaction")
    def test_userinfo_in_the_return_url_is_rejected(self, mock_initialize):
        response = self.client.post(
            DEPOSIT_URL,
            {"amount": "500.00", "return_url": "mobile://user:pass@wallet"},
            format="json",
        )

        self.assertEqual(response.status_code, 400)
        mock_initialize.assert_not_called()


class MobileCallbackRedirectTests(APITestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email="callback@test.com",
            password="testpass123",
            username="callback",
            is_buyer=True,
        )
        self.wallet = Wallet.objects.create(user=self.user, balance=Decimal("0.00"))
        self.tx = Transaction.objects.create(
            wallet=self.wallet,
            type=Transaction.Type.DEPOSIT,
            amount=Decimal("500.00"),
            status=Transaction.Status.PENDING,
            reference="ref_mobile",
            mobile_return_url="mobile://wallet",
        )

    def _reload(self):
        return Transaction.objects.get(pk=self.tx.pk)

    def _balance(self):
        return Wallet.objects.get(pk=self.wallet.pk).balance

    @patch("transactions.views.verify_transaction")
    def test_success_credits_then_redirects_to_the_app(self, mock_verify):
        mock_verify.return_value = {"status": "success", "amount": 50000}

        response = self.client.get(CALLBACK_URL, {"reference": "ref_mobile"})

        body = response.content.decode()
        self.assertEqual(response.status_code, 200)
        self.assertIn("mobile://wallet?deposit=success", body)
        self.assertIn("reference=ref_mobile", body)
        self.assertIn("balance=500.00", body)
        self.assertEqual(self._reload().status, Transaction.Status.COMPLETED)
        self.assertEqual(self._balance(), Decimal("500.00"))

    @patch("transactions.views.verify_transaction")
    def test_failure_redirects_to_the_app_without_crediting(self, mock_verify):
        mock_verify.return_value = {"status": "failed", "amount": 50000}

        response = self.client.get(CALLBACK_URL, {"reference": "ref_mobile"})

        body = response.content.decode()
        self.assertEqual(response.status_code, 200)
        self.assertIn("mobile://wallet?deposit=failed", body)
        self.assertNotIn("balance=", body)
        self.assertEqual(self._reload().status, Transaction.Status.FAILED)
        self.assertEqual(self._balance(), Decimal("0.00"))

    @patch("transactions.views.verify_transaction")
    def test_unsettled_payment_redirects_as_pending_not_failed(self, mock_verify):
        # Paystack can still report `ongoing`/`abandoned` right after the
        # redirect. The app must not be told the payment failed: the deposit
        # stays pending so a later webhook or verify can credit it.
        mock_verify.return_value = {"status": "ongoing", "amount": 50000}

        response = self.client.get(CALLBACK_URL, {"reference": "ref_mobile"})

        body = response.content.decode()
        self.assertEqual(response.status_code, 200)
        self.assertIn("mobile://wallet?deposit=pending", body)
        self.assertNotIn("deposit=failed", body)
        self.assertNotIn("balance=", body)
        self.assertEqual(self._reload().status, Transaction.Status.PENDING)
        self.assertEqual(self._balance(), Decimal("0.00"))

    IOS_USER_AGENT = (
        "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) "
        "AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1"
    )
    ANDROID_USER_AGENT = (
        "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 "
        "(KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36"
    )

    @patch("transactions.views.verify_transaction")
    def test_ios_gets_an_http_redirect_to_the_app_scheme(self, mock_verify):
        mock_verify.return_value = {"status": "success", "amount": 50000}

        response = self.client.get(
            CALLBACK_URL,
            {"reference": "ref_mobile"},
            HTTP_USER_AGENT=self.IOS_USER_AGENT,
        )

        self.assertEqual(response.status_code, 302)
        self.assertTrue(response["Location"].startswith("mobile://wallet?deposit=success"))
        self.assertIn("reference=ref_mobile", response["Location"])
        self.assertEqual(response["Cache-Control"], "no-store")
        self.assertEqual(self._reload().status, Transaction.Status.COMPLETED)

    def test_android_keeps_the_html_handoff(self):
        self.tx.status = Transaction.Status.COMPLETED
        self.tx.save(update_fields=("status",))

        response = self.client.get(
            CALLBACK_URL,
            {"reference": "ref_mobile"},
            HTTP_USER_AGENT=self.ANDROID_USER_AGENT,
        )

        self.assertEqual(response.status_code, 200)
        self.assertIn("mobile://wallet?deposit=success", response.content.decode())

    def test_completed_mobile_deposit_redirects_without_reverifying(self):
        self.tx.status = Transaction.Status.COMPLETED
        self.tx.save(update_fields=("status",))

        with patch("transactions.views.verify_transaction") as mock_verify:
            response = self.client.get(CALLBACK_URL, {"reference": "ref_mobile"})

        body = response.content.decode()
        self.assertIn("mobile://wallet?deposit=success", body)
        mock_verify.assert_not_called()

    def test_web_deposit_still_redirects_to_the_website(self):
        self.tx.mobile_return_url = ""
        self.tx.status = Transaction.Status.COMPLETED
        self.tx.save(update_fields=("mobile_return_url", "status"))

        response = self.client.get(CALLBACK_URL, {"reference": "ref_mobile"})

        body = response.content.decode()
        self.assertIn("/wallet/success?", body)
        self.assertNotIn("mobile://wallet", body)
