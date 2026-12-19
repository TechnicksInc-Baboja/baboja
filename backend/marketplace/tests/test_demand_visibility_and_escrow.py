"""Regressions for demand-moderation visibility, offer rejection messages,
and escrow verification/cancellation.

Covers the reported bugs:
- unapproved demands appeared in seller-facing feeds/search but every offer
  was rejected with a misleading "no longer accepting offers" error;
- ``AttributeError: 'Order' object has no attribute 'escrow_id'`` on
  verify/cancel escrow (``escrow`` is a reverse OneToOne on ``Order``).
"""
from datetime import timedelta
from decimal import Decimal
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.test import SimpleTestCase
from django.utils import timezone
from rest_framework import status
from rest_framework.exceptions import ValidationError
from rest_framework.test import APITestCase

from apps.matching_engine.models import DemandMatchState
from apps.matching_engine.services.eligibility import assert_seller_can_offer
from platform_settings.models import PlatformSetting
from transactions.models import SellerContactAccess, Wallet

from ..models import (
    BuyerRequest,
    Category,
    DemandModerationAction,
    Escrow,
    EscrowStatus,
    Notification,
    Offer,
    Order,
    OrderStatus,
)
from ..signals import queue_notification_pushes

User = get_user_model()


def rows_of(response):
    data = response.data
    if isinstance(data, dict):
        return data.get("results", [])
    return data


def make_user(email, **extra):
    return User.objects.create_user(
        email=email, password="testpass123", username=email.split("@")[0], **extra
    )


