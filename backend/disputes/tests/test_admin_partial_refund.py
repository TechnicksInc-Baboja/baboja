"""Regression tests for the admin dispute partial-refund action.

The admin UI built the action URL from the raw action name, so "Partial
Refund" called ``/partial_refund/`` while the backend exposes
``/partial-refund/`` (and "Close Case" called ``/close_case/`` instead of
``/close/``). Those actions returned 404 from the admin area.

These tests pin the backend route and the split arithmetic so a partial
refund credits the buyer and the seller exactly once, net of commission.
"""
from decimal import Decimal

from django.contrib.auth import get_user_model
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
from transactions.models import Transaction, Wallet

from ..models import Dispute

User = get_user_model()

NOTE = "Resolved after reviewing the evidence."


def make_user(email, **extra):
    return User.objects.create_user(
        email=email, password="testpass123", username=email.split("@")[0], **extra
    )


class AdminDisputePartialRefundTests(APITestCase):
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
            status=OrderStatus.DISPUTED,
        )
        self.escrow = Escrow.objects.create(
            order=self.order,
            amount=Decimal("100.00"),
            status=EscrowStatus.DISPUTED,
            funded_at=timezone.now(),
        )
        self.dispute = Dispute.objects.create(
            order=self.order,
            raised_by=self.buyer,
            reason="Not as described",
            description="The item differs from the listing.",
        )

        self.buyer_wallet = Wallet.objects.create(user=self.buyer, balance=Decimal("0.00"))
        self.seller_wallet = Wallet.objects.create(user=self.seller, balance=Decimal("0.00"))
        self.client.force_authenticate(user=self.admin)

    def _url(self):
        return reverse("admin-dispute-partial-refund", args=[self.dispute.pk])

    def _post(self, buyer, seller, note=NOTE):
        return self.client.post(
            self._url(),
            {
                "note": note,
                "partial_refund_buyer": buyer,
                "partial_refund_seller": seller,
            },
            format="json",
        )

    def test_partial_refund_route_is_reachable(self):
        self.assertEqual(
            self._url(),
            f"/api/admin/disputes/{self.dispute.pk}/partial-refund/",
        )

    def test_escalate_does_not_require_action_in_body(self):
        response = self.client.post(
            reverse("admin-dispute-escalate", args=[self.dispute.pk]),
            {"note": NOTE},
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.dispute.refresh_from_db()
        self.assertEqual(self.dispute.status, Dispute.Status.REVIEWING)

    def test_split_credits_buyer_and_seller_net_of_commission(self):
        response = self._post("40.00", "60.00")

        self.assertEqual(response.status_code, status.HTTP_200_OK)

        self.buyer_wallet.refresh_from_db()
        self.seller_wallet.refresh_from_db()
        self.escrow.refresh_from_db()
        self.dispute.refresh_from_db()
        self.order.refresh_from_db()

        # Buyer gets the full buyer share; the seller pays the 1.00 commission.
        self.assertEqual(self.buyer_wallet.balance, Decimal("40.00"))
        self.assertEqual(self.seller_wallet.balance, Decimal("59.00"))
        platform_wallet = Wallet.objects.get(user=self.platform)
        self.assertEqual(platform_wallet.balance, Decimal("1.00"))

        self.assertEqual(self.escrow.status, EscrowStatus.SETTLED)
        self.assertIsNotNone(self.escrow.released_at)
        self.assertEqual(self.escrow.settled_amount_buyer, Decimal("40.00"))
        self.assertEqual(self.escrow.settled_amount_seller, Decimal("59.00"))

        self.assertEqual(self.dispute.status, Dispute.Status.RESOLVED)
        self.assertEqual(self.dispute.resolution_type, Dispute.ResolutionType.SPLIT)
        self.assertEqual(self.dispute.settled_amount_buyer, Decimal("40.00"))
        self.assertEqual(self.dispute.settled_amount_seller, Decimal("59.00"))

        self.assertEqual(self.order.status, OrderStatus.COMPLETED)
        self.assertEqual(self.order.refund_amount, Decimal("40.00"))
        self.assertEqual(self.order.seller_payout, Decimal("59.00"))
        self.assertEqual(self.order.platform_commission, Decimal("1.00"))

        # Exactly one refund and one release transaction were written.
        self.assertEqual(
            Transaction.objects.filter(
                wallet=self.buyer_wallet, type=Transaction.Type.REFUND
            ).count(),
            1,
        )
        self.assertEqual(
            Transaction.objects.filter(
                wallet=self.seller_wallet, type=Transaction.Type.ESCROW_RELEASE
            ).count(),
            1,
        )

    def test_amounts_must_equal_the_escrow_amount(self):
        response = self._post("40.00", "50.00")

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        detail = response.data["detail"]
        self.assertIn("₦", str(detail))
        self.assertNotIn("$", str(detail))
        self.buyer_wallet.refresh_from_db()
        self.seller_wallet.refresh_from_db()
        self.escrow.refresh_from_db()
        self.assertEqual(self.buyer_wallet.balance, Decimal("0.00"))
        self.assertEqual(self.seller_wallet.balance, Decimal("0.00"))
        self.assertEqual(self.escrow.status, EscrowStatus.DISPUTED)
        self.assertFalse(Transaction.objects.exists())

    def test_both_amounts_are_required(self):
        response = self.client.post(
            self._url(),
            {"note": NOTE, "partial_refund_buyer": "40.00"},
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.escrow.refresh_from_db()
        self.assertEqual(self.escrow.status, EscrowStatus.DISPUTED)

    def test_resolved_dispute_cannot_be_paid_out_again(self):
        first = self._post("40.00", "60.00")
        second = self._post("40.00", "60.00")

        self.assertEqual(first.status_code, status.HTTP_200_OK)
        self.assertEqual(second.status_code, status.HTTP_400_BAD_REQUEST)

        self.buyer_wallet.refresh_from_db()
        self.seller_wallet.refresh_from_db()
        self.assertEqual(self.buyer_wallet.balance, Decimal("40.00"))
        self.assertEqual(self.seller_wallet.balance, Decimal("59.00"))
