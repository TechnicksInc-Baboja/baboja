import threading
from decimal import Decimal
from queue import Queue
from unittest import skipUnless
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.db import close_old_connections, connection, transaction
from django.test import TransactionTestCase
from django.urls import reverse
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APIClient, APITestCase

from accounts.models import StaffPermission, StaffPermissionAssignment, StaffProfile
from disputes.models import Dispute
from disputes import views as dispute_views
from marketplace.models import (
    BuyerRequest,
    Category,
    Escrow,
    EscrowStatus,
    Notification,
    Offer,
    Order,
    OrderStatus,
)

User = get_user_model()


def create_dispute_case(prefix):
    buyer = User.objects.create_user(
        email=f"{prefix}-buyer@test.com",
        username=f"{prefix}-buyer",
        password="testpass123",
        is_buyer=True,
    )
    seller = User.objects.create_user(
        email=f"{prefix}-seller@test.com",
        username=f"{prefix}-seller",
        password="testpass123",
        is_seller=True,
    )
    staff = User.objects.create_user(
        email=f"{prefix}-staff@test.com",
        username=f"{prefix}-staff",
        password="testpass123",
        is_staff=True,
    )
    staff_profile = StaffProfile.objects.create(
        user=staff, role=StaffProfile.Role.STAFF,
    )
    permission, _ = StaffPermission.objects.get_or_create(
        codename="manage_disputes",
        defaults={
            "label": "Manage Disputes",
            "description": "Resolve, escalate, or close disputes",
            "group": "disputes",
        },
    )
    StaffPermissionAssignment.objects.create(
        staff_profile=staff_profile,
        permission=permission,
    )

    category = Category.objects.create(
        name=f"{prefix} category",
        slug=f"{prefix}-category",
    )
    buyer_request = BuyerRequest.objects.create(
        buyer=buyer,
        category=category,
        title=f"{prefix} demand",
        budget=Decimal("100.00"),
    )
    offer = Offer.objects.create(
        buyer_request=buyer_request,
        seller=seller,
        offered_price=Decimal("90.00"),
        message="Offer",
        delivery_days=5,
    )
    order = Order.objects.create(
        buyer=buyer,
        seller=seller,
        offer=offer,
        buyer_request=buyer_request,
        status=OrderStatus.DISPUTED,
    )
    escrow = Escrow.objects.create(
        order=order,
        amount=Decimal("90.00"),
        status=EscrowStatus.DISPUTED,
        funded_at=timezone.now(),
    )
    dispute = Dispute.objects.create(
        order=order,
        raised_by=buyer,
        reason="Item was not as described",
        description="The delivered item differs from the listing.",
    )
    return buyer, staff, order, escrow, dispute