class DemandModerationVisibilityTests(APITestCase):
    @classmethod
    def setUpTestData(cls):
        cls.category = Category.objects.create(name="Cameras", slug="cameras")
        cls.buyer = make_user("demand-owner@test.com", is_buyer=True)
        cls.seller = make_user("demand-seller@test.com", is_seller=True)

    def _make_demand(self, title, moderation_status, **extra):
        demand = BuyerRequest.objects.create(
            buyer=self.buyer,
            category=self.category,
            title=title,
            description=title,
            budget=Decimal("100.00"),
            quantity=1,
            location="Lagos",
            urgency="medium",
            is_public=True,
            **extra,
        )
        DemandMatchState.objects.update_or_create(
            demand_id=demand.id,
            defaults={
                "status": DemandMatchState.Status.MATCHING,
                "is_active": True,
            },
        )
        # Set moderation directly (bypassing the approval signal) so the
        # fixture does not depend on admin-side transition plumbing.
        BuyerRequest.objects.filter(pk=demand.id).update(
            moderation_status=moderation_status
        )
        demand.refresh_from_db()
        return demand

    def test_seller_feed_hides_pending_and_shows_approved(self):
        pending = self._make_demand(
            "Pending Camry", BuyerRequest.ModerationStatus.PENDING_REVIEW
        )
        approved = self._make_demand(
            "Approved Camry", BuyerRequest.ModerationStatus.APPROVED
        )

        self.client.force_authenticate(user=self.seller)
        res = self.client.get("/api/buyer-requests/")

        self.assertEqual(res.status_code, status.HTTP_200_OK)
        ids = {row["id"] for row in rows_of(res)}
        self.assertIn(approved.id, ids)
        self.assertNotIn(pending.id, ids)

    def test_anonymous_feed_hides_pending_and_shows_approved(self):
        pending = self._make_demand(
            "Hidden Camry", BuyerRequest.ModerationStatus.PENDING_REVIEW
        )
        approved = self._make_demand(
            "Visible Camry", BuyerRequest.ModerationStatus.APPROVED
        )

        res = self.client.get("/api/buyer-requests/")

        self.assertEqual(res.status_code, status.HTTP_200_OK)
        ids = {row["id"] for row in rows_of(res)}
        self.assertIn(approved.id, ids)
        self.assertNotIn(pending.id, ids)

    def test_seller_cannot_retrieve_pending_demand_detail(self):
        pending = self._make_demand(
            "Pending detail", BuyerRequest.ModerationStatus.PENDING_REVIEW
        )

        self.client.force_authenticate(user=self.seller)
        res = self.client.get(f"/api/buyer-requests/{pending.id}/")

        self.assertEqual(res.status_code, status.HTTP_404_NOT_FOUND)

    def test_owner_sees_pending_demand_and_moderation_status(self):
        pending = self._make_demand(
            "Owner pending", BuyerRequest.ModerationStatus.PENDING_REVIEW
        )

        self.client.force_authenticate(user=self.buyer)
        detail = self.client.get(f"/api/buyer-requests/{pending.id}/")
        self.assertEqual(detail.status_code, status.HTTP_200_OK)
        self.assertEqual(detail.data["moderation_status"], "pending_review")

        listed = self.client.get("/api/buyer-requests/", {"buyer": "me"})
        self.assertEqual(listed.status_code, status.HTTP_200_OK)
        self.assertIn(pending.id, {row["id"] for row in rows_of(listed)})

    def test_search_hides_pending_demand(self):
        pending = self._make_demand(
            "Toyota Camry pending", BuyerRequest.ModerationStatus.PENDING_REVIEW
        )
        approved = self._make_demand(
            "Toyota Camry approved", BuyerRequest.ModerationStatus.APPROVED
        )

        res = self.client.get("/api/demands/search/", {"q": "Toyota Camry"})

        self.assertEqual(res.status_code, status.HTTP_200_OK)
        ids = {row["id"] for row in rows_of(res)}
        self.assertIn(approved.id, ids)
        self.assertNotIn(pending.id, ids)

    def test_suggestions_hide_pending_demand(self):
        pending = self._make_demand(
            "Toyota Camry pending", BuyerRequest.ModerationStatus.PENDING_REVIEW
        )
        approved = self._make_demand(
            "Toyota Camry approved", BuyerRequest.ModerationStatus.APPROVED
        )

        res = self.client.get("/api/demands/search/suggestions/", {"q": "Toyota"})

        self.assertEqual(res.status_code, status.HTTP_200_OK)
        ids = {row["id"] for row in rows_of(res)}
        self.assertIn(approved.id, ids)
        self.assertNotIn(pending.id, ids)

    def test_moderation_status_is_read_only(self):
        """A buyer must not be able to self-approve via PATCH."""
        pending = self._make_demand(
            "Self approve attempt", BuyerRequest.ModerationStatus.PENDING_REVIEW
        )

        self.client.force_authenticate(user=self.buyer)
        res = self.client.patch(
            f"/api/buyer-requests/{pending.id}/",
            {"moderation_status": "approved"},
            format="json",
        )

        self.assertEqual(res.status_code, status.HTTP_200_OK)
        pending.refresh_from_db()
        self.assertEqual(
            pending.moderation_status, BuyerRequest.ModerationStatus.PENDING_REVIEW
        )


