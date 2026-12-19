"""Matcher pipeline tests: scoring run-through, wave scheduling and dispatch."""
from decimal import Decimal
from datetime import timedelta
from unittest.mock import patch
from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone

from accounts.models import SellerProfile
from marketplace.models import BuyerRequest, Category, Offer

from ..models import (DemandMatchState, MatchNotificationLog,
                      NotificationWave, NotificationWaveLog, ScoreRecord,
                      SellerMatchingStatus)
from ..selectors import get_matching_config
from ..services.ai_client import AIClient
from ..services.matcher import Matcher

User = get_user_model()


def _force_celery_eager():
    """Run matching tasks inline in tests (no Redis broker needed)."""
    try:
        from celery import current_app
        current_app.conf.task_always_eager = True
        current_app.conf.task_eager_propagates = True
        return True
    except ImportError:
        return False


def _restore_celery():
    """Restore the celery config that was in place before the module ran.

    Modules share one celery app process-wide, so a combined test run keeps
    the value the *Django settings* introduced (CELERY_EAGER env); hardcoding
    False here would leak eager=False into every later module and make their
    task.delay() calls try to reach the real broker.
    """
    try:
        from celery import current_app
        from django.conf import settings as dj_settings
        current_app.conf.task_always_eager = getattr(
            dj_settings, "CELERY_TASK_ALWAYS_EAGER", True)
        current_app.conf.task_eager_propagates = getattr(
            dj_settings, "CELERY_TASK_EAGER_PROPAGATES", True)
    except ImportError:
        pass


_ENABLED_EAGER = None


def setUpModule():
    global _ENABLED_EAGER
    try:
        import celery  # noqa: F401
        _force_celery_eager()
        _ENABLED_EAGER = True
    except ImportError:
        _ENABLED_EAGER = False


def tearDownModule():
    if _ENABLED_EAGER:
        _restore_celery()


