from decimal import Decimal

from django.contrib.auth import get_user_model
from django.utils import timezone
from rest_framework.test import APIRequestFactory, APITestCase

from disputes.models import Dispute
from marketplace.models import (
    BuyerRequest,
    Category,
    Escrow,
    EscrowStatus,
    Offer,
    Order,
)
from marketplace.views_admin import AdminDashboardStatsView

User = get_user_model()


class AdminDashboardMetricTests(APITestCase):
    @classmethod
    def setUpTestData(cls):
        cls.buyer = User.objects.create_user(
            email="dashboard-buyer@test.com",
            password="testpass123",
            username="dashboard-buyer",
            is_buyer=True,
        )
        cls.seller = User.objects.create_user(
            email="dashboard-seller@test.com",
            password="testpass123",
            username="dashboard-seller",
            is_seller=True,
        )
        cls.category = Category.objects.create(
            name="Dashboard metrics",
            slug="dashboard-metrics",
        )
        cls.now = timezone.now()
        orders_by_escrow_status = {}

        for index, (escrow_status, amount, released_at) in enumerate((
            (EscrowStatus.LOCKED, Decimal("10.00"), None),
            (EscrowStatus.RELEASED, Decimal("20.00"), cls.now),
            (EscrowStatus.SETTLED, Decimal("30.00"), cls.now),
        )):
            buyer_request = BuyerRequest.objects.create(
                buyer=cls.buyer,
                category=cls.category,
                title=f"Dashboard demand {index}",
                budget=Decimal("100.00"),
            )
            offer = Offer.objects.create(
                buyer_request=buyer_request,
                seller=cls.seller,
                offered_price=amount,
                message="Offer",
                delivery_days=3,
            )
            order = Order.objects.create(
                buyer=cls.buyer,
                seller=cls.seller,
                offer=offer,
                buyer_request=buyer_request,
            )
            Escrow.objects.create(
                order=order,
                amount=amount,
                status=escrow_status,
                locked_at=cls.now,
                released_at=released_at,
            )
            orders_by_escrow_status[escrow_status] = order

        locked_order = orders_by_escrow_status[EscrowStatus.LOCKED]
        for dispute_status in (
            Dispute.Status.OPEN,
            Dispute.Status.REVIEWING,
            Dispute.Status.RESOLVED,
        ):
            Dispute.objects.create(
                order=locked_order,
                raised_by=cls.buyer,
                reason="Test dispute",
                description="Dashboard metric test",
                status=dispute_status,
            )

    def test_dashboard_counts_reviewing_disputes_and_only_currently_locked_escrow(self):
        request = APIRequestFactory().get("/api/admin/dashboard/")
        response = AdminDashboardStatsView().get(request)

        self.assertEqual(response.data["kpis"]["open_disputes"], 2)
        current_month = self.now.strftime("%Y-%m")
        escrow_month = next(
            row for row in response.data["charts"]["escrow_volume"]
            if row["month"] == current_month
        )
        self.assertEqual(Decimal(escrow_month["locked"]), Decimal("10.00"))
        self.assertEqual(Decimal(escrow_month["released"]), Decimal("50.00"))