class AdminDemandApprovalTests(APITestCase):
    """Admin moderation actions must be atomic and race-safe.

    A duplicate approval used to re-run the whole pipeline (and could hit
    "database is locked" because the first request held the write lock while
    interpreting the demand). It must now return 400 and write nothing.
    """

    @classmethod
    def setUpTestData(cls):
        cls.category = Category.objects.create(name="Approvals", slug="approvals")
        cls.buyer = make_user("approval-buyer@test.com", is_buyer=True)
        cls.admin = make_user(
            "demand-admin@test.com", is_staff=True, is_superuser=True
        )

    def _make_pending_demand(self):
        return BuyerRequest.objects.create(
            buyer=self.buyer,
            category=self.category,
            title="Approve me",
            description="Approve me",
            budget=Decimal("100.00"),
            quantity=1,
            location="Lagos",
            urgency="medium",
        )

    def test_duplicate_approval_returns_400_and_writes_once(self):
        demand = self._make_pending_demand()
        url = f"/api/admin/demands/{demand.id}/approve/"
        self.client.force_authenticate(user=self.admin)

        first = self.client.post(
            url, {"note": "Approved after review."}, format="json"
        )
        second = self.client.post(
            url, {"note": "Approved after review."}, format="json"
        )

        self.assertEqual(first.status_code, status.HTTP_200_OK)
        self.assertEqual(second.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(
            DemandModerationAction.objects.filter(
                buyer_request=demand).count(), 1
        )
        self.assertEqual(
            Notification.objects.filter(
                reference_id=demand.id,
                type=Notification.Type.DEMAND_APPROVED,
            ).count(),
            1,
        )
        demand.refresh_from_db()
        self.assertEqual(
            demand.moderation_status,
            BuyerRequest.ModerationStatus.APPROVED,
        )

    def test_approval_invalidates_cached_buyer_feed(self):
        cache.clear()
        demand = self._make_pending_demand()
        other_buyer = make_user("another-approval-buyer@test.com", is_buyer=True)
        viewer = make_user("approval-feed-viewer@test.com", is_buyer=True)
        other = BuyerRequest.objects.create(
            buyer=other_buyer,
            category=self.category,
            title="Already public",
            budget=Decimal("100.00"),
            quantity=1,
            location="Lagos",
            urgency="medium",
        )
        BuyerRequest.objects.filter(pk=other.id).update(
            status=BuyerRequest.Status.OPEN,
            moderation_status=BuyerRequest.ModerationStatus.APPROVED,
            is_public=True,
        )

        self.client.force_authenticate(user=viewer)
        before = self.client.get("/api/discovery/feed/", {"page_size": 50})
        self.assertNotIn(
            demand.id, [row["id"] for row in before.data["results"]]
        )

        self.client.force_authenticate(user=self.admin)
        with self.captureOnCommitCallbacks(execute=True):
            approved = self.client.post(
                f"/api/admin/demands/{demand.id}/approve/",
                {"note": "Approved after review."},
                format="json",
            )
        self.assertEqual(approved.status_code, status.HTTP_200_OK, approved.data)

        self.client.force_authenticate(user=viewer)
        after = self.client.get("/api/discovery/feed/", {"page_size": 50})
        self.assertIn(
            demand.id, [row["id"] for row in after.data["results"]]
        )


class OfferRejectionMessageTests(APITestCase):
    @classmethod
    def setUpTestData(cls):
        cls.category = Category.objects.create(name="Vehicles", slug="vehicles")
        cls.buyer = make_user("offer-buyer@test.com", is_buyer=True)
        cls.seller = make_user("offer-seller@test.com", is_seller=True)

    def _make_demand(self, moderation_status, demand_status=BuyerRequest.Status.OPEN):
        demand = BuyerRequest.objects.create(
            buyer=self.buyer,
            category=self.category,
            title="I need a toyota Camry",
            budget=Decimal("5000.00"),
            quantity=1,
            location="Lagos",
            urgency="high",
            is_public=True,
        )
        DemandMatchState.objects.update_or_create(
            demand_id=demand.id,
            defaults={
                "status": DemandMatchState.Status.MATCHING,
                "is_active": True,
            },
        )
        # Direct updates keep the fixture independent of admin transitions.
        BuyerRequest.objects.filter(pk=demand.id).update(
            moderation_status=moderation_status, status=demand_status
        )
        demand.refresh_from_db()
        return demand

    def _grant_contact_access(self):
        SellerContactAccess.objects.create(
            seller=self.seller,
            expires_at=timezone.now() + timedelta(days=1),
            amount_paid=Decimal("0.00"),
        )

    def _offer_payload(self):
        return {
            "offered_price": "4800.00",
            "message": "I can supply this.",
            "delivery_days": 3,
        }

    def test_pending_demand_api_message_explains_review(self):
        demand = self._make_demand(BuyerRequest.ModerationStatus.PENDING_REVIEW)
        self._grant_contact_access()

        self.client.force_authenticate(user=self.seller)
        res = self.client.post(
            f"/api/buyer-requests/{demand.id}/offers/",
            self._offer_payload(),
            format="json",
        )

        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("awaiting review", res.data["buyer_request"])
        self.assertNotIn("no longer accepting", res.data["buyer_request"])
        self.assertFalse(Offer.objects.filter(buyer_request=demand).exists())

    def test_ineligible_demand_does_not_charge_contact_fee(self):
        """Eligibility is checked before the fee is taken.

        Regression: the contact fee was charged before the offer eligibility
        guard, so a rejected offer could still debit the seller.
        """
        demand = self._make_demand(BuyerRequest.ModerationStatus.PENDING_REVIEW)
        seller_wallet = Wallet.objects.create(user=self.seller, balance=Decimal("1000.00"))
        platform = make_user("offer-platform@test.com", is_staff=True)
        Wallet.objects.create(user=platform, balance=Decimal("0.00"))
        PlatformSetting.objects.create(
            key="platform_wallet_user_id", value=platform.id, label="Platform wallet",
        )

        self.client.force_authenticate(user=self.seller)
        res = self.client.post(
            f"/api/buyer-requests/{demand.id}/offers/",
            self._offer_payload(),
            format="json",
        )

        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)
        seller_wallet.refresh_from_db()
        self.assertEqual(seller_wallet.balance, Decimal("1000.00"))
        self.assertFalse(
            SellerContactAccess.objects.filter(seller=self.seller).exists()
        )
        self.assertFalse(Offer.objects.filter(buyer_request=demand).exists())

    def test_pending_demand_guard_message(self):
        demand = self._make_demand(BuyerRequest.ModerationStatus.PENDING_REVIEW)

        with self.assertRaises(ValidationError) as ctx:
            assert_seller_can_offer(self.seller, demand)

        message = ctx.exception.detail["buyer_request"]
        self.assertIn("awaiting review", str(message))

    def test_paused_demand_message(self):
        demand = self._make_demand(BuyerRequest.ModerationStatus.APPROVED)
        DemandMatchState.objects.filter(demand_id=demand.id).update(
            status=DemandMatchState.Status.PAUSED, is_active=True
        )

        with self.assertRaises(ValidationError) as ctx:
            assert_seller_can_offer(self.seller, demand)

        self.assertIn("paused", str(ctx.exception.detail["buyer_request"]))

    def test_offer_accepted_message(self):
        demand = self._make_demand(BuyerRequest.ModerationStatus.APPROVED)
        DemandMatchState.objects.filter(demand_id=demand.id).update(
            status=DemandMatchState.Status.OFFER_ACCEPTED, is_active=False
        )

        with self.assertRaises(ValidationError) as ctx:
            assert_seller_can_offer(self.seller, demand)

        self.assertIn("already been accepted", str(ctx.exception.detail["buyer_request"]))

    def test_closed_demand_message(self):
        demand = self._make_demand(
            BuyerRequest.ModerationStatus.APPROVED,
            demand_status=BuyerRequest.Status.CANCELLED,
        )

        with self.assertRaises(ValidationError) as ctx:
            assert_seller_can_offer(self.seller, demand)

        self.assertIn("closed", str(ctx.exception.detail["buyer_request"]))


