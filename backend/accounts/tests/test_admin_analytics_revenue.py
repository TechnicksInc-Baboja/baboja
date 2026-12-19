from decimal import Decimal

from django.contrib.auth import get_user_model
from django.utils import timezone
from rest_framework.test import APITestCase

from marketplace.models import BuyerRequest, Category, Escrow, Offer, Order
from transactions.models import EscrowLedger, Transaction, Wallet

User = get_user_model()
REVENUE_URL = "/api/admin/analytics/revenue/"
OVERVIEW_URL = "/api/admin/analytics/"


class AdminAnalyticsRevenueTests(APITestCase):
    def setUp(self):
        self.admin = User.objects.create_superuser(
            email="revenue-admin@test.com",
            username="revenue-admin",
            password="testpass123",
        )
        self.platform_wallet = Wallet.objects.create(user=self.admin)
        self.client.force_authenticate(user=self.admin)

    def _transaction(self, transaction_type, amount, reference, status=None):
        values = {
            "wallet": self.platform_wallet,
            "type": transaction_type,
            "amount": Decimal(amount),
            "reference": reference,
        }
        if status is not None:
            values["status"] = status
        return Transaction.objects.create(**values)

    def test_revenue_counts_completed_platform_fees_once_and_excludes_wallet_credits(self):
        self._transaction(
            Transaction.Type.COMMISSION, "10.00", "ORD-100001",
        )
        self._transaction(
            Transaction.Type.CONTACT_FEE_CREDIT, "500.00",
            "CONTACT_FEE_RECIP_4_1760000000",
        )
        self._transaction(
            Transaction.Type.CONTACT_FEE_CREDIT, "300.00",
            "BUYER_CONTACT_FEE_5_1760000000_RECIP",
        )
        self._transaction(
            Transaction.Type.REEL_FEE_CREDIT, "200.00",
            "REEL_POST_123_PLATFORM",
        )
        self._transaction(
            Transaction.Type.REEL_FEE_CREDIT, "200.00",
            "REEL_COMMENT_ACCESS_456_PLATFORM",
        )
        self._transaction(
            Transaction.Type.ADMIN_CREDIT, "250.00", "manual-credit",
        )
        self._transaction(
            Transaction.Type.COMMISSION, "1000.00", "pending-commission",
            status=Transaction.Status.PENDING,
        )

        buyer = User.objects.create_user(
            email="revenue-buyer@test.com",
            username="revenue-buyer",
            password="testpass123",
            is_buyer=True,
        )
        seller = User.objects.create_user(
            email="revenue-seller@test.com",
            username="revenue-seller",
            password="testpass123",
            is_seller=True,
        )
        category = Category.objects.create(name="Revenue test", slug="revenue-test")
        demand = BuyerRequest.objects.create(
            buyer=buyer,
            category=category,
            title="Revenue test request",
            budget=Decimal("100.00"),
        )
        offer = Offer.objects.create(
            buyer_request=demand,
            seller=seller,
            offered_price=Decimal("100.00"),
            message="Offer",
            delivery_days=1,
        )
        order = Order.objects.create(
            buyer=buyer,
            seller=seller,
            offer=offer,
            buyer_request=demand,
            total_amount=Decimal("100.00"),
        )
        escrow = Escrow.objects.create(order=order, amount=Decimal("100.00"))
        EscrowLedger.objects.create(
            escrow=escrow,
            entry_type="credit",
            party="platform",
            amount=Decimal("10.00"),
            balance_before=Decimal("0.00"),
            balance_after=Decimal("10.00"),
            description="Mirrored order commission",
        )

        today = timezone.localdate().isoformat()
        params = {"period": "daily", "from": today, "to": today}
        revenue = self.client.get(REVENUE_URL, params)
        overview = self.client.get(OVERVIEW_URL, params)

        self.assertEqual(revenue.status_code, 200, revenue.data)
        self.assertEqual(overview.status_code, 200, overview.data)
        self.assertEqual(len(revenue.data["data"]), 1)
        row = revenue.data["data"][0]
        self.assertEqual(Decimal(row["order_commissions"]), Decimal("10.00"))
        self.assertEqual(Decimal(row["seller_contact_fees"]), Decimal("500.00"))
        self.assertEqual(Decimal(row["buyer_contact_fees"]), Decimal("300.00"))
        self.assertEqual(Decimal(row["reel_post_fees"]), Decimal("200.00"))
        self.assertEqual(Decimal(row["reel_comment_fees"]), Decimal("200.00"))
        self.assertEqual(Decimal(row["total"]), Decimal("1210.00"))
        self.assertEqual(Decimal(overview.data["kpis"]["revenue"]["current"]), Decimal("1210.00"))