class DisputeRaceGuardTests(APITestCase):
    def setUp(self):
        self.buyer, self.staff, self.order, self.escrow, self.dispute = (
            create_dispute_case("race-guard")
        )
        self.client.force_authenticate(user=self.staff)

    def test_creation_locks_and_marks_escrow_disputed(self):
        self.dispute.delete()
        self.order.status = OrderStatus.PROCESSING
        self.order.save(update_fields=("status", "updated_at"))
        self.escrow.status = EscrowStatus.LOCKED
        self.escrow.save(update_fields=("status", "updated_at"))
        self.client.force_authenticate(user=self.buyer)

        response = self.client.post(
            reverse("dispute-list"),
            {
                "order": self.order.pk,
                "reason": "Item was not as described",
                "description": "The delivered item differs from the listing.",
            },
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_201_CREATED, response.data)
        self.escrow.refresh_from_db()
        self.order.refresh_from_db()
        self.assertEqual(self.escrow.status, EscrowStatus.DISPUTED)
        self.assertEqual(self.order.status, OrderStatus.DISPUTED)
        notification = Notification.objects.get(
            recipient=self.order.seller,
            type=Notification.Type.DISPUTE_OPENED,
            reference_id=self.order.pk,
        )
        self.assertIn(self.order.buyer_request.title, notification.message)
        self.assertNotIn("Order #", notification.message)
        self.assertIsNotNone(self.order.disputed_at)
        self.assertTrue(
            Dispute.objects.filter(
                order=self.order,
                status=Dispute.Status.OPEN,
            ).exists()
        )
        self.assertTrue(
            self.order.timeline_events.filter(
                event_type="dispute_opened",
            ).exists()
        )

    def test_creation_cannot_dispute_an_already_settled_escrow(self):
        self.dispute.delete()
        self.order.status = OrderStatus.PROCESSING
        self.order.save(update_fields=("status", "updated_at"))
        self.escrow.status = EscrowStatus.RELEASED
        self.escrow.save(update_fields=("status", "updated_at"))
        self.client.force_authenticate(user=self.buyer)

        response = self.client.post(
            reverse("dispute-list"),
            {
                "order": self.order.pk,
                "reason": "Item was not as described",
                "description": "The delivered item differs from the listing.",
            },
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.escrow.refresh_from_db()
        self.assertEqual(self.escrow.status, EscrowStatus.RELEASED)
        self.assertFalse(Dispute.objects.filter(order=self.order).exists())

    def test_assignment_does_not_review_disputes_with_settled_escrow(self):
        for escrow_status in (EscrowStatus.RELEASED, EscrowStatus.REFUNDED):
            with self.subTest(escrow_status=escrow_status):
                self.escrow.status = escrow_status
                self.escrow.save(update_fields=("status", "updated_at"))

                response = self.client.post(
                    reverse("dispute-assign", args=[self.dispute.pk]),
                    format="json",
                )

                self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
                self.dispute.refresh_from_db()
                self.escrow.refresh_from_db()
                self.assertEqual(self.dispute.status, Dispute.Status.OPEN)
                self.assertEqual(self.escrow.status, escrow_status)
                self.assertIsNone(self.dispute.reviewed_by)

    def test_assignment_moves_disputed_escrow_to_under_review(self):
        response = self.client.post(
            reverse("dispute-assign", args=[self.dispute.pk]),
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)
        self.dispute.refresh_from_db()
        self.escrow.refresh_from_db()
        self.assertEqual(self.dispute.status, Dispute.Status.REVIEWING)
        self.assertEqual(self.dispute.reviewed_by, self.staff)
        self.assertEqual(self.escrow.status, EscrowStatus.UNDER_REVIEW)

    def test_assignment_does_not_change_a_resolved_dispute(self):
        self.dispute.status = Dispute.Status.RESOLVED
        self.dispute.resolution_type = Dispute.ResolutionType.FULL_RELEASE
        self.dispute.resolved_at = timezone.now()
        self.dispute.save(update_fields=(
            "status", "resolution_type", "resolved_at", "updated_at",
        ))
        self.escrow.status = EscrowStatus.RELEASED
        self.escrow.save(update_fields=("status", "updated_at"))

        response = self.client.post(
            reverse("dispute-assign", args=[self.dispute.pk]),
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.dispute.refresh_from_db()
        self.escrow.refresh_from_db()
        self.assertEqual(self.dispute.status, Dispute.Status.RESOLVED)
        self.assertEqual(self.escrow.status, EscrowStatus.RELEASED)


@skipUnless(connection.vendor == "postgresql", "Row locking requires PostgreSQL")
class DisputeAssignmentConcurrencyTests(TransactionTestCase):
    def setUp(self):
        self.buyer, self.staff, self.order, self.escrow, self.dispute = (
            create_dispute_case("race")
        )

    def test_assignment_cannot_overwrite_a_concurrent_resolution(self):
        resolution_locked = threading.Event()
        continue_resolution = threading.Event()
        assignment_read = threading.Event()
        results = Queue()
        original_get_object_or_404 = dispute_views.get_object_or_404

        def track_assignment_read(*args, **kwargs):
            result = original_get_object_or_404(*args, **kwargs)
            if threading.current_thread().name == "dispute-assignment":
                assignment_read.set()
            return result

        def resolve_dispute():
            close_old_connections()
            try:
                with transaction.atomic():
                    Order.objects.select_for_update().get(pk=self.order.pk)
                    escrow = Escrow.objects.select_for_update().get(order_id=self.order.pk)
                    dispute = Dispute.objects.select_for_update().get(pk=self.dispute.pk)
                    resolution_locked.set()
                    if not continue_resolution.wait(timeout=15):
                        raise TimeoutError("Resolution was not released to commit.")
                    escrow.status = EscrowStatus.RELEASED
                    escrow.save(update_fields=("status", "updated_at"))
                    dispute.status = Dispute.Status.RESOLVED
                    dispute.resolution_type = Dispute.ResolutionType.FULL_RELEASE
                    dispute.resolved_at = timezone.now()
                    dispute.save(update_fields=(
                        "status", "resolution_type", "resolved_at", "updated_at",
                    ))
                results.put(("resolution", "ok"))
            except Exception as exc:
                results.put(("resolution", f"{type(exc).__name__}: {exc}"))
            finally:
                close_old_connections()

        def assign_dispute():
            close_old_connections()
            try:
                client = APIClient()
                client.force_authenticate(user=self.staff)
                response = client.post(
                    reverse("dispute-assign", args=[self.dispute.pk]),
                    format="json",
                )
                results.put(("assignment", response.status_code))
            except Exception as exc:
                results.put(("assignment", f"{type(exc).__name__}: {exc}"))
            finally:
                close_old_connections()

        resolution_thread = threading.Thread(target=resolve_dispute)
        assignment_thread = threading.Thread(
            target=assign_dispute,
            name="dispute-assignment",
        )
        resolution_thread.start()
        self.assertTrue(resolution_locked.wait(timeout=10))

        with patch(
            "disputes.views.get_object_or_404",
            side_effect=track_assignment_read,
        ):
            try:
                assignment_thread.start()
                assignment_read.wait(timeout=1)
            finally:
                continue_resolution.set()
                resolution_thread.join(timeout=20)
                assignment_thread.join(timeout=20)

        self.assertFalse(resolution_thread.is_alive())
        self.assertFalse(assignment_thread.is_alive())
        outcomes = dict(results.get_nowait() for _ in range(2))
        self.assertEqual(outcomes["resolution"], "ok")
        self.assertEqual(outcomes["assignment"], status.HTTP_400_BAD_REQUEST)

        self.dispute.refresh_from_db()
        self.escrow.refresh_from_db()
        self.assertEqual(self.dispute.status, Dispute.Status.RESOLVED)
        self.assertEqual(self.escrow.status, EscrowStatus.RELEASED)