class EscrowEndToEndTests(APITestCase):
    @classmethod
    def setUpTestData(cls):
        cls.buyer = make_user("escrow-buyer@test.com", is_buyer=True)
        cls.seller = make_user("escrow-seller@test.com", is_seller=True)
        cls.category = Category.objects.create(name="Phones", slug="phones")
        cls.demand = BuyerRequest.objects.create(
            buyer=cls.buyer,
            category=cls.category,
            title="Escrow demand",
            budget=Decimal("100.00"),
        )
        BuyerRequest.objects.filter(pk=cls.demand.pk).update(
            moderation_status=BuyerRequest.ModerationStatus.APPROVED
        )
        cls.demand.refresh_from_db()
        cls.offer = Offer.objects.create(
            buyer_request=cls.demand,
            seller=cls.seller,
            offered_price=Decimal("90.00"),
            message="Offer",
            delivery_days=5,
        )

    def _make_order(self, escrow_status=EscrowStatus.VERIFICATION_PENDING):
        order = Order.objects.create(
            buyer=self.buyer,
            seller=self.seller,
            offer=self.offer,
            buyer_request=self.demand,
            status=OrderStatus.PENDING_PAYMENT,
        )
        escrow = Escrow.objects.create(
            order=order, amount=Decimal("90.00"), status=escrow_status
        )
        return order, escrow

    def test_buyer_can_verify_escrow(self):
        order, escrow = self._make_order()

        self.client.force_authenticate(user=self.buyer)
        res = self.client.post(f"/api/orders/{order.id}/verify-escrow/")

        self.assertEqual(res.status_code, status.HTTP_200_OK)
        escrow.refresh_from_db()
        self.assertIsNotNone(escrow.buyer_verified_at)

    def test_seller_can_verify_escrow(self):
        order, escrow = self._make_order()

        self.client.force_authenticate(user=self.seller)
        res = self.client.post(f"/api/orders/{order.id}/verify-escrow/")

        self.assertEqual(res.status_code, status.HTTP_200_OK)
        escrow.refresh_from_db()
        self.assertIsNotNone(escrow.seller_verified_at)

    def test_buyer_can_cancel_escrow(self):
        order, escrow = self._make_order(escrow_status=EscrowStatus.PENDING)

        self.client.force_authenticate(user=self.buyer)
        res = self.client.post(f"/api/orders/{order.id}/cancel-escrow/")

        self.assertEqual(res.status_code, status.HTTP_200_OK)
        escrow.refresh_from_db()
        order.refresh_from_db()
        self.assertEqual(escrow.status, EscrowStatus.CANCELLED)
        self.assertEqual(order.status, OrderStatus.CANCELLED)

    def test_fund_escrow_reports_shortfall_when_balance_is_low(self):
        order, escrow = self._make_order(escrow_status=EscrowStatus.VERIFIED)
        wallet, _ = Wallet.objects.get_or_create(user=self.buyer)
        wallet.balance = Decimal("10.00")
        wallet.save(update_fields=("balance", "updated_at"))

        self.client.force_authenticate(user=self.buyer)
        res = self.client.post(f"/api/orders/{order.id}/fund-escrow/")

        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(res.data["detail"], "Insufficient wallet balance.")
        self.assertEqual(res.data["balance"], "10.00")
        self.assertEqual(res.data["required"], "90.00")
        self.assertEqual(res.data["shortfall"], "80.00")
        escrow.refresh_from_db()
        self.assertEqual(escrow.status, EscrowStatus.VERIFIED)

    def test_buyer_can_fund_verified_escrow(self):
        order, escrow = self._make_order(escrow_status=EscrowStatus.VERIFIED)
        wallet, _ = Wallet.objects.get_or_create(user=self.buyer)
        wallet.balance = Decimal("100.00")
        wallet.save(update_fields=("balance", "updated_at"))

        self.client.force_authenticate(user=self.buyer)
        res = self.client.post(f"/api/orders/{order.id}/fund-escrow/")

        self.assertEqual(res.status_code, status.HTTP_200_OK)
        escrow.refresh_from_db()
        order.refresh_from_db()
        wallet.refresh_from_db()
        self.assertEqual(escrow.status, EscrowStatus.FUNDED)
        self.assertEqual(order.status, OrderStatus.ESCROW_FUNDED)
        self.assertEqual(wallet.balance, Decimal("10.00"))


