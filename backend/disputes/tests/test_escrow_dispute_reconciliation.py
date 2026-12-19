"""Regression tests for disputes stranded by an admin escrow refund/release.

Refunding or releasing an escrow from the Escrow admin page used to leave any
open dispute on that order untouched. The dispute action endpoints only accept
``disputed`` / ``under_review`` escrows, so every later action failed with
"Escrow status 'refunded' does not allow this action."

These tests pin both halves of the fix:
- the escrow admin actions now resolve the open dispute, and
- the repair command reconciles historical rows idempotently.
"""
from decimal import Decimal

from django.contrib.auth import get_user_model
from django.core.management import call_command
from django.urls import reverse
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APITestCase

from marketplace.models import (
    BuyerRequest,
    Category,
    Escrow,
    EscrowStatus,
    Offer,
    Order,
    OrderStatus,
)
from platform_settings.models import PlatformSetting
from transactions.models import Wallet

from ..models import Dispute, DisputeAuditLog

User = get_user_model()

REASON = "Refund approved after admin review."
NOTE = "Resolved after reviewing the evidence."


def make_user(email, **extra):
    return User.objects.create_user(
        email=email, password="testpass123", username=email.split("@")[0], **extra
    )


class EscrowDisputeReconciliationTests(APITestCase):
    def setUp(self):
        self.admin = User.objects.create_superuser(
            email="admin@test.com", username="admin", password="testpass123"
        )
        self.buyer = make_user("buyer@test.com", is_buyer=True)
        self.seller = make_user("seller@test.com", is_seller=True)
        self.platform = make_user("platform@test.com", is_staff=True)

        PlatformSetting.objects.create(
            key="platform_wallet_user_id",
            value=self.platform.id,
            label="Platform wallet",
        )
        PlatformSetting.objects.create(
            key="platform_commission_fee", value="1.00", label="Commission"
        )

        category = Category.objects.create(name="Phones", slug="phones")
        demand = BuyerRequest.objects.create(
            buyer=self.buyer,
            category=category,
            title="Disputed demand",
            budget=Decimal("100.00"),
        )
        offer = Offer.objects.create(
            buyer_request=demand,
            seller=self.seller,
            offered_price=Decimal("100.00"),
            message="Offer",
            delivery_days=5,
        )
        self.order = Order.objects.create(
            buyer=self.buyer,
            seller=self.seller,
            offer=offer,
            buyer_request=demand,
            status=OrderStatus.ESCROW_FUNDED,
        )
        self.escrow = Escrow.objects.create(
            order=self.order,
            amount=Decimal("100.00"),
            status=EscrowStatus.LOCKED,
            funded_at=timezone.now(),
        )
        self.dispute = Dispute.objects.create(
            order=self.order,
            raised_by=self.buyer,
            reason="Not as described",
            description="The item differs from the listing.",
        )

        Wallet.objects.create(user=self.buyer, balance=Decimal("0.00"))
        Wallet.objects.create(user=self.seller, balance=Decimal("0.00"))
        self.client.force_authenticate(user=self.admin)

    def _refund_escrow(self):
        return self.client.post(
            reverse("admin-escrow-refund", args=[self.escrow.pk]),
            {"reason": REASON},
            format="json",
        )

    def _release_escrow(self):
        return self.client.post(
            reverse("admin-escrow-release", args=[self.escrow.pk]),
            {"reason": REASON},
            format="json",
        )

    def test_escrow_refund_resolves_open_dispute(self):
        response = self._refund_escrow()

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.escrow.refresh_from_db()
        self.dispute.refresh_from_db()

        self.assertEqual(self.escrow.status, EscrowStatus.REFUNDED)
        self.assertEqual(self.dispute.status, Dispute.Status.RESOLVED)
        self.assertEqual(self.dispute.resolution_type, Dispute.ResolutionType.FULL_REFUND)
        self.assertEqual(self.dispute.resolved_by, self.admin)
        self.assertIsNotNone(self.dispute.resolved_at)
        self.assertTrue(
            DisputeAuditLog.objects.filter(
                dispute=self.dispute, action="refund"
            ).exists()
        )

    def test_escrow_release_resolves_open_dispute(self):
        response = self._release_escrow()

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.escrow.refresh_from_db()
        self.dispute.refresh_from_db()

        self.assertEqual(self.escrow.status, EscrowStatus.RELEASED)
        self.assertEqual(self.dispute.status, Dispute.Status.RESOLVED)
        self.assertEqual(self.dispute.resolution_type, Dispute.ResolutionType.FULL_RELEASE)

    def test_partial_refund_still_rejects_already_refunded_escrow(self):
        # Historical row: money already returned, dispute still open.
        self.escrow.status = EscrowStatus.REFUNDED
        self.escrow.refunded_at = timezone.now()
        self.escrow.save(update_fields=("status", "refunded_at", "updated_at"))

        response = self.client.post(
            reverse("admin-dispute-partial-refund", args=[self.dispute.pk]),
            {
                "note": NOTE,
                "partial_refund_buyer": "40.00",
                "partial_refund_seller": "60.00",
            },
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("does not allow this action", str(response.data))
        self.dispute.refresh_from_db()
        self.assertEqual(self.dispute.status, Dispute.Status.OPEN)

    def test_repair_command_resolves_historical_refund(self):
        self.escrow.status = EscrowStatus.REFUNDED
        self.escrow.refunded_at = timezone.now()
        self.escrow.save(update_fields=("status", "refunded_at", "updated_at"))

        call_command("reconcile_disputes")

        self.dispute.refresh_from_db()
        self.assertEqual(self.dispute.status, Dispute.Status.RESOLVED)
        self.assertEqual(self.dispute.resolution_type, Dispute.ResolutionType.FULL_REFUND)
        self.assertEqual(
            DisputeAuditLog.objects.filter(
                dispute=self.dispute, action="reconcile_escrow"
            ).count(),
            1,
        )

        # Idempotent: a second run does nothing.
        call_command("reconcile_disputes")
        self.assertEqual(
            DisputeAuditLog.objects.filter(
                dispute=self.dispute, action="reconcile_escrow"
            ).count(),
            1,
        )

    def test_repair_command_copies_split_amounts(self):
        self.escrow.status = EscrowStatus.SETTLED
        self.escrow.settled_at = timezone.now()
        self.escrow.settled_amount_buyer = Decimal("40.00")
        self.escrow.settled_amount_seller = Decimal("59.00")
        self.escrow.save(update_fields=(
            "status", "settled_at", "settled_amount_buyer",
            "settled_amount_seller", "updated_at",
        ))

        call_command("reconcile_disputes")

        self.dispute.refresh_from_db()
        self.assertEqual(self.dispute.status, Dispute.Status.RESOLVED)
        self.assertEqual(self.dispute.resolution_type, Dispute.ResolutionType.SPLIT)
        self.assertEqual(self.dispute.settled_amount_buyer, Decimal("40.00"))
        self.assertEqual(self.dispute.settled_amount_seller, Decimal("59.00"))

    def test_buyer_release_escrow_cannot_finalise_disputed_escrow(self):
        # The buyer-facing endpoint only accepts LOCKED escrows. Opening a
        # dispute moves the escrow to DISPUTED, so this path can never strand
        # an open dispute. Pin that contract.
        self.order.status = OrderStatus.DELIVERED
        self.order.save(update_fields=("status", "updated_at"))
        self.escrow.status = EscrowStatus.DISPUTED
        self.escrow.disputed_at = timezone.now()
        self.escrow.save(update_fields=("status", "disputed_at", "updated_at"))

        self.client.force_authenticate(user=self.buyer)
        response = self.client.post(
            reverse("order-release-escrow", args=[self.order.pk])
        )

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.escrow.refresh_from_db()
        self.dispute.refresh_from_db()
        self.assertEqual(self.escrow.status, EscrowStatus.DISPUTED)
        self.assertEqual(self.dispute.status, Dispute.Status.OPEN)

    def test_buyer_refund_escrow_cannot_finalise_disputed_escrow(self):
        # Refunds from the buyer are limited to FUNDED (pre-lock) escrows.
        self.escrow.status = EscrowStatus.DISPUTED
        self.escrow.disputed_at = timezone.now()
        self.escrow.save(update_fields=("status", "disputed_at", "updated_at"))

        self.client.force_authenticate(user=self.buyer)
        response = self.client.post(
            reverse("order-refund-escrow", args=[self.order.pk])
        )

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.escrow.refresh_from_db()
        self.dispute.refresh_from_db()
        self.assertEqual(self.escrow.status, EscrowStatus.DISPUTED)
        self.assertEqual(self.dispute.status, Dispute.Status.OPEN)
