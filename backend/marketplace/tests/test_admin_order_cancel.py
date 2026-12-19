"""Regression tests for admin order cancellation.

Cancelling a funded order used to leave the buyer's money locked in escrow
with no action able to release it.
"""
from decimal import Decimal

from django.contrib.auth import get_user_model
from django.urls import reverse
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APITestCase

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
)
from transactions.models import Transaction, Wallet

User = get_user_model()

REASON = "Fraud confirmed by the risk team."


class AdminOrderCancelEscrowTests(APITestCase):
    def setUp(self):
        self.admin = User.objects.create_superuser(
            email="admin@test.com", username="admin", password="testpass123"
        )
        self.order_manager = User.objects.create_user(
            email="order-manager@test.com",
            username="order-manager",
            password="testpass123",
            is_staff=True,
        )
        staff_profile = StaffProfile.objects.create(
            user=self.order_manager, role=StaffProfile.Role.MODERATOR,
        )
        permission = StaffPermission.objects.get(codename="manage_demands")
        StaffPermissionAssignment.objects.create(
            staff_profile=staff_profile, permission=permission,
        )
        self.escrow_manager = User.objects.create_user(
            email="escrow-manager@test.com",
            username="escrow-manager",
            password="testpass123",
            is_staff=True,
        )
        escrow_profile = StaffProfile.objects.create(
            user=self.escrow_manager, role=StaffProfile.Role.ESCROW_OFFICER,
        )
        escrow_permission = StaffPermission.objects.get(codename="manage_escrows")
        StaffPermissionAssignment.objects.create(
            staff_profile=escrow_profile, permission=escrow_permission,
        )
        self.buyer = User.objects.create_user(
            email="buyer@test.com", username="buyer", password="testpass123", is_buyer=True
        )
        self.seller = User.objects.create_user(
            email="seller@test.com", username="seller", password="testpass123", is_seller=True
        )
        category = Category.objects.create(name="Phones", slug="phones")
        demand = BuyerRequest.objects.create(
            buyer=self.buyer, category=category, title="Cancel me", budget=Decimal("100.00"),
        )
        offer = Offer.objects.create(
            buyer_request=demand, seller=self.seller,
            offered_price=Decimal("100.00"), message="Offer", delivery_days=5,
        )
        self.order = Order.objects.create(
            buyer=self.buyer, seller=self.seller, offer=offer,
            buyer_request=demand, status=OrderStatus.ESCROW_FUNDED,
        )
        self.escrow = Escrow.objects.create(
            order=self.order, amount=Decimal("100.00"),
            status=EscrowStatus.LOCKED, funded_at=timezone.now(),
        )
        self.buyer_wallet = Wallet.objects.create(user=self.buyer, balance=Decimal("0.00"))
        Wallet.objects.create(user=self.seller, balance=Decimal("0.00"))
        self.dispute = Dispute.objects.create(
            order=self.order, raised_by=self.buyer,
            reason="Not delivered", description="Seller never shipped.",
        )
        self.client.force_authenticate(user=self.admin)

    def _cancel(self):
        return self.client.post(
            reverse("admin-order-cancel", args=[self.order.pk]),
            {"reason": REASON},
            format="json",
        )

    def _balance(self):
        return Wallet.objects.get(pk=self.buyer_wallet.pk).balance

    def test_cancel_refunds_funded_escrow_to_buyer(self):
        response = self._cancel()

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.order.refresh_from_db()
        self.escrow.refresh_from_db()
        self.dispute.refresh_from_db()

        self.assertEqual(self.order.status, OrderStatus.CANCELLED)
        self.assertEqual(self.order.refund_amount, Decimal("100.00"))
        self.assertEqual(self.escrow.status, EscrowStatus.REFUNDED)
        self.assertEqual(self._balance(), Decimal("100.00"))
        self.assertTrue(
            Transaction.objects.filter(
                wallet=self.buyer_wallet,
                type=Transaction.Type.REFUND,
                amount=Decimal("100.00"),
                reference=self.order.order_number,
            ).exists()
        )
        self.assertEqual(self.dispute.status, Dispute.Status.RESOLVED)
        self.assertEqual(self.dispute.resolution_type, Dispute.ResolutionType.FULL_REFUND)

    def test_cancel_unfunded_escrow_cancels_without_crediting(self):
        self.escrow.status = EscrowStatus.VERIFIED
        self.escrow.funded_at = None
        self.escrow.save(update_fields=("status", "funded_at", "updated_at"))

        response = self._cancel()

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.order.refresh_from_db()
        self.escrow.refresh_from_db()
        self.assertEqual(self.order.status, OrderStatus.CANCELLED)
        self.assertEqual(self.escrow.status, EscrowStatus.CANCELLED)
        self.assertIsNotNone(self.escrow.cancelled_at)
        self.assertEqual(self._balance(), Decimal("0.00"))

    def test_cancel_does_not_refund_an_already_refunded_escrow(self):
        self.escrow.status = EscrowStatus.REFUNDED
        self.escrow.refunded_at = timezone.now()
        self.escrow.save(update_fields=("status", "refunded_at", "updated_at"))
        self.order.status = OrderStatus.PROCESSING
        self.order.save(update_fields=("status", "updated_at"))

        response = self._cancel()

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.order.refresh_from_db()
        self.assertEqual(self.order.status, OrderStatus.CANCELLED)
        self.assertEqual(self._balance(), Decimal("0.00"))
        self.assertFalse(
            Transaction.objects.filter(
                wallet=self.buyer_wallet, type=Transaction.Type.REFUND
            ).exists()
        )

    def test_cancel_rejects_an_already_cancelled_order(self):
        self.order.status = OrderStatus.CANCELLED
        self.order.save(update_fields=("status", "updated_at"))

        response = self._cancel()

        self.assertEqual(response.status_code, status.HTTP_409_CONFLICT)
        self.assertEqual(self._balance(), Decimal("0.00"))

    def test_order_manager_without_superuser_access_cannot_refund_funded_escrow(self):
        self.client.force_authenticate(user=self.order_manager)

        response = self._cancel()

        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)
        self.order.refresh_from_db()
        self.escrow.refresh_from_db()
        self.dispute.refresh_from_db()
        self.assertEqual(self.order.status, OrderStatus.ESCROW_FUNDED)
        self.assertEqual(self.escrow.status, EscrowStatus.LOCKED)
        self.assertEqual(self.dispute.status, Dispute.Status.OPEN)
        self.assertEqual(self._balance(), Decimal("0.00"))
        self.assertFalse(Transaction.objects.exists())

    def test_escrow_manager_cannot_use_admin_refund_action(self):
        self.client.force_authenticate(user=self.escrow_manager)

        response = self.client.post(
            reverse("admin-escrow-refund", args=[self.escrow.pk]),
            {"reason": REASON},
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)
        self.escrow.refresh_from_db()
        self.assertEqual(self.escrow.status, EscrowStatus.LOCKED)
        self.assertEqual(self._balance(), Decimal("0.00"))
        self.assertFalse(Transaction.objects.exists())