class PublicFeedOrderingTests(APITestCase):
    """The public demand feed must be orderable by ``updated_at``.

    Approval by moderation bumps ``updated_at`` but not ``created_at``. The
    "N New Demands" banner polls ``?ordering=-updated_at`` so a demand created
    days ago but approved today is surfaced; ordering by ``created_at`` alone
    would hide it behind newer demands.
    """

    @classmethod
    def setUpTestData(cls):
        cls.category = Category.objects.create(name="Ordering", slug="ordering")
        cls.buyer = make_user("ordering-owner@test.com", is_buyer=True)

    def _make_approved(self, title, created_at):
        demand = BuyerRequest.objects.create(
            buyer=self.buyer,
            category=self.category,
            title=title,
            description=title,
            budget=Decimal("100.00"),
            quantity=1,
            location="Lagos",
            urgency="medium",
            is_public=True,
        )
        # auto_now_add ignores an explicit created_at, so force both timestamps.
        BuyerRequest.objects.filter(pk=demand.pk).update(
            created_at=created_at,
            updated_at=created_at,
            moderation_status=BuyerRequest.ModerationStatus.APPROVED,
        )
        demand.refresh_from_db()
        return demand

    def test_updated_at_ordering_surfaces_later_approved_older_demand(self):
        now = timezone.now()
        older = self._make_approved("Older demand", now - timedelta(days=10))
        newer = self._make_approved("Newer demand", now - timedelta(days=1))

        # The older demand was approved just now; its created_at stays old.
        BuyerRequest.objects.filter(pk=older.pk).update(updated_at=now)

        res = self.client.get("/api/buyer-requests/", {"ordering": "-updated_at"})
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        ids = [row["id"] for row in rows_of(res)]
        self.assertEqual(ids[0], older.id)

        # Default ordering is still newest-created first.
        default_res = self.client.get("/api/buyer-requests/")
        self.assertEqual(default_res.status_code, status.HTTP_200_OK)
        default_ids = [row["id"] for row in rows_of(default_res)]
        self.assertEqual(default_ids[0], newer.id)


