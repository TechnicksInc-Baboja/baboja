"""Phase 12 — offer lifecycle, negotiation pause, acceptance, escrow
integration, seller suspension mid-campaign and demand removal.

Covers Phase 12 items:

13. Offer submission (guards),           14. Multiple simultaneous offers,
15. Negotiation pause,                   16. Offer rejection,
17. Matching resumption,                 18. Offer acceptance,
19. Escrow integration,                  20. Seller suspension during an
                                             active campaign,
21. Demand removal (cancel and hard delete from All Demands).
"""
from datetime import timedelta
from decimal import Decimal
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from accounts.models import SellerProfile
from marketplace.models import (BuyerRequest, Category, Escrow,
                                EscrowAuditLog, EscrowStatus, Notification,
                                Offer, Order, OrderStatus)

from ..models import (DemandMatchState, DemandStateLog,
                      MatchNotificationLog, NotificationDispatch,
                      NotificationWave, ScoreRecord, SellerMatchingStatus)
from ..tasks import pause_matching_task

User = get_user_model()


def _notify_url(demand_id):
    return f"/api/buyer-requests/{demand_id}/offers/"


class OfferFlowBase(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.buyer = User.objects.create_user(
            email="of-buyer@test.com", password="x", username="of-buyer",
            is_buyer=True)
        cls.category = Category.objects.create(name="FlowCat",
                                               slug="flow-cat-p12")
        cls.demand = BuyerRequest.objects.create(
            buyer=cls.buyer, category=cls.category, title="Renovate roof",
            budget=Decimal("2000.00"), location="Lagos")
        BuyerRequest.objects.filter(id=cls.demand.id).update(
            moderation_status="approved")
        DemandMatchState.objects.get_or_create(
            demand_id=cls.demand.id,
            defaults={"status": DemandMatchState.Status.DRAFT})
        cls.seller_a = cls._seller("of-a")
        cls.seller_b = cls._seller("of-b")
        cls.seller_c = cls._seller("of-c")
        cls.seller_d = cls._seller("of-d")
        cls.seller_e = cls._seller("of-e")
        cls.seller_f = cls._seller("of-f")

    @classmethod
    def _seller(cls, name):
        user = User.objects.create_user(
            email=f"{name}@test.com", password="x", username=name,
            is_seller=True, is_verified=True)
        SellerProfile.objects.create(user=user)
        return user

    @staticmethod
    def arm_matching(demand_id):
        DemandMatchState.objects.filter(demand_id=demand_id).update(
            status=DemandMatchState.Status.MATCHING, is_active=True)

    def setUp(self):
        """Stub the heavy expensive pipeline for eager background tasks:
        the offer-flow tests exercise marketplace + signal semantics, not
        the embedding model (which would attempt a model download)."""
        super().setUp()
        self._run_patch = patch(
            "apps.matching_engine.services.matcher.Matcher.run_for_demand",
            lambda self, demand_id: [])
        self._run_patch.start()
        self.addCleanup(self._run_patch.stop)

    def notify(self, seller):
        """Give the seller a live matching opportunity on this demand."""
        MatchNotificationLog.objects.create(
            demand_id=self.demand.id, seller_id=seller.id,
            threshold_used=90.0, status=MatchNotificationLog.Status.SENT)

    def seller_client(self, seller):
        # wallet contact access is enforced before the matching guard
        from transactions.models import SellerContactAccess
        SellerContactAccess.objects.create(
            seller=seller, amount_paid=Decimal("0.00"),
            expires_at=timezone.now() + timedelta(days=7))
        client = APIClient()
        client.force_authenticate(user=seller)
        return client

    def buyer_client(self):
        client = APIClient()
        client.force_authenticate(user=self.buyer)
        return client

    def post_offer(self, seller, price="1800.00"):
        self.arm_matching(self.demand.id)
        with self.captureOnCommitCallbacks(execute=True):
            res = self.seller_client(seller).post(
                _notify_url(self.demand.id),
                {"offered_price": price, "message": "can do", "delivery_days": 3},
                format="json")
        return res

    def pending_wave(self, min_score="1.00"):
        ScoreRecord.objects.get_or_create(
            demand_id=self.demand.id, seller_id=self.seller_a.id,
            defaults={"buyer_id": self.buyer.id, "total_score": Decimal("95")})
        return NotificationWave.objects.create(
            demand_id=self.demand.id, wave_number=1,
            status=NotificationWave.Status.PENDING,
            min_score=Decimal(min_score), max_sellers=10,
            scheduled_at=timezone.now())


class OfferSubmissionTests(OfferFlowBase):
    """Phase 12 item 13 + security: suspended sellers & stale links."""

    def test_notified_seller_can_submit(self):
        self.notify(self.seller_a)
        res = self.post_offer(self.seller_a)
        self.assertEqual(res.status_code, 201, res.content[:300])
        self.assertTrue(Offer.objects.filter(
            buyer_request=self.demand, seller=self.seller_a,
            status=Offer.Status.PENDING).exists())

    def test_untouched_marketplace_path_still_allowed(self):
        """A seller with no matching notification can still offer via the
        classic All Demands flow (protected non-matching path)."""
        res = self.post_offer(self.seller_b)
        self.assertEqual(res.status_code, 201, res.content[:300])

    def test_duplicate_pending_offer_rejected(self):
        self.notify(self.seller_a)
        self.post_offer(self.seller_a)
        res = self.post_offer(self.seller_a)
        self.assertEqual(res.status_code, 400)
        self.assertEqual(
            Offer.objects.filter(seller=self.seller_a,
                                 buyer_request=self.demand).count(), 1)

    def test_seller_attempts_capped_at_three(self):
        self.notify(self.seller_a)
        for attempt in range(3):
            res = self.post_offer(self.seller_a)
            self.assertEqual(res.status_code, 201,
                             f"attempt {attempt + 1} should be allowed")
            offer = Offer.objects.filter(buyer_request=self.demand,
                                         seller=self.seller_a).latest("id")
            self.buyer_client().post(
                f"/api/offers/{offer.id}/reject/")
        res = self.post_offer(self.seller_a)
        self.assertEqual(res.status_code, 400)
        self.assertIn("exhausted", str(res.json()).lower())
        self.assertEqual(
            Offer.objects.filter(buyer_request=self.demand,
                                 seller=self.seller_a).count(),
            3,
        )

    def test_five_distinct_sellers_can_have_pending_offers(self):
        for seller in (
            self.seller_a, self.seller_b, self.seller_c,
            self.seller_d, self.seller_e,
        ):
            res = self.post_offer(seller)
            self.assertEqual(res.status_code, 201, res.content[:300])
        self.demand.refresh_from_db()
        self.assertFalse(self.demand.is_public)
        self.assertEqual(
            self.demand.offers.filter(status=Offer.Status.PENDING).count(), 5)

        res = self.post_offer(self.seller_f)
        self.assertEqual(res.status_code, 404)
        self.assertEqual(
            self.demand.offers.filter(status=Offer.Status.PENDING).count(), 5)

    def test_withdrawal_frees_slot_but_consumes_attempt(self):
        first = self.post_offer(self.seller_a)
        self.assertEqual(first.status_code, 201, first.content[:300])
        offer_id = first.json()["id"]
        withdrawn = self.seller_client(self.seller_a).post(
            f"/api/offers/{offer_id}/withdraw/")
        self.assertEqual(withdrawn.status_code, 200, withdrawn.content[:300])
        second = self.post_offer(self.seller_a)
        self.assertEqual(second.status_code, 201, second.content[:300])
        self.assertEqual(
            Offer.objects.filter(buyer_request=self.demand,
                                 seller=self.seller_a).count(), 2)

    def test_suspended_seller_cannot_submit(self):
        """Phase 12 security: an admin-suspended seller can never offer
        through a (stale) matching opportunity."""
        self.notify(self.seller_a)
        SellerMatchingStatus.objects.create(
            seller_id=self.seller_a.id, suspended=True)
        res = self.post_offer(self.seller_a)
        self.assertEqual(res.status_code, 403)
        self.assertFalse(Offer.objects.filter(seller=self.seller_a,
                                              buyer_request=self.demand)
                         .exists())

    def test_account_suspended_until_future_cannot_submit(self):
        self.notify(self.seller_a)
        User.objects.filter(id=self.seller_a.id).update(
            account_status="suspended",
            suspended_until=timezone.now() + timedelta(days=30))
        res = self.post_offer(self.seller_a)
        self.assertEqual(res.status_code, 403)


class NegotiationPauseTests(OfferFlowBase):
    """Matching pauses only when all five seller slots are occupied."""

    def setUp(self):
        self.arm_matching(self.demand.id)

    def test_fifth_offer_pauses_matching_and_cancels_pending_waves(self):
        for seller in (
            self.seller_a, self.seller_b, self.seller_c, self.seller_d,
        ):
            res = self.post_offer(seller)
            self.assertEqual(res.status_code, 201, res.content[:300])
        state = DemandMatchState.objects.get(demand_id=self.demand.id)
        self.assertEqual(state.status, DemandMatchState.Status.MATCHING)

        self.notify(self.seller_e)
        wave = self.pending_wave()
        res = self.post_offer(self.seller_e)
        self.assertEqual(res.status_code, 201, res.content[:300])
        state = DemandMatchState.objects.get(demand_id=self.demand.id)
        self.assertEqual(state.status, DemandMatchState.Status.NEGOTIATING)
        wave.refresh_from_db()
        self.assertEqual(wave.status, NotificationWave.Status.CANCELLED)
        self.assertTrue(NotificationDispatch.objects.filter(
            event="offer_received", recipient_id=self.buyer.id).exists())
        self.assertTrue(NotificationDispatch.objects.filter(
            event="negotiation_started",
            recipient_id=self.seller_e.id).exists())

    def test_delayed_pause_task_skips_when_capacity_reopened(self):
        for seller in (
            self.seller_a, self.seller_b, self.seller_c,
            self.seller_d, self.seller_e,
        ):
            res = self.post_offer(seller)
            self.assertEqual(res.status_code, 201, res.content[:300])
        pending = Offer.objects.get(
            buyer_request=self.demand, seller=self.seller_e,
            status=Offer.Status.PENDING,
        )
        self.buyer_client().post(f"/api/offers/{pending.id}/reject/")
        result = pause_matching_task.apply(
            kwargs={"demand_id": self.demand.id, "reason": "offer_received"}
        ).get()
        self.assertTrue(result["skipped"])
        state = DemandMatchState.objects.get(demand_id=self.demand.id)
        self.assertEqual(state.status, DemandMatchState.Status.MATCHING)


class MultipleOffersAndAcceptanceTests(OfferFlowBase):
    """Phase 12 items 14, 18 and 19."""

    def setUp(self):
        self.arm_matching(self.demand.id)
        self.notify(self.seller_a)
        self.notify(self.seller_b)
        self.offer_a = self._create(self.seller_a, "1800.00")
        self.offer_b = self._create(self.seller_b, "1750.00")

    def _create(self, seller, price):
        res = self.post_offer(seller, price)
        self.assertEqual(res.status_code, 201, res.content[:300])
        return Offer.objects.get(pk=res.json()["id"])

    def test_accepting_one_offer_keeps_the_others_pending(self):
        res = self.buyer_client().post(
            f"/api/offers/{self.offer_a.id}/accept/")
        self.assertEqual(res.status_code, 200, res.content[:300])
        self.offer_a.refresh_from_db()
        self.offer_b.refresh_from_db()
        self.assertEqual(self.offer_a.status, Offer.Status.ACCEPTED)
        self.assertEqual(self.offer_b.status, Offer.Status.PENDING)
        self.assertFalse(Notification.objects.filter(
            recipient=self.seller_b, type="offer_rejected").exists())

    def test_accept_creates_order_and_pending_verification_escrow(self):
        res = self.buyer_client().post(
            f"/api/offers/{self.offer_a.id}/accept/")
        self.assertEqual(res.status_code, 200)
        order = Order.objects.filter(buyer_request=self.demand,
                                     offer=self.offer_a).first()
        self.assertIsNotNone(order)
        self.assertEqual(order.total_amount, Decimal("1800.00"))
        escrow = Escrow.objects.filter(order=order).first()
        self.assertIsNotNone(escrow)
        self.assertEqual(escrow.amount == Decimal("1800.00"), True)
        self.assertEqual(escrow.status, EscrowStatus.VERIFICATION_PENDING)
        self.assertLessEqual(
            escrow.verification_pending_at,
            timezone.now() + timedelta(seconds=5))
        self.assertTrue(EscrowAuditLog.objects.filter(escrow=escrow).exists())

    def test_acceptance_moves_state_to_offer_accepted(self):
        self.buyer_client().post(f"/api/offers/{self.offer_a.id}/accept/")
        state = DemandMatchState.objects.get(demand_id=self.demand.id)
        self.assertEqual(state.status, DemandMatchState.State.OFFER_ACCEPTED
                         if hasattr(state, "State")
                         else DemandMatchState.Status.OFFER_ACCEPTED)

    def test_buyer_can_accept_another_offer_after_acceptance(self):
        self.buyer_client().post(f"/api/offers/{self.offer_a.id}/accept/")
        res = self.buyer_client().post(
            f"/api/offers/{self.offer_b.id}/accept/")
        self.assertEqual(res.status_code, 200, res.content[:300])
        self.offer_b.refresh_from_db()
        self.assertEqual(self.offer_b.status, Offer.Status.ACCEPTED)
        self.assertEqual(
            Order.objects.filter(buyer_request=self.demand).count(), 2)
        self.assertEqual(
            Escrow.objects.filter(order__buyer_request=self.demand).count(), 2)

    def test_buyer_can_accept_all_five_offers(self):
        offers = [self.offer_a, self.offer_b]
        for seller in (self.seller_c, self.seller_d, self.seller_e):
            res = self.post_offer(seller)
            self.assertEqual(res.status_code, 201, res.content[:300])
            offers.append(Offer.objects.get(pk=res.json()["id"]))
        for offer in offers:
            res = self.buyer_client().post(f"/api/offers/{offer.id}/accept/")
            self.assertEqual(res.status_code, 200, res.content[:300])
        self.assertEqual(
            Offer.objects.filter(buyer_request=self.demand,
                                 status=Offer.Status.ACCEPTED).count(), 5)
        self.assertEqual(
            Order.objects.filter(buyer_request=self.demand).count(), 5)
        self.assertEqual(
            Escrow.objects.filter(order__buyer_request=self.demand).count(), 5)

    def test_demand_metadata_reports_round_capacity_and_acceptance(self):
        response = self.buyer_client().get(f"/api/buyer-requests/{self.demand.id}/")
        self.assertEqual(response.status_code, 200, response.content[:300])
        self.assertEqual(response.data["marketplace_round"], 1)
        self.assertEqual(response.data["seller_slots_remaining"], 3)
        self.assertFalse(response.data["has_accepted_offer"])

        accepted = self.buyer_client().post(
            f"/api/offers/{self.offer_a.id}/accept/")
        self.assertEqual(accepted.status_code, 200, accepted.content[:300])
        response = self.buyer_client().get(f"/api/buyer-requests/{self.demand.id}/")
        self.assertEqual(response.data["seller_slots_remaining"], 0)
        self.assertTrue(response.data["has_accepted_offer"])

        listed = self.buyer_client().get("/api/buyer-requests/", {"buyer": "me"})
        self.assertEqual(listed.status_code, 200, listed.content[:300])
        row = next(item for item in listed.data["results"] if item["id"] == self.demand.id)
        self.assertEqual(row["marketplace_round"], 1)
        self.assertEqual(row["seller_slots_remaining"], 0)
        self.assertTrue(row["has_accepted_offer"])

    def test_demand_completes_only_after_all_accepted_orders_complete(self):
        for offer in (self.offer_a, self.offer_b):
            res = self.buyer_client().post(f"/api/offers/{offer.id}/accept/")
            self.assertEqual(res.status_code, 200, res.content[:300])
        orders = list(Order.objects.filter(buyer_request=self.demand))
        orders[0].status = OrderStatus.COMPLETED
        orders[0].save(update_fields=("status", "updated_at"))
        self.demand.refresh_from_db()
        self.assertEqual(self.demand.status, BuyerRequest.Status.ACCEPTED)

        orders[1].status = OrderStatus.COMPLETED
        orders[1].save(update_fields=("status", "updated_at"))
        self.demand.refresh_from_db()
        self.assertEqual(self.demand.status, BuyerRequest.Status.COMPLETED)
        self.assertFalse(self.demand.is_public)
        state = DemandMatchState.objects.get(demand_id=self.demand.id)
        self.assertEqual(state.status, DemandMatchState.Status.COMPLETED)

    def test_wave_engine_gated_with_five_pending_offers(self):
        """The wave engine cannot dispatch while all seller slots are full."""
        for seller in (self.seller_c, self.seller_d, self.seller_e):
            res = self.post_offer(seller)
            self.assertEqual(res.status_code, 201, res.content[:300])
        state = DemandMatchState.objects.get(demand_id=self.demand.id)
        self.assertEqual(state.status, DemandMatchState.Status.NEGOTIATING)
        wave = NotificationWave.objects.create(
            demand_id=self.demand.id, wave_number=1,
            status=NotificationWave.Status.PENDING,
            min_score=Decimal("1.00"), max_sellers=1,
            scheduled_at=timezone.now())
        from ..services.matcher import Matcher
        from ..selectors import get_matching_config
        with patch.object(Matcher, "__init__", lambda self: None):
            engine = Matcher()
        engine.config = get_matching_config()
        engine.send_wave(wave.id)
        wave.refresh_from_db()
        self.assertEqual(wave.status, NotificationWave.Status.CANCELLED)

    def test_offer_moderation_still_applies(self):
        """A rejected (moderation) offer path is untouched: ownership of
        accept/reject stays with the request's buyer."""
        res = self.seller_client(self.seller_c).post(
            f"/api/offers/{self.offer_a.id}/accept/")
        self.assertEqual(res.status_code, 403)


class OfferRejectionAndResumptionTests(OfferFlowBase):
    """Seller slots reopen immediately; a new round needs five rejections."""

    def setUp(self):
        self.arm_matching(self.demand.id)
        self.notify(self.seller_a)
        res = self.post_offer(self.seller_a)
        self.assertEqual(res.status_code, 201, res.content[:300])
        self.offer = Offer.objects.get(pk=res.json()["id"])

    def fill_round(self):
        offers = [self.offer]
        for seller in (self.seller_b, self.seller_c, self.seller_d, self.seller_e):
            res = self.post_offer(seller)
            self.assertEqual(res.status_code, 201, res.content[:300])
            offers.append(Offer.objects.get(pk=res.json()["id"]))
        return offers

    def reject(self, offer):
        with self.captureOnCommitCallbacks(execute=True):
            res = self.buyer_client().post(f"/api/offers/{offer.id}/reject/")
        self.assertEqual(res.status_code, 200, res.content[:300])

    def test_one_rejection_reopens_a_slot_without_starting_a_new_round(self):
        self.reject(self.offer)
        state = DemandMatchState.objects.get(demand_id=self.demand.id)
        self.assertEqual(state.status, DemandMatchState.Status.MATCHING)
        self.assertTrue(state.is_active)
        self.demand.refresh_from_db()
        self.assertTrue(self.demand.is_public)
        self.assertEqual(self.demand.marketplace_round, 1)
        self.assertEqual(
            self.demand.negotiation_status,
            BuyerRequest.NegotiationStatus.OPEN,
        )
        self.assertFalse(NotificationDispatch.objects.filter(
            event="negotiation_failed").exists())
        self.assertFalse(NotificationDispatch.objects.filter(
            event="demand_resumed").exists())

    def test_rejected_offer_cannot_be_rejected_twice(self):
        self.reject(self.offer)
        res = self.buyer_client().post(f"/api/offers/{self.offer.id}/reject/")
        self.assertEqual(res.status_code, 400)

    def test_withdrawal_reopens_matching_without_starting_a_new_round(self):
        res = self.seller_client(self.seller_a).post(
            f"/api/offers/{self.offer.id}/withdraw/")
        self.assertEqual(res.status_code, 200)
        state = DemandMatchState.objects.get(demand_id=self.demand.id)
        self.assertEqual(state.status, DemandMatchState.Status.MATCHING)
        self.demand.refresh_from_db()
        self.assertEqual(self.demand.marketplace_round, 1)
        self.assertTrue(self.demand.is_public)

    def test_manual_return_cannot_bypass_five_rejections(self):
        self.reject(self.offer)
        res = self.buyer_client().post(
            f"/api/buyer-requests/{self.demand.id}/return-to-marketplace/")
        self.assertEqual(res.status_code, 400)
        self.demand.refresh_from_db()
        self.assertEqual(self.demand.marketplace_round, 1)

    def test_five_rejections_reopen_a_new_marketplace_round(self):
        offers = self.fill_round()
        for offer in offers[:4]:
            self.reject(offer)
        self.demand.refresh_from_db()
        self.assertEqual(self.demand.marketplace_round, 1)
        self.assertTrue(self.demand.is_public)

        self.reject(offers[4])
        self.demand.refresh_from_db()
        self.assertEqual(self.demand.marketplace_round, 2)
        self.assertEqual(self.demand.status, BuyerRequest.Status.OPEN)
        self.assertTrue(self.demand.is_public)
        self.assertEqual(
            self.demand.negotiation_status,
            BuyerRequest.NegotiationStatus.OPEN,
        )
        state = DemandMatchState.objects.get(demand_id=self.demand.id)
        self.assertEqual(state.status, DemandMatchState.Status.MATCHING)
        for event in ("negotiation_failed", "demand_resumed"):
            self.assertEqual(NotificationDispatch.objects.filter(
                event=event, recipient_id=self.buyer.id).count(), 1)
            self.assertEqual(NotificationDispatch.objects.filter(
                event=event, recipient_id=self.seller_a.id).count(), 1)

    def test_four_rejections_and_one_withdrawal_do_not_start_a_new_round(self):
        offers = self.fill_round()
        for offer in offers[:4]:
            self.reject(offer)
        res = self.seller_client(self.seller_e).post(
            f"/api/offers/{offers[4].id}/withdraw/")
        self.assertEqual(res.status_code, 200, res.content[:300])
        self.demand.refresh_from_db()
        self.assertEqual(self.demand.marketplace_round, 1)
        self.assertTrue(self.demand.is_public)

    def test_acceptance_prevents_any_later_round_reopening(self):
        offers = self.fill_round()
        accepted = self.buyer_client().post(
            f"/api/offers/{offers[0].id}/accept/")
        self.assertEqual(accepted.status_code, 200, accepted.content[:300])
        for offer in offers[1:]:
            self.reject(offer)
        self.demand.refresh_from_db()
        self.assertEqual(self.demand.marketplace_round, 1)
        self.assertEqual(self.demand.status, BuyerRequest.Status.ACCEPTED)
        self.assertFalse(self.demand.is_public)
        self.assertFalse(NotificationDispatch.objects.filter(
            event="demand_resumed").exists())

    def test_seller_attempt_limit_still_applies_across_rounds(self):
        offers = self.fill_round()
        for offer in offers:
            self.reject(offer)
        self.demand.refresh_from_db()
        self.assertEqual(self.demand.marketplace_round, 2)

        for _ in range(2):
            res = self.post_offer(self.seller_a)
            self.assertEqual(res.status_code, 201, res.content[:300])
            offer = Offer.objects.filter(
                buyer_request=self.demand, seller=self.seller_a,
            ).latest("id")
            self.reject(offer)
        res = self.post_offer(self.seller_a)
        self.assertEqual(res.status_code, 400)
        self.assertIn("exhausted", str(res.json()).lower())

    def test_demand_pause_then_start_reopens_matching(self):
        self.reject(self.offer)
        state = DemandMatchState.objects.get(demand_id=self.demand.id)
        state.transition_to(DemandMatchState.Status.PAUSED,
                            reason="phase12 per-demand pause")
        res = self.buyer_client().post("/api/matching/start/",
                                       {"demand_id": self.demand.id})
        self.assertEqual(res.status_code, 200, res.content[:200])
        state = DemandMatchState.objects.get(demand_id=self.demand.id)
        self.assertEqual(state.status, DemandMatchState.Status.MATCHING)
        self.assertTrue(state.is_active)

    def test_matching_start_is_owner_or_staff_only(self):
        other = User.objects.create_user(
            email="of-other@test.com", password="x", username="of-other",
            is_buyer=True)
        self.reject(self.offer)
        state = DemandMatchState.objects.get(demand_id=self.demand.id)
        state.transition_to(DemandMatchState.Status.PAUSED,
                            reason="phase12 other-buyer probe")
        client = APIClient()
        client.force_authenticate(user=other)
        res = client.post("/api/matching/start/",
                          {"demand_id": self.demand.id})
        self.assertEqual(res.status_code, 403)


class SellerSuspensionDuringCampaignTests(OfferFlowBase):
    """Phase 12 item 20: suspending a seller mid-campaign removes every
    open opportunity they hold and is reflected server-side."""

    def _admin_client(self):
        from rest_framework.test import APIClient as _APIClient
        admin = User.objects.create_user(
            email="of-admin@test.com", password="x", username="of-admin",
            is_staff=True, is_superuser=True)
        client = _APIClient()
        client.force_authenticate(user=admin)
        return client

    def test_suspend_endpoint_flags_seller_and_cancels_opportunities(self):
        self.notify(self.seller_a)
        self.arm_matching(self.demand.id)
        res = self._admin_client().post(
            f"/api/admin/matching/seller-status/{self.seller_a.id}/suspend/",
            {"reason": "phase12 suspension mid-campaign"}, format="json")
        self.assertEqual(res.status_code, 200, res.content[:300])
        flag = SellerMatchingStatus.objects.get(seller_id=self.seller_a.id)
        self.assertTrue(flag.suspended)
        # The held opportunity is cancelled for the seller.
        self.assertTrue(NotificationDispatch.objects.filter(
            event="opportunity_cancelled_admin",
            recipient_id=self.seller_a.id).exists())
        # Even with a perfect cached score the seller cannot offer.
        res = self.post_offer(self.seller_a)
        self.assertEqual(res.status_code, 403)
        self.assertFalse(Offer.objects.filter(seller=self.seller_a,
                                              buyer_request=self.demand)
                         .exists())

    def test_invalid_admin_action_rejected(self):
        res = self._admin_client().post(
            f"/api/admin/matching/seller-status/{self.seller_a.id}/fire/",
            format="json")
        self.assertEqual(res.status_code, 400)

    def test_regular_user_cannot_toggle_seller_flags(self):
        res = self.seller_client(self.seller_a).post(
            f"/api/admin/matching/seller-status/{self.seller_a.id}/ban/",
            format="json")
        self.assertIn(res.status_code, (401, 403))
        self.assertFalse(
            SellerMatchingStatus.objects.filter(seller_id=self.seller_a.id,
                                                banned=True).exists())


class DemandRemovalTests(OfferFlowBase):
    """Phase 12 item 21: demand cancellation and All Demands deletion."""

    def setUp(self):
        self.arm_matching(self.demand.id)
        self.notify(self.seller_a)
        self.wave = self.pending_wave()

    def test_cancelled_demand_cancels_pending_waves_and_offers(self):
        req = BuyerRequest.objects.get(pk=self.demand.id)
        req.status = BuyerRequest.Status.CANCELLED
        req.save()
        state = DemandMatchState.objects.get(demand_id=self.demand.id)
        self.assertEqual(state.status, DemandMatchState.Status.CANCELLED)
        self.assertFalse(state.is_active)
        self.assertTrue(
            DemandStateLog.objects.filter(
                demand_id=self.demand.id,
                event=DemandStateLog.Event.CANCELLED,
            ).exists()
        )
        self.wave.refresh_from_db()
        self.assertEqual(self.wave.status, NotificationWave.Status.CANCELLED)
        # No new offers through the old opportunity link.
        res = self.post_offer(self.seller_a)
        self.assertEqual(res.status_code, 400)
        self.assertIn("open buyer requests", str(res.json()).lower())
        # The deterministic gate de-arms the engine too — a stale pending
        # wave can never dispatch against the cancelled demand.
        wave2 = NotificationWave.objects.create(
            demand_id=self.demand.id, wave_number=2,
            status=NotificationWave.Status.PENDING,
            min_score=Decimal("1.00"), max_sellers=1,
            scheduled_at=timezone.now())
        from ..services.matcher import Matcher
        from unittest.mock import patch
        with patch.object(Matcher, "__init__", lambda self: None):
            engine = Matcher()
        engine.config = __import__("apps.matching_engine.selectors",
                                   fromlist=["get_matching_config"]
                                   ).get_matching_config()
        engine.send_wave(wave2.id)
        wave2.refresh_from_db()
        self.assertEqual(wave2.status, NotificationWave.Status.CANCELLED)
        self.assertFalse(
            __import__("apps.matching_engine.models",
                       fromlist=["NotificationWaveLog"])
            .NotificationWaveLog.objects.filter(wave=wave2).exists())

    def test_hard_delete_demand_preserves_historical_records(self):
        """Deleting a demand from All Demands must never wipe matching
        history (auditable; safe rollback), and the orphaned engine rows
        must never re-activate."""
        demand_id = self.demand.id
        self.demand.delete()
        # History preserved (state/waves/scores are integer-FK rows).
        self.assertTrue(
            DemandMatchState.objects.filter(demand_id=demand_id).exists())
        self.assertTrue(
            NotificationWave.objects.filter(demand_id=demand_id).exists())
        self.assertTrue(
            ScoreRecord.objects.filter(demand_id=demand_id).exists())
        # …and the API op is a safe 404, not a 500.
        res = self.buyer_client().get(
            f"/api/matching/status/{demand_id}/")
        self.assertIn(res.status_code, (404, 400))