class MatcherTestsBase(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.buyer = User.objects.create_user(
            email="buyer@test.com", password="x", username="buyer", is_buyer=True)
        cls.seller = User.objects.create_user(
            email="seller@test.com", password="x", username="seller",
            is_seller=True, is_verified=True)
        SellerProfile.objects.create(user=cls.seller)
        cls.other_buyer = User.objects.create_user(
            email="other@test.com", password="x", username="other", is_buyer=True)
        cls.category = Category.objects.create(name="Cat B", slug="cat-b")
        cls.demand = BuyerRequest.objects.create(
            buyer=cls.buyer, category=cls.category, title="Fix my sink",
            budget=Decimal("500.00"), location="Lagos",
        )
        # Signals already created a DRAFT state. The offer creates the
        # demand history; arming MATCHING afterwards avoids the eager
        # pause_matching_task fired by the offer-received signal.
        # Matching tests arm the state machine directly; the demand must
        # also satisfy the Phase 4 demand gate (approved moderation).
        # Update via queryset so the moderation-approval signal — which
        # would dispatch the real pipeline — does not fire here.
        BuyerRequest.objects.filter(id=cls.demand.id).update(
            moderation_status="approved")
        Offer.objects.create(
            buyer_request=cls.demand, seller=cls.seller,
            offered_price=Decimal("450.00"), message="can do", delivery_days=2,
        )
        DemandMatchState.objects.filter(demand_id=cls.demand.id).update(
            status=DemandMatchState.Status.MATCHING, is_active=True)

    def run_engine(self, demand_id):
        with patch.object(Matcher, "__init__", lambda self: None):
            engine = Matcher()
            engine.config = get_matching_config()
            engine.ai = type("A", (), {
                "embed_demand": staticmethod(lambda d: [1.0]),
                "embed_sellers": staticmethod(lambda sellers: [[1.0] for _ in sellers]),
                "compute_similarity": staticmethod(lambda d, s: 0.5),
            })()
            return engine.run_for_demand(demand_id), engine


class MatcherScoringTests(MatcherTestsBase):
    def test_scores_saved_with_v2_rule_components(self):
        results, _ = self.run_engine(self.demand.id)
        self.assertEqual(len(results), 1)
        record = ScoreRecord.objects.get(demand_id=self.demand.id,
                                         seller_id=self.seller.id)
        for key in ("ai_similarity", "trust_score", "rating",
                    "delivery_performance", "response_rate",
                    "subscription_score",
                    "factor_category_fit", "factor_location_fit",
                    "factor_budget_fit", "factor_completion",
                    "factor_workload"):
            self.assertIn(key, record.rule_scores, f"missing {key}")

    def test_default_config_matches_legacy_score(self):
        """With shipped defaults the pipeline result equals the legacy blend."""
        results, _ = self.run_engine(self.demand.id)
        ai = 0.5
        each = (1 - 0.4) / 5
        # deterministic placeholder inputs: trust=50 fallback, rating=0,
        # delivery 0/None→0, response 0, subscription 0
        expected = round(0.4 * (ai * 100) + each * 50, 2)
        self.assertEqual(results[0]["score"], expected)

    def test_demand_is_embedded_once_for_all_sellers(self):
        demand_data = {
            "id": self.demand.id,
            "buyer_id": self.buyer.id,
            "category_id": self.category.id,
            "title": self.demand.title,
        }
        sellers = [
            {"id": self.seller.id, "name": "First"},
            {"id": self.seller.id + 1, "name": "Second"},
        ]
        with patch.object(Matcher, "__init__", lambda self: None):
            engine = Matcher()
        engine.config = get_matching_config()
        engine.ai = AIClient(config=engine.config)

        with (
            patch("apps.matching_engine.services.matcher.get_demand_data", return_value=demand_data),
            patch("apps.matching_engine.services.matcher.get_eligible_seller_ids", return_value=[s["id"] for s in sellers]),
            patch("apps.matching_engine.services.matcher.get_seller_data", return_value=sellers),
            patch("apps.matching_engine.services.eligibility.is_demand_matchable", return_value=(True, "")),
            patch.object(engine.ai, "embed_demand", return_value=[1.0, 0.0]) as demand_embed,
            patch.object(
                engine.ai,
                "embed_sellers",
                return_value=[[1.0, 0.0], [0.0, 1.0]],
            ) as seller_embed,
            patch.object(engine, "_compute_final_score", side_effect=[80.0, 70.0]),
            patch.object(engine, "_save_scores"),
            patch.object(engine, "_schedule_threshold_waves"),
            patch.object(engine, "_log_event"),
            patch("apps.matching_engine.services.notification_events.notify_demand_event"),
        ):
            results = engine.run_for_demand(self.demand.id)

        self.assertEqual(demand_embed.call_count, 1)
        seller_embed.assert_called_once_with(sellers)
        self.assertEqual([row["ai_similarity"] for row in results], [1.0, 0.0])
        self.assertEqual([row["score"] for row in results], [80.0, 70.0])

    def test_no_state_change_when_not_matching(self):
        DemandMatchState.objects.filter(demand_id=self.demand.id).update(
            status=DemandMatchState.Status.NEGOTIATING)
        results, _ = self.run_engine(self.demand.id)
        self.assertEqual(results, [])
        DemandMatchState.objects.filter(demand_id=self.demand.id).update(
            status=DemandMatchState.Status.MATCHING)


class WaveTests(MatcherTestsBase):
    @classmethod
    def setUpTestData(cls):
        super().setUpTestData()
        cls.high_score = ScoreRecord.objects.create(
            demand_id=cls.demand.id, seller_id=cls.seller.id,
            buyer_id=cls.buyer.id, total_score=Decimal("95.00"),
        )

    def engine(self):
        with patch.object(Matcher, "__init__", lambda self: None):
            e = Matcher()
        e.config = get_matching_config()
        return e

    def test_schedule_waves_creates_threshold_bands(self):
        waves = self.engine()._schedule_threshold_waves(self.demand.id, 0.9)
        self.assertEqual(len(waves), 1)
        wave = waves[0]
        self.assertEqual(wave.wave_number, 1)
        self.assertEqual(float(wave.min_score), 90.0)
        self.assertIn(self.high_score.id,
                      [s.id for s in ScoreRecord.objects.filter(
                          demand_id=self.demand.id,
                          total_score__gte=wave.min_score)])

    def test_scheduling_is_idempotent_on_repeat_runs(self):
        """Re-running matching must never duplicate or crash on waves."""
        first = self.engine()._schedule_threshold_waves(self.demand.id, 0.9)
        second = self.engine()._schedule_threshold_waves(self.demand.id, 0.9)
        self.assertEqual(len(first), 1)
        self.assertEqual(second, [])
        self.assertEqual(
            NotificationWave.objects.filter(demand_id=self.demand.id).count(), 1)

    def test_send_wave_notifies_scored_seller(self):
        self.engine()._schedule_threshold_waves(self.demand.id, 0.9)
        wave = NotificationWave.objects.get(demand_id=self.demand.id,
                                            wave_number=1)
        wave.scheduled_at = timezone.now() - timedelta(minutes=1)
        wave.status = NotificationWave.Status.PENDING
        wave.save(update_fields=("scheduled_at", "status"))
        self.engine().send_wave(wave.id)
        log = MatchNotificationLog.objects.get(demand_id=self.demand.id,
                                               seller_id=self.seller.id)
        self.assertEqual(log.status, MatchNotificationLog.Status.SENT)
        self.high_score.refresh_from_db()
        self.assertTrue(self.high_score.is_notified)

    def test_opted_out_seller_skipped_at_wave_dispatch(self):
        self.engine()._schedule_threshold_waves(self.demand.id, 0.9)
        wave = NotificationWave.objects.get(demand_id=self.demand.id,
                                            wave_number=1)
        # Seller opts out after scoring: dispatch must skip them.
        SellerProfile.objects.filter(user=self.seller).update(
            is_accepting_orders=False)
        self.engine().send_wave(wave.id)
        # No real notification is delivered...
        self._assert_seller_not_notified()
        # ...but the skip is recorded with the dedup marker so later
        # waves for the same demand never target this seller again.
        self.assertTrue(MatchNotificationLog.objects.filter(
            demand_id=self.demand.id,
            seller_id=self.seller.id).exists())

    def test_capacity_saturated_seller_skipped_at_wave_dispatch(self):
        self.engine()._schedule_threshold_waves(self.demand.id, 0.9)
        wave = NotificationWave.objects.get(demand_id=self.demand.id,
                                            wave_number=1)
        profile = SellerProfile.objects.get(user=self.seller)
        profile.max_concurrent_orders = 0
        profile.save()
        self.engine().send_wave(wave.id)
        self._assert_seller_not_notified()

    def test_blocked_seller_status_skips_notification(self):
        self.engine()._schedule_threshold_waves(self.demand.id, 0.9)
        wave = NotificationWave.objects.get(demand_id=self.demand.id,
                                            wave_number=1)
        SellerMatchingStatus.objects.create(seller_id=self.seller.id,
                                            banned=True)
        self.engine().send_wave(wave.id)
        self._assert_seller_not_notified()

    def _assert_seller_not_notified(self):
        """No in-app message and no wave-log for the seller."""
        from marketplace.models import Notification
        self.assertFalse(Notification.objects.filter(
            recipient_id=self.seller.id).exists())
        self.assertFalse(NotificationWaveLog.objects.filter(
            seller_id=self.seller.id).exists())
        self.high_score.refresh_from_db()
        self.assertFalse(self.high_score.is_notified)
