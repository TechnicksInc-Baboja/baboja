"""Regression tests for deposit crediting.

The Paystack callback, the verify endpoint and the charge.success webhook can
all observe the same PENDING deposit at the same time. Before these fixes each
of them credited the wallet unconditionally, so a duplicate delivery paid the
buyer twice.
"""
from datetime import timedelta
from datetime import timedelta
from decimal import Decimal
import hashlib
import hmac
import json
import threading
from unittest import skipUnless
from unittest.mock import patch

from django.conf import settings
from django.contrib.auth import get_user_model
from django.db import IntegrityError, close_old_connections, connection, transaction
from django.test import TransactionTestCase
from django.utils import timezone
from rest_framework.test import APITestCase

from marketplace.models import Notification
from transactions.models import Transaction, Wallet
from transactions.views import _complete_pending_deposit, _fail_deposit_if_terminal

User = get_user_model()

CALLBACK_URL = "/api/paystack/callback/"
VERIFY_URL = "/api/wallet/verify/"
WEBHOOK_URL = "/api/paystack/webhook/"


def paystack_success(amount="100.00", email="depositor@test.com", reference="ref_1"):
    return {
        "status": "success",
        "amount": int(Decimal(amount) * 100),
        "reference": reference,
        "customer": {"email": email},
    }