class OfferAcceptNotificationTests(APITestCase):
    def test_accepting_one_offer_keeps_other_offers_open_without_rejection_notices(self):
        buyer = make_user("accept-buyer@test.com", is_buyer=True)
        category = Category.objects.create(name="Acceptance", slug="acceptance")
        demand = BuyerRequest.objects.create(
            buyer=buyer,
            category=category,
            title="Acceptance demand",
            description="A demand for independent offer decisions.",
            budget=Decimal("100.00"),
            quantity=1,
            location="Lagos",
            urgency="medium",
            is_public=True,
        )
        DemandMatchState.objects.update_or_create(
            demand_id=demand.id,
            defaults={"status": DemandMatchState.Status.MATCHING, "is_active": True},
        )
        sellers = [make_user(f"accept-seller-{i}@test.com", is_seller=True) for i in range(3)]
        offers = [
            Offer.objects.create(
                buyer_request=demand,
                seller=seller,
                offered_price=Decimal("90.00"),
                message="Available",
                delivery_days=2,
            )
            for seller in sellers
        ]
        self.client.force_authenticate(user=buyer)

        response = self.client.post(f"/api/offers/{offers[0].id}/accept/")

        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)
        offers[0].refresh_from_db()
        self.assertEqual(offers[0].status, Offer.Status.ACCEPTED)
        self.assertEqual(
            list(Offer.objects.filter(pk__in=[offer.pk for offer in offers[1:]])
                 .values_list("status", flat=True)),
            [Offer.Status.PENDING, Offer.Status.PENDING],
        )
        self.assertFalse(Notification.objects.filter(
            type=Notification.Type.OFFER_REJECTED,
            recipient_id__in=[seller.id for seller in sellers[1:]],
        ).exists())
        accepted_notice = Notification.objects.get(
            type=Notification.Type.OFFER_ACCEPTED,
            recipient=sellers[0],
        )
        self.assertIn(demand.title, accepted_notice.message)
        self.assertEqual(
            Order.objects.filter(buyer_request=demand).count(), 1)
        self.assertTrue(Order.objects.filter(buyer_request=demand, offer=offers[0]).exists())


class NotificationPushQueueTests(SimpleTestCase):
    @patch("marketplace.signals.transaction.on_commit")
    @patch("marketplace.signals.NotificationPreference.objects.filter")
    @patch("marketplace.tasks.deliver_notification_push_task")
    def test_bulk_queue_defers_push_and_respects_preferences(
        self, deliver_task, preference_filter, on_commit
    ):
        enabled = Notification(
            pk=101,
            recipient_id=11,
            type=Notification.Type.OFFER_REJECTED,
            title="Offer Withdrawn",
            message="Another offer was accepted.",
        )
        disabled = Notification(
            pk=102,
            recipient_id=12,
            type=Notification.Type.OFFER_REJECTED,
            title="Offer Withdrawn",
            message="Another offer was accepted.",
        )
        preference_filter.return_value.values_list.return_value = [disabled.recipient_id]

        queue_notification_pushes([enabled, disabled])

        on_commit.assert_called_once()
        deliver_task.assert_not_called()
        deliver_task.delay.assert_not_called()
        on_commit.call_args.args[0]()
        if deliver_task.called:
            deliver_task.assert_called_once_with(enabled.pk)
        else:
            deliver_task.delay.assert_called_once_with(enabled.pk)

