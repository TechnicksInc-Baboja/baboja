"""Regression tests for wallet analytics and page-size handling.

The analytics view used ``Decimal`` without importing it (NameError → 500 on
every request), and the global paginator dropped ``?page_size=`` so the wallet
chart only ever received 20 rows.
"""
from decimal import Decimal

from django.contrib.auth import get_user_model
from rest_framework.test import APITestCase

from transactions.models import Transaction, Wallet

User = get_user_model()

ANALYTICS_URL = "/api/admin/wallets/analytics/"
TRANSACTIONS_URL = "/api/transactions/"


class AdminWalletAnalyticsTests(APITestCase):
    def setUp(self):
        self.admin = User.objects.create_superuser(
            email="analytics-admin@test.com", username="analytics-admin", password="testpass123"
        )
        owner = User.objects.create_user(
            email="analytics-owner@test.com", username="analytics-owner", password="testpass123"
        )
        Wallet.objects.create(user=owner, balance=Decimal("42.50"))
        Transaction.objects.create(
            wallet=owner.wallet, type=Transaction.Type.DEPOSIT, amount=Decimal("42.50"),
        )

    def test_analytics_returns_totals(self):
        self.client.force_authenticate(user=self.admin)

        response = self.client.get(ANALYTICS_URL)

        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(Decimal(response.data["total_balance"]), Decimal("42.50"))
        self.assertEqual(response.data["transactions_today"], 1)


class TransactionPageSizeTests(APITestCase):
    def setUp(self):
        self.owner = User.objects.create_user(
            email="pagesize@test.com", username="pagesize", password="testpass123"
        )
        self.wallet = Wallet.objects.create(user=self.owner)
        for _ in range(25):
            Transaction.objects.create(
                wallet=self.wallet, type=Transaction.Type.DEPOSIT, amount=Decimal("1.00"),
            )
        self.client.force_authenticate(user=self.owner)

    def test_default_page_size_is_twenty(self):
        response = self.client.get(TRANSACTIONS_URL)

        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(response.data["results"]), 20)
        self.assertEqual(response.data["count"], 25)

    def test_requested_page_size_is_honoured(self):
        response = self.client.get(TRANSACTIONS_URL, {"page_size": 5})

        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(response.data["results"]), 5)

    def test_page_size_is_capped_at_max(self):
        response = self.client.get(TRANSACTIONS_URL, {"page_size": 100000})

        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(response.data["results"]), 25)

    def test_wallet_detail_keeps_only_recent_history_inline(self):
        response = self.client.get("/api/wallet/")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(response.data["transactions"]), 20)
        self.assertEqual(response.data["transactions_count"], 25)
        newest_ids = list(
            Transaction.objects.filter(wallet=self.wallet)
            .order_by("-created_at", "-id")
            .values_list("id", flat=True)[:20]
        )
        self.assertEqual(
            [row["id"] for row in response.data["transactions"]],
            newest_ids,
        )