class DepositIdempotencyTests(APITestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email="depositor@test.com",
            password="testpass123",
            username="depositor",
            is_buyer=True,
        )
        self.wallet = Wallet.objects.create(user=self.user, balance=Decimal("0.00"))
        self.client.force_authenticate(user=self.user)

    def _pending_deposit(self, reference="ref_1", amount="100.00"):
        return Transaction.objects.create(
            wallet=self.wallet,
            type=Transaction.Type.DEPOSIT,
            amount=Decimal(amount),
            status=Transaction.Status.PENDING,
            reference=reference,
        )

    def _balance(self):
        return Wallet.objects.get(pk=self.wallet.pk).balance

    def test_pending_deposit_filter_finds_deposit_older_than_first_page(self):
        pending_deposit = self._pending_deposit(reference="ref_old_pending")
        now = timezone.now()
        Transaction.objects.filter(pk=pending_deposit.pk).update(
            created_at=now - timedelta(days=1)
        )
        for index in range(11):
            transaction_row = Transaction.objects.create(
                wallet=self.wallet,
                type=Transaction.Type.WITHDRAWAL,
                amount=Decimal("1.00"),
                status=Transaction.Status.COMPLETED,
                reference=f"withdrawal-{index}",
            )
            Transaction.objects.filter(pk=transaction_row.pk).update(
                created_at=now + timedelta(seconds=index + 1)
            )

        first_page = self.client.get(
            "/api/transactions/",
            {"page": 1, "page_size": 10},
        )
        self.assertEqual(first_page.status_code, 200)
        self.assertNotIn(
            "ref_old_pending",
            [row["reference"] for row in first_page.data["results"]],
        )

        pending_page = self.client.get(
            "/api/transactions/",
            {
                "page": 1,
                "page_size": 1,
                "type": Transaction.Type.DEPOSIT,
                "status": Transaction.Status.PENDING,
            },
        )

        self.assertEqual(pending_page.status_code, 200)
        self.assertEqual(pending_page.data["count"], 1)
        self.assertEqual(
            pending_page.data["results"][0]["reference"],
            "ref_old_pending",
        )

    @patch("transactions.views.verify_transaction")
    def test_callback_credits_only_once_when_replayed(self, mock_verify):
        mock_verify.return_value = paystack_success()
        self._pending_deposit()

        first = self.client.get(CALLBACK_URL, {"reference": "ref_1"})
        second = self.client.get(CALLBACK_URL, {"reference": "ref_1"})

        self.assertEqual(first.status_code, 200)
        self.assertEqual(second.status_code, 200)
        self.assertEqual(self._balance(), Decimal("100.00"))
        self.assertEqual(
            Notification.objects.filter(
                recipient=self.user, type=Notification.Type.WALLET_DEPOSIT
            ).count(),
            1,
        )
        tx = Transaction.objects.get(reference="ref_1")
        self.assertEqual(tx.status, Transaction.Status.COMPLETED)
        self.assertEqual(tx.amount, Decimal("100.00"))

    @patch("transactions.views.verify_transaction")
    def test_callback_ignores_non_deposit_transactions_with_the_same_reference(self, mock_verify):
        mock_verify.return_value = paystack_success(reference="ref_collision")
        deposit = self._pending_deposit(reference="ref_collision")
        other_transaction = Transaction.objects.create(
            wallet=self.wallet,
            type=Transaction.Type.ESCROW_LOCK,
            amount=Decimal("70.00"),
            status=Transaction.Status.PENDING,
            reference="ref_collision",
        )
        Transaction.objects.filter(pk=other_transaction.pk).update(
            created_at=deposit.created_at + timedelta(seconds=1)
        )

        response = self.client.get(CALLBACK_URL, {"reference": "ref_collision"})

        self.assertEqual(response.status_code, 200)
        deposit.refresh_from_db()
        other_transaction.refresh_from_db()
        self.assertEqual(deposit.status, Transaction.Status.COMPLETED)
        self.assertEqual(deposit.amount, Decimal("100.00"))
        self.assertEqual(other_transaction.status, Transaction.Status.PENDING)
        self.assertEqual(other_transaction.amount, Decimal("70.00"))
        self.assertEqual(self._balance(), Decimal("100.00"))
        mock_verify.assert_called_once_with("ref_collision")

    @patch("transactions.views.verify_transaction")
    def test_webhook_after_callback_does_not_credit_again(self, mock_verify):
        mock_verify.return_value = paystack_success()
        self._pending_deposit()
        self.client.get(CALLBACK_URL, {"reference": "ref_1"})

        body = json.dumps({"event": "charge.success", "data": {"reference": "ref_1"}}).encode()
        signature = hmac.new(
            settings.PAYSTACK_SECRET_KEY.encode(), body, hashlib.sha256
        ).hexdigest()
        response = self.client.post(
            WEBHOOK_URL, body, content_type="application/json",
            HTTP_X_PAYSTACK_SIGNATURE=signature,
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(self._balance(), Decimal("100.00"))

    @patch("transactions.views.verify_transaction")
    def test_webhook_first_deducts_and_records_the_paystack_fee(self, mock_verify):
        mock_verify.return_value = {
            **paystack_success(amount="500.00"),
            "fees": 150,
        }
        self._pending_deposit(amount="500.00")

        body = json.dumps({
            "event": "charge.success",
            "data": {"reference": "ref_1"},
        }).encode()
        signature = hmac.new(
            settings.PAYSTACK_SECRET_KEY.encode(), body, hashlib.sha256
        ).hexdigest()
        response = self.client.post(
            WEBHOOK_URL,
            body,
            content_type="application/json",
            HTTP_X_PAYSTACK_SIGNATURE=signature,
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(self._balance(), Decimal("498.50"))
        tx = Transaction.objects.get(reference="ref_1")
        self.assertEqual(tx.status, Transaction.Status.COMPLETED)
        self.assertEqual(tx.amount, Decimal("498.50"))
        self.assertEqual(tx.fee, Decimal("1.50"))

    @patch("transactions.views.verify_transaction")
    def test_verify_endpoint_credits_only_once(self, mock_verify):
        mock_verify.return_value = paystack_success()
        self._pending_deposit()

        first = self.client.post(VERIFY_URL, {"reference": "ref_1"}, format="json")
        second = self.client.post(VERIFY_URL, {"reference": "ref_1"}, format="json")

        self.assertEqual(first.status_code, 200)
        self.assertEqual(second.status_code, 200)
        self.assertEqual(self._balance(), Decimal("100.00"))
        self.assertEqual(
            Notification.objects.filter(
                recipient=self.user, type=Notification.Type.WALLET_DEPOSIT
            ).count(),
            1,
        )

    @patch("transactions.views.verify_transaction")
    def test_verify_endpoint_creates_and_credits_once(self, mock_verify):
        mock_verify.return_value = paystack_success()

        first = self.client.post(VERIFY_URL, {"reference": "ref_new"}, format="json")
        second = self.client.post(VERIFY_URL, {"reference": "ref_new"}, format="json")

        self.assertEqual(first.status_code, 200)
        self.assertEqual(second.status_code, 200)
        self.assertEqual(self._balance(), Decimal("100.00"))
        self.assertEqual(
            Transaction.objects.filter(reference="ref_new", type=Transaction.Type.DEPOSIT).count(),
            1,
        )

    @patch("transactions.views.verify_transaction")
    def test_verify_endpoint_cannot_claim_another_users_reference(self, mock_verify):
        other = User.objects.create_user(
            email="other@test.com", password="testpass123", username="other", is_buyer=True
        )
        other_wallet = Wallet.objects.create(user=other, balance=Decimal("0.00"))
        Transaction.objects.create(
            wallet=other_wallet, type=Transaction.Type.DEPOSIT,
            amount=Decimal("100.00"), status=Transaction.Status.COMPLETED,
            reference="ref_victim",
        )

        response = self.client.post(VERIFY_URL, {"reference": "ref_victim"}, format="json")

        self.assertEqual(response.status_code, 400)
        self.assertEqual(self._balance(), Decimal("0.00"))
        self.assertEqual(other_wallet.transactions.count(), 1)
        mock_verify.assert_not_called()

    @patch("transactions.views.verify_transaction")
    def test_verify_endpoint_rejects_payment_made_by_another_email(self, mock_verify):
        mock_verify.return_value = paystack_success(email="someone-else@test.com")

        response = self.client.post(VERIFY_URL, {"reference": "ref_stolen"}, format="json")

        self.assertEqual(response.status_code, 400)
        self.assertEqual(self._balance(), Decimal("0.00"))
        self.assertFalse(
            Transaction.objects.filter(reference="ref_stolen").exists()
        )

    @patch("transactions.views.verify_transaction")
    def test_terminal_failure_never_overwrites_a_completed_deposit(self, mock_verify):
        tx = self._pending_deposit()
        credited, tx = _complete_pending_deposit(tx.pk, Decimal("100.00"))
        self.assertTrue(credited)

        failed = _fail_deposit_if_terminal(tx, "failed")

        self.assertFalse(failed)
        tx.refresh_from_db()
        self.assertEqual(tx.status, Transaction.Status.COMPLETED)
        self.assertEqual(self._balance(), Decimal("100.00"))

    def test_deposit_reference_is_unique_but_escrow_references_are_not(self):
        self._pending_deposit(reference="ref_unique")
        with self.assertRaises(IntegrityError), transaction.atomic():
            Transaction.objects.create(
                wallet=self.wallet, type=Transaction.Type.DEPOSIT,
                amount=Decimal("1.00"), status=Transaction.Status.PENDING,
                reference="ref_unique",
            )

        # Escrow rows intentionally share the order number.
        Transaction.objects.create(
            wallet=self.wallet, type=Transaction.Type.ESCROW_LOCK,
            amount=Decimal("5.00"), reference="ORD-1",
        )
        Transaction.objects.create(
            wallet=self.wallet, type=Transaction.Type.ESCROW_RELEASE,
            amount=Decimal("5.00"), reference="ORD-1",
        )


@skipUnless(connection.vendor == "postgresql", "Row locking requires PostgreSQL")
class DepositConcurrencyTests(TransactionTestCase):
    """Prove the conditional status flip on a real PostgreSQL database."""

    def test_concurrent_completion_credits_once(self):
        user = User.objects.create_user(
            email="race@test.com", password="testpass123", username="race", is_buyer=True
        )
        wallet = Wallet.objects.create(user=user, balance=Decimal("0.00"))
        tx = Transaction.objects.create(
            wallet=wallet, type=Transaction.Type.DEPOSIT, amount=Decimal("100.00"),
            status=Transaction.Status.PENDING, reference="ref_race",
        )
        results = []
        barrier = threading.Barrier(2)

        def _run():
            close_old_connections()
            try:
                barrier.wait()
                credited, _ = _complete_pending_deposit(tx.pk, Decimal("100.00"))
                results.append(credited)
            finally:
                close_old_connections()

        threads = [threading.Thread(target=_run) for _ in range(2)]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join()

        self.assertEqual(sorted(results), [False, True])
        self.assertEqual(Wallet.objects.get(pk=wallet.pk).balance, Decimal("100.00"))
