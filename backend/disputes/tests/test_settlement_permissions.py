"""Only Chief can move escrow money through admin dispute actions.

Staff may still moderate and escalate disputes, but releasing, refunding, or
splitting escrow requires Chief. These tests also cover the guard
that blocks a split when the platform commission wallet is missing.
"""
from decimal import Decimal

from django.contrib.auth import get_user_model
from django.urls import reverse
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APITestCase

from accounts.models import StaffPermission, StaffPermissionAssignment, StaffProfile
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

NOTE = "Reviewed all evidence and decided the case."


def make_user(email, **extra):
    return User.objects.create_user(
        email=email, password="testpass123", username=email.split("@")[0], **extra
    )


def make_staff(email, role, codenames):
    user = make_user(email, is_staff=True)
    profile = StaffProfile.objects.create(user=user, role=role)
    for permission in StaffPermission.objects.filter(codename__in=codenames):
        StaffPermissionAssignment.objects.create(
            staff_profile=profile, permission=permission,
        )
    return user


class DisputeSettlementPermissionTests(APITestCase):
    def setUp(self):
        self.buyer = make_user("perm-buyer@test.com", is_buyer=True)
        self.seller = make_user("perm-seller@test.com", is_seller=True)
        self.platform = make_user("perm-platform@test.com", is_staff=True)

        self.moderator = make_staff(
            "perm-moderator@test.com", StaffProfile.Role.STAFF,
            ["view_disputes", "manage_disputes", "view_escrows"],
        )
        self.staff_without_dispute_view = make_staff(
            "perm-no-dispute-view@test.com", StaffProfile.Role.STAFF, [],
        )
        self.finance = make_staff(
            "perm-finance@test.com", StaffProfile.Role.STAFF,
            ["view_disputes", "view_escrows", "view_wallets", "manage_wallets"],
        )
        self.escrow_officer = make_staff(
            "perm-escrow@test.com", StaffProfile.Role.STAFF,
            ["view_disputes", "view_escrows", "manage_escrows"],
        )
        self.chief = make_user(
            email="perm-super@test.com",
            is_staff=True,
        )
        StaffProfile.objects.create(
            user=self.chief, role=StaffProfile.Role.CHIEF,
        )

        PlatformSetting.objects.create(
            key="platform_wallet_user_id", value=self.platform.id, label="Platform wallet",
        )
        PlatformSetting.objects.create(
            key="platform_commission_fee", value="1.00", label="Commission",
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
        self.platform_wallet = Wallet.objects.create(user=self.platform, balance=Decimal("0.00"))

    def test_staff_can_access_client_dispute_routes_without_custom_permissions(self):
        self.client.force_authenticate(user=self.staff_without_dispute_view)

        list_response = self.client.get(reverse("dispute-list"))
        detail_response = self.client.get(
            reverse("dispute-detail", args=[self.dispute.pk])
        )

        self.assertEqual(list_response.status_code, status.HTTP_200_OK)
        self.assertEqual(
            [item["id"] for item in list_response.data["results"]],
            [self.dispute.pk],
        )
        self.assertEqual(detail_response.status_code, status.HTTP_200_OK)

        self.client.force_authenticate(user=self.moderator)
        permitted_list_response = self.client.get(reverse("dispute-list"))
        permitted_detail_response = self.client.get(
            reverse("dispute-detail", args=[self.dispute.pk])
        )

        self.assertEqual(permitted_list_response.status_code, status.HTTP_200_OK)
        self.assertEqual(
            [item["id"] for item in permitted_list_response.data["results"]],
            [self.dispute.pk],
        )
        self.assertEqual(permitted_detail_response.status_code, status.HTTP_200_OK)

    def _act(self, user, url_name, payload=None):
        self.client.force_authenticate(user=user)
        return self.client.post(
            reverse(url_name, args=[self.dispute.pk]),
            payload if payload is not None else {"note": NOTE},
            format="json",
        )

    def _assert_money_untouched(self):
        self.buyer_wallet.refresh_from_db()
        self.seller_wallet.refresh_from_db()
        self.platform_wallet.refresh_from_db()
        self.escrow.refresh_from_db()
        self.dispute.refresh_from_db()
        self.assertEqual(self.buyer_wallet.balance, Decimal("0.00"))
        self.assertEqual(self.seller_wallet.balance, Decimal("0.00"))
        self.assertEqual(self.platform_wallet.balance, Decimal("0.00"))
        self.assertEqual(self.escrow.status, EscrowStatus.DISPUTED)
        self.assertEqual(self.dispute.status, Dispute.Status.OPEN)
        self.assertFalse(Transaction.objects.exists())

    # ── money actions are denied to Staff ────────────────────────────

    def test_staff_cannot_release_funds(self):
        response = self._act(self.moderator, "admin-dispute-release")

        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)
        self._assert_money_untouched()

    def test_staff_cannot_refund_funds(self):
        response = self._act(self.moderator, "admin-dispute-refund")

        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)
        self._assert_money_untouched()

    def test_staff_cannot_split_funds(self):
        response = self._act(
            self.moderator, "admin-dispute-partial-refund",
            {"note": NOTE, "partial_refund_buyer": "40.00", "partial_refund_seller": "60.00"},
        )

        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)
        self._assert_money_untouched()

    def test_staff_with_wallet_permissions_cannot_settle_disputes(self):
        response = self._act(self.finance, "admin-dispute-release")

        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)
        self._assert_money_untouched()

    def test_staff_cannot_resolve_via_public_dispute_endpoint(self):
        self.client.force_authenticate(user=self.moderator)
        response = self.client.patch(
            reverse("dispute-detail", args=[self.dispute.pk]),
            {"resolution_type": "full_release", "admin_notes": NOTE},
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)
        self._assert_money_untouched()

    # ── non-financial moderation still works ──────────────────────────

    def test_staff_can_still_escalate(self):
        response = self._act(self.moderator, "admin-dispute-escalate")

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.dispute.refresh_from_db()
        self.escrow.refresh_from_db()
        self.assertEqual(self.dispute.status, Dispute.Status.REVIEWING)
        self.assertEqual(self.escrow.status, EscrowStatus.UNDER_REVIEW)
        self.assertFalse(Transaction.objects.exists())

    def test_close_case_route_is_gone(self):
        """Closing a case without moving money orphaned funded escrows."""
        self.client.force_authenticate(user=self.moderator)
        response = self.client.post(
            f"/api/admin/disputes/{self.dispute.pk}/close/",
            {"note": NOTE},
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_404_NOT_FOUND)
        self.dispute.refresh_from_db()
        self.assertNotEqual(self.dispute.status, Dispute.Status.REJECTED)
        self.assertFalse(Transaction.objects.exists())

    # ── Chief can settle ──────────────────────────────────────────────

    def test_staff_with_escrow_permissions_cannot_release_funds(self):
        response = self._act(self.escrow_officer, "admin-dispute-release")

        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)
        self._assert_money_untouched()

    def test_chief_can_release_funds(self):
        response = self._act(self.chief, "admin-dispute-release")

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.seller_wallet.refresh_from_db()
        self.platform_wallet.refresh_from_db()
        self.escrow.refresh_from_db()
        self.dispute.refresh_from_db()
        self.assertEqual(self.seller_wallet.balance, Decimal("99.00"))
        self.assertEqual(self.platform_wallet.balance, Decimal("1.00"))
        self.assertEqual(self.escrow.status, EscrowStatus.SETTLED)
        self.assertEqual(self.dispute.status, Dispute.Status.RESOLVED)
        self.assertEqual(self.dispute.resolved_by, self.chief)

    def test_chief_split_records_buyer_refund_and_release_time(self):
        self.client.force_authenticate(user=self.chief)
        response = self.client.patch(
            reverse("dispute-detail", args=[self.dispute.pk]),
            {
                "resolution_type": "split",
                "settled_amount_buyer": "40.00",
                "settled_amount_seller": "60.00",
                "admin_notes": NOTE,
            },
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.order.refresh_from_db()
        self.escrow.refresh_from_db()
        self.assertEqual(self.order.refund_amount, Decimal("40.00"))
        self.assertIsNotNone(self.escrow.released_at)

    def test_staff_with_escrow_permissions_cannot_refund_funds(self):
        response = self._act(self.escrow_officer, "admin-dispute-refund")

        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)
        self._assert_money_untouched()

    def test_staff_with_escrow_permissions_cannot_resolve_via_public_dispute_endpoint(self):
        self.client.force_authenticate(user=self.escrow_officer)
        response = self.client.patch(
            reverse("dispute-detail", args=[self.dispute.pk]),
            {"resolution_type": "full_release", "admin_notes": NOTE},
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)
        self._assert_money_untouched()

    def test_staff_with_escrow_permissions_cannot_split_escrow(self):
        PlatformSetting.objects.filter(key="platform_wallet_user_id").delete()

        response = self._act(
            self.escrow_officer, "admin-dispute-partial-refund",
            {"note": NOTE, "partial_refund_buyer": "40.00", "partial_refund_seller": "60.00"},
        )

        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)
        self._assert_money_untouched()
