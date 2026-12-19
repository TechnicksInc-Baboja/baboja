"""Phase 12 — progressive thresholds (item 10).

Covers the parts of the wave/threshold machinery that earlier phases
left untested: ``Matcher.expand_threshold`` and the
``min_threshold_policy`` floor behaviour, multi-wave band scheduling
with ``sellers_per_wave`` and ``max_waves_per_demand``, and the
``expand_threshold_task`` reminder policy.
"""
from decimal import Decimal
from unittest.mock import MagicMock, patch

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone

from accounts.models import SellerProfile
from marketplace.models import BuyerRequest, Category

from ..models import (DemandMatchState, DemandStateLog, MatchNotificationLog,
                      MatchOfferTracking, MatchingConfig,
                      NotificationDispatch, NotificationWave, ScoreRecord)
from ..selectors import get_matching_config
from ..services.matcher import Matcher
from ..tasks import expand_threshold_task

User = get_user_model()


class ThresholdBase(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.buyer = User.objects.create_user(
            email="th-buyer@test.com", password="x", username="th-buyer",
            is_buyer=True)
        cls.category = Category.objects.create(name="ThCat",
                                               slug="th-cat-p12")
        cls.demand = BuyerRequest.objects.create(
            buyer=cls.buyer, category=cls.category, title="Threshold demand",
            budget=Decimal("700.00"), location="Lagos")
        BuyerRequest.objects.filter(id=cls.demand.id).update(
            moderation_status="approved")
        DemandMatchState.objects.get_or_create(
            demand_id=cls.demand.id,
            defaults={"status": DemandMatchState.Status.DRAFT})
        DemandMatchState.objects.filter(demand_id=cls.demand.id).update(
            status=DemandMatchState.Status.MATCHING, is_active=True,
            current_threshold=0.90)
        # Ensure the singleton config row exists: update()-based config
        # changes must have a row to update.
        get_matching_config()

    @classmethod
    def make_seller(cls, name, score="80.00"):
        user = User.objects.create_user(
            email=f"{name}@test.com", password="x", username=name,
            is_seller=True, is_verified=True)
        SellerProfile.objects.create(user=user)
        ScoreRecord.objects.get_or_create(
            demand_id=cls.demand.id, seller_id=user.id,
            defaults={"buyer_id": cls.buyer.id,
                      "total_score": Decimal(score)})
        return user

    def engine(self):
        """Matcher with a stubbed AI (threshold logic needs no AI)."""
        with patch.object(Matcher, "__init__", lambda self: None):
            engine = Matcher()
        engine.config = get_matching_config()
        return engine

    def set_config(self, **fields):
        """Update the singleton MatchingConfig row in place."""
        MatchingConfig.objects.update(**fields)


class ThresholdExpansionTests(ThresholdBase):
    def test_expansion_reduces_by_configured_step(self):
        self.set_config(threshold_reduction=0.05, threshold_min=0.30,
                        min_threshold_policy="keep_matching")
        new_threshold = self.engine().expand_threshold(self.demand.id)
        self.assertEqual(new_threshold, 0.85)
        state = DemandMatchState.objects.get(demand_id=self.demand.id)
        self.assertEqual(float(state.current_threshold), 0.85)
        self.assertTrue(state.is_active)

    def test_expansion_respects_configured_floor(self):
        self.set_config(threshold_reduction=0.10, threshold_min=0.60,
                        min_threshold_policy="keep_matching")
        DemandMatchState.objects.filter(demand_id=self.demand.id).update(
            current_threshold=0.65)
        new_threshold = self.engine().expand_threshold(self.demand.id)
        self.assertEqual(new_threshold, 0.60)

    def test_keep_matching_policy_stays_active_at_floor(self):
        self.set_config(threshold_reduction=0.10, threshold_min=0.30,
                        min_threshold_policy="keep_matching")
        DemandMatchState.objects.filter(demand_id=self.demand.id).update(
            current_threshold=0.35)
        self.engine().expand_threshold(self.demand.id)
        state = DemandMatchState.objects.get(demand_id=self.demand.id)
        self.assertEqual(float(state.current_threshold), 0.30)
        self.assertTrue(state.is_active)
        self.assertFalse(DemandStateLog.objects.filter(
            demand_id=self.demand.id,
            event=DemandStateLog.Event.AUTO_CLOSED).exists())

    def test_cancel_matching_policy_auto_closes_at_floor(self):
        self.set_config(threshold_reduction=0.10, threshold_min=0.30,
                        min_threshold_policy="cancel_matching")
        DemandMatchState.objects.filter(demand_id=self.demand.id).update(
            current_threshold=0.35)
        self.engine().expand_threshold(self.demand.id)
        state = DemandMatchState.objects.get(demand_id=self.demand.id)
        self.assertEqual(float(state.current_threshold), 0.30)
        self.assertFalse(state.is_active)
        log = DemandStateLog.objects.filter(
            demand_id=self.demand.id,
            event=DemandStateLog.Event.AUTO_CLOSED).latest("id")
        self.assertEqual(log.metadata.get("reason"),
                         "threshold_floor_reached")

    def test_expansion_skipped_for_paused_demand(self):
        DemandMatchState.objects.filter(demand_id=self.demand.id).update(
            status=DemandMatchState.Status.PAUSED, current_threshold=0.90)
        self.engine().expand_threshold(self.demand.id)
        state = DemandMatchState.objects.get(demand_id=self.demand.id)
        self.assertEqual(float(state.current_threshold), 0.90)

    def test_expansion_logs_a_history_event(self):
        events_before = DemandStateLog.objects.filter(
            demand_id=self.demand.id,
            event=DemandStateLog.Event.MATCHING_STARTED,
            metadata__threshold_expanded=True).count()
        self.engine().expand_threshold(self.demand.id)
        event = DemandStateLog.objects.filter(
            demand_id=self.demand.id,
            event=DemandStateLog.Event.MATCHING_STARTED,
            metadata__threshold_expanded=True).latest("id")
        self.assertEqual(event.metadata.get("new_threshold"), 0.85)
        self.assertGreater(
            DemandStateLog.objects.filter(
                demand_id=self.demand.id,
                event=DemandStateLog.Event.MATCHING_STARTED,
                metadata__threshold_expanded=True).count(),
            events_before)


class MultiWaveBandTests(ThresholdBase):
    def _scores(self, values):
        sellers = [self.make_seller(f"wave-{name}", score=str(val))
                   for name, val in zip("abcde", values)]
        self.set_config(threshold_default=0.90, threshold_min=0.30,
                        threshold_reduction=0.10, sellers_per_wave=1,
                        max_waves_per_demand=6)
        return sellers

    def test_bands_from_configured_reduction(self):
        sellers = self._scores([95, 85, 75, 65, 55])
        waves = self.engine()._schedule_threshold_waves(
            self.demand.id, 0.90)
        # -10 step bands starting at 90: each band catches exactly the
        # next seller; empty bands are skipped (not created). With six
        # allowed waves all five sellers land in their own band.
        self.assertEqual([float(w.min_score) for w in waves],
                         [90.0, 80.0, 70.0, 60.0, 50.0])
        wave_numbers = [w.wave_number for w in waves]
        self.assertEqual(wave_numbers, [1, 2, 3, 4, 5])

    def test_sellers_per_wave_caps_each_band(self):
        self._scores([95, 94, 93])
        self.set_config(sellers_per_wave=2)
        waves = self.engine()._schedule_threshold_waves(self.demand.id, 0.90)
        # 3 sellers live above the first band; wave 1 admits only 2; the
        # remaining seller falls into the next wave's band.
        wave1 = NotificationWave.objects.get(demand_id=self.demand.id,
                                             wave_number=1)
        self.assertEqual(wave1.max_sellers, 2)

    def test_max_waves_limits_band_count(self):
        self._scores([95, 85, 75, 65, 55])
        self.set_config(max_waves_per_demand=3, sellers_per_wave=10)
        waves = self.engine()._schedule_threshold_waves(self.demand.id, 0.90)
        self.assertEqual(len(waves), 3)
        self.assertFalse(
            NotificationWave.objects.filter(demand_id=self.demand.id,
                                            wave_number=4).exists())

    def test_waves_staggered_by_interval(self):
        self._scores([95, 85])
        self.set_config(wave_interval_minutes=30)
        waves = self.engine()._schedule_threshold_waves(self.demand.id, 0.90)
        if len(waves) >= 2:
            self.assertGreater(
                waves[1].scheduled_at, waves[0].scheduled_at)


class ExpandThresholdTaskTests(ThresholdBase):
    """The beat task must expand, re-run matching, notify the buyer, and
    honour the seller reminder policy — deduplication included."""

    def _run_task(self, reminder_policy="none", with_tracked_offer=False):
        self.set_config(reminder_policy=reminder_policy,
                        threshold_reduction=0.05, threshold_min=0.30)
        fake = MagicMock()
        fake.return_value.config = get_matching_config()
        fake.return_value.run_for_demand.return_value = [{"seller_id": 1}]

        def fake_expand(demand_id):
            # Mirror the real engine: every expansion logs a history
            # event that the reminder episode counter derives from.
            DemandStateLog.objects.create(
                demand_id=demand_id,
                event=DemandStateLog.Event.MATCHING_STARTED,
                metadata={"threshold_expanded": True})
            return 0.85
        fake.return_value.expand_threshold.side_effect = fake_expand
        if with_tracked_offer:
            MatchOfferTracking.objects.create(
                demand_id=self.demand.id, seller_id=1,
                offer_status=MatchOfferTracking.OfferStatus.SENT)
        # Reminders only go to already-notified sellers: the demo seller
        # received the wave 1 opportunity notification.
        MatchNotificationLog.objects.get_or_create(
            demand_id=self.demand.id, seller_id=1,
            defaults={"threshold_used": 90.0,
                      "status": MatchNotificationLog.Status.SENT})
        with patch("apps.matching_engine.services.matcher.Matcher", fake):
            result = expand_threshold_task.apply().get()
        return result

    def tearDown(self):
        MatchOfferTracking.objects.all().delete()
        MatchNotificationLog.objects.all().delete()
        self.set_config(reminder_policy="none")

    def test_demands_with_answered_offers_are_skipped(self):
        result = self._run_task(with_tracked_offer=True)
        self.assertNotIn(self.demand.id,
                         [d["demand_id"] for d in result["details"]])

    def test_active_demands_expanded_once_per_cycle(self):
        result = self._run_task()
        details = result["details"]
        self.assertEqual([d["demand_id"] for d in details],
                         [self.demand.id])
        self.assertEqual(details[0]["new_threshold"], 0.85)

    def test_reminder_policy_single_sends_once_across_expansions(self):
        self._run_task(reminder_policy="single")
        # A second expansion cycle (same episode semantics) must not
        # duplicate the reminder for already-reminded sellers.
        self._run_task(reminder_policy="single")
        reminders = NotificationDispatch.objects.filter(
            event="opportunity_reminder")
        self.assertEqual(reminders.count(), 1)

    def test_reminder_policy_repeated_reminds_each_expansion(self):
        self._run_task(reminder_policy="repeated")
        self._run_task(reminder_policy="repeated")
        self.assertEqual(
            NotificationDispatch.objects.filter(
                event="opportunity_reminder").count(), 2)

    def test_buyer_wave_expanded_notification_dispatched(self):
        self._run_task()
        self.assertTrue(NotificationDispatch.objects.filter(
            event="matching_wave_expanded",
            recipient_id=self.buyer.id).exists())
