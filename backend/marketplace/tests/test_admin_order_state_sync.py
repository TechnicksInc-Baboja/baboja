from decimal import Decimal

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.urls import reverse
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APIClient

from accounts.models import StaffPermission, StaffPermissionAssignment, StaffProfile
from disputes.models import Dispute
from marketplace.models import (
    BuyerRequest,
    Category,
    Escrow,
    EscrowStatus,
    Offer,
    Order,
    OrderStatus,
    OrderTimelineEvent,
)

User = get_user_model()
REASON = "Admin review requires escalation."


class AdminOrderStateSyncTests(TestCase):
    def setUp(self):
        self.admin = User.objects.create_superuser(
            email="state-sync-admin@test.com",
            username="state-sync-admin",
            password="testpass123",
        )
        self.buyer = User.objects.create_user(
            email="state-sync-buyer@test.com",
            username="state-sync-buyer",
            password="testpass123",
            is_buyer=True,
        )
        self.seller = User.objects.create_user(
            email="state-sync-seller@test.com",
            username="state-sync-seller",
            password="testpass123",
            is_seller=True,
        )
        category = Category.objects.create(name="State Sync", slug="state-sync")
        buyer_request = BuyerRequest.objects.create(
            buyer=self.buyer,
            category=category,
            title="Order state sync",
            budget=Decimal("100.00"),
        )
        offer = Offer.objects.create(
            buyer_request=buyer_request,
            seller=self.seller,
            offered_price=Decimal("90.00"),
            message="Offer",
            delivery_days=5,
        )
        self.order = Order.objects.create(
            buyer=self.buyer,
            seller=self.seller,
            offer=offer,
            buyer_request=buyer_request,
            status=OrderStatus.PROCESSING,
        )
        self.escrow = Escrow.objects.create(
            order=self.order,
            amount=Decimal("90.00"),
            status=EscrowStatus.LOCKED,
            funded_at=timezone.now(),
        )
        self.client = APIClient()
        self.client.force_authenticate(user=self.admin)

    def _order_action(self, action):
        return self.client.post(
            reverse(f"admin-order-{action}", args=[self.order.pk]),
            {"reason": REASON},
            format="json",
        )

    def test_resume_relocks_funded_escrow_before_processing(self):
        self.order.status = OrderStatus.FROZEN
        self.order.save(update_fields=("status", "updated_at"))
        self.escrow.status = EscrowStatus.UNDER_REVIEW
        self.escrow.save(update_fields=("status", "updated_at"))

        response = self._order_action("resume")

        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)
        self.order.refresh_from_db()
        self.escrow.refresh_from_db()
        self.assertEqual(self.order.status, OrderStatus.PROCESSING)
        self.assertEqual(self.escrow.status, EscrowStatus.LOCKED)
        self.assertIsNotNone(self.escrow.locked_at)

    def test_resume_rejects_an_order_with_an_active_dispute(self):
        self.order.status = OrderStatus.FROZEN
        self.order.save(update_fields=("status", "updated_at"))
        self.escrow.status = EscrowStatus.DISPUTED
        self.escrow.save(update_fields=("status", "updated_at"))
        Dispute.objects.create(
            order=self.order,
            raised_by=self.buyer,
            reason="Order requires dispute review",
            description="This active dispute must be resolved first.",
        )

        response = self._order_action("resume")

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.order.refresh_from_db()
        self.escrow.refresh_from_db()
        self.assertEqual(self.order.status, OrderStatus.FROZEN)
        self.assertEqual(self.escrow.status, EscrowStatus.DISPUTED)

    def test_escalate_creates_dispute_and_marks_order_and_escrow_disputed(self):
        response = self._order_action("escalate")

        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)
        self.order.refresh_from_db()
        self.escrow.refresh_from_db()
        dispute = Dispute.objects.get(order=self.order)
        self.assertEqual(self.order.status, OrderStatus.DISPUTED)
        self.assertEqual(self.escrow.status, EscrowStatus.DISPUTED)
        self.assertEqual(dispute.status, Dispute.Status.OPEN)
        self.assertEqual(dispute.raised_by, self.admin)
        self.assertEqual(dispute.reason, REASON)

    def test_escalate_refuses_a_settled_escrow(self):
        self.order.status = OrderStatus.DELIVERED
        self.order.save(update_fields=("status", "updated_at"))
        self.escrow.status = EscrowStatus.RELEASED
        self.escrow.save(update_fields=("status", "updated_at"))

        response = self._order_action("escalate")

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.order.refresh_from_db()
        self.escrow.refresh_from_db()
        self.assertEqual(self.order.status, OrderStatus.DELIVERED)
        self.assertEqual(self.escrow.status, EscrowStatus.RELEASED)
        self.assertFalse(Dispute.objects.filter(order=self.order).exists())

    def test_staff_cannot_resume_or_escalate_financial_order_states(self):
        staff = User.objects.create_user(
            email="state-sync-staff@test.com",
            username="state-sync-staff",
            password="testpass123",
            is_staff=True,
        )
        profile = StaffProfile.objects.create(
            user=staff, role=StaffProfile.Role.STAFF,
        )
        permission = StaffPermission.objects.get(codename="manage_demands")
        StaffPermissionAssignment.objects.create(
            staff_profile=profile,
            permission=permission,
        )
        self.client.force_authenticate(user=staff)
        self.order.status = OrderStatus.FROZEN
        self.order.save(update_fields=("status", "updated_at"))
        self.escrow.status = EscrowStatus.UNDER_REVIEW
        self.escrow.save(update_fields=("status", "updated_at"))

        resume_response = self._order_action("resume")

        self.assertEqual(resume_response.status_code, status.HTTP_403_FORBIDDEN)
        self.order.status = OrderStatus.PROCESSING
        self.order.save(update_fields=("status", "updated_at"))
        self.escrow.status = EscrowStatus.LOCKED
        self.escrow.save(update_fields=("status", "updated_at"))

        escalate_response = self._order_action("escalate")

        self.assertEqual(escalate_response.status_code, status.HTTP_403_FORBIDDEN)
        self.assertFalse(Dispute.objects.filter(order=self.order).exists())

    def test_freezing_escrow_updates_the_order_to_frozen(self):
        response = self.client.post(
            reverse("admin-escrow-freeze", args=[self.escrow.pk]),
            {"reason": REASON},
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)
        self.order.refresh_from_db()
        self.escrow.refresh_from_db()
        self.assertEqual(self.order.status, OrderStatus.FROZEN)
        self.assertIsNotNone(self.order.frozen_at)
        self.assertEqual(self.escrow.status, EscrowStatus.UNDER_REVIEW)
        self.assertTrue(
            self.order.timeline_events.filter(
                event_type=OrderTimelineEvent.EventType.ADMIN_FROZEN,
            ).exists()
        )

    def test_freezing_disputed_escrow_preserves_disputed_order_status(self):
        self.order.status = OrderStatus.DISPUTED
        self.order.save(update_fields=("status", "updated_at"))
        self.escrow.status = EscrowStatus.DISPUTED
        self.escrow.save(update_fields=("status", "updated_at"))
        Dispute.objects.create(
            order=self.order,
            raised_by=self.buyer,
            reason="Order requires dispute review",
            description="This active dispute must be reviewed.",
        )

        response = self.client.post(
            reverse("admin-escrow-freeze", args=[self.escrow.pk]),
            {"reason": REASON},
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)
        self.order.refresh_from_db()
        self.escrow.refresh_from_db()
        self.assertEqual(self.order.status, OrderStatus.DISPUTED)
        self.assertEqual(self.escrow.status, EscrowStatus.UNDER_REVIEW)
