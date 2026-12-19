"""Deposit verification must never destroy a deposit that may still be paid.

The wallet UI confirms a deposit by calling ``POST /api/wallet/verify/`` after
the user returns from the Paystack checkout. Paystack can still report
``ongoing``/``pending`` for a few seconds at that point. Those statuses are
inconclusive: the ``charge.success`` webhook only credits PENDING rows, so
marking them FAILED would take the customer's money without crediting it.
"""
from decimal import Decimal
from unittest.mock import patch

from django.contrib.auth import get_user_model
from rest_framework.test import APITestCase

from transactions.models import Transaction, Wallet

User = get_user_model()

VERIFY_URL = "/api/wallet/verify/"


class WalletVerifyStatusTests(APITestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email="verifier@test.com",
            password="testpass123",
            username="verifier",
            is_buyer=True,
        )
        self.wallet = Wallet.objects.create(user=self.user, balance=Decimal("0.00"))
        self.tx = Transaction.objects.create(
            wallet=self.wallet,
            type=Transaction.Type.DEPOSIT,
            amount=Decimal("500.00"),
            status=Transaction.Status.PENDING,
            reference="ref_pending",
        )
        self.client.force_authenticate(user=self.user)

    def _status(self):
        return Transaction.objects.get(pk=self.tx.pk).status

    def _balance(self):
        return Wallet.objects.get(pk=self.wallet.pk).balance

    @patch("transactions.views.verify_transaction")
    def test_inconclusive_status_keeps_the_deposit_pending(self, mock_verify):
        mock_verify.return_value = {"status": "ongoing", "amount": 50000}

        response = self.client.post(
            VERIFY_URL, {"reference": "ref_pending"}, format="json"
        )

        self.assertEqual(response.status_code, 400)
        self.assertEqual(self._status(), Transaction.Status.PENDING)
        self.assertEqual(self._balance(), Decimal("0.00"))

    @patch("transactions.views.verify_transaction")
    def test_abandoned_checkout_stays_pending(self, mock_verify):
        # Paystack keeps an abandoned checkout payable, so the same reference
        # can still succeed later. Marking it failed would make the webhook
        # ignore that payment.
        mock_verify.return_value = {"status": "abandoned", "amount": 50000}

        response = self.client.post(
            VERIFY_URL, {"reference": "ref_pending"}, format="json"
        )

        self.assertEqual(response.status_code, 400)
        self.assertEqual(self._status(), Transaction.Status.PENDING)
        self.assertEqual(self._balance(), Decimal("0.00"))

    @patch("transactions.views.verify_transaction")
    def test_terminal_failure_marks_the_deposit_failed(self, mock_verify):
        mock_verify.return_value = {"status": "failed", "amount": 50000}

        response = self.client.post(
            VERIFY_URL, {"reference": "ref_pending"}, format="json"
        )

        self.assertEqual(response.status_code, 400)
        self.assertEqual(self._status(), Transaction.Status.FAILED)

    @patch("transactions.views.verify_transaction")
    def test_success_credits_the_wallet_once(self, mock_verify):
        mock_verify.return_value = {"status": "success", "amount": 50000}

        first = self.client.post(VERIFY_URL, {"reference": "ref_pending"}, format="json")
        second = self.client.post(VERIFY_URL, {"reference": "ref_pending"}, format="json")

        self.assertEqual(first.status_code, 200)
        self.assertEqual(second.status_code, 200)
        self.assertEqual(self._status(), Transaction.Status.COMPLETED)
        self.assertEqual(self._balance(), Decimal("500.00"))
        self.assertEqual(mock_verify.call_count, 1)

    @patch("transactions.views.verify_transaction")
    def test_processing_fee_is_deducted_from_the_credit(self, mock_verify):
        # Paystack reports its fee in kobo: 150 kobo = ₦1.50.
        mock_verify.return_value = {"status": "success", "amount": 50000, "fees": 150}

        response = self.client.post(VERIFY_URL, {"reference": "ref_pending"}, format="json")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(self._balance(), Decimal("498.50"))
        tx = Transaction.objects.get(pk=self.tx.pk)
        self.assertEqual(tx.amount, Decimal("498.50"))
        self.assertEqual(tx.fee, Decimal("1.50"))

    @patch("transactions.views.verify_transaction")
    def test_paystack_outage_returns_a_clean_error(self, mock_verify):
        mock_verify.side_effect = RuntimeError("400 Client Error for url: https://api.paystack.co")

        response = self.client.post(
            VERIFY_URL, {"reference": "ref_pending"}, format="json"
        )

        self.assertEqual(response.status_code, 400)
        self.assertIn("could not confirm", response.data["reference"].lower())
        self.assertEqual(self._status(), Transaction.Status.PENDING)
        self.assertEqual(self._balance(), Decimal("0.00"))
