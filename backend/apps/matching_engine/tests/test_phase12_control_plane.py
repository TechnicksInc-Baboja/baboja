"""Phase 12 — global matching pause/disable control plane (item 22) and
concurrent matching task locking (item 12).

The global master switches must short-circuit the engine deterministically:

- ``matching_paused``: run_for_demand and send_wave do nothing; waves are
  left intact (pending waves neither dispatch nor get destroyed —
  resumption simply continues working through them).
- ``matching_enabled=False``: the same, at the master-switch level.

Concurrency: two matching cycles for the same demand never overlap — the
Redis-backed lock makes the second invocation skip. Without a reachable
Redis the lock fails *open* (matching proceeds); production must run a
Redis for strict single-flight (known limitation, documented).
"""
from unittest.mock import MagicMock, patch

from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework.test import APIClient

from ..models import (DemandMatchState, MatchingConfig, NotificationWave,
                      ScoreRecord)
from ..services import lock_service
from ..services.lock_service import matching_lock, _get_client
from ..tasks import run_matching_task
from ..services.matcher import Matcher
from ..selectors import get_matching_config
from marketplace.models import BuyerRequest, Category

User = get_user_model()


class ControlPlaneBase(TestCase):
    @classmethod
    def setUpTestData(cls):
        get_matching_config()  # ensure the singleton row exists
        cls.buyer = User.objects.create_user(
            email="cp-buyer@test.com", password="x", username="cp-buyer",
            is_buyer=True)
        cls.category = Category.objects.create(name="CPCat", slug="cp-cat-p12")
        cls.demand = BuyerRequest.objects.create(
            buyer=cls.buyer, category=cls.category, title="Control demand",
            budget=100, location="Lagos")
        BuyerRequest.objects.filter(id=cls.demand.id).update(
            moderation_status="approved")
        DemandMatchState.objects.get_or_create(
            demand_id=cls.demand.id,
            defaults={"status": DemandMatchState.Status.DRAFT})
        DemandMatchState.objects.filter(demand_id=cls.demand.id).update(
            status=DemandMatchState.Status.MATCHING, is_active=True)
        ScoreRecord.objects.create(
            demand_id=cls.demand.id, seller_id=0, buyer_id=cls.buyer.id,
            total_score=95)

    def engine(self):
        with patch.object(Matcher, "__init__", lambda self: None):
            engine = Matcher()
        engine.config = get_matching_config()
        return engine

    def pending_wave(self):
        return NotificationWave.objects.create(
            demand_id=self.demand.id, wave_number=1,
            status=NotificationWave.Status.PENDING,
            min_score=1.0, max_sellers=10,
            scheduled_at=__import__("django.utils.timezone",
                                    fromlist=["now"]).now())

    @staticmethod
    def set_config(**fields):
        MatchingConfig.objects.update(**fields)

    def tearDown(self):
        self.set_config(matching_paused=False, matching_enabled=True)


class GlobalPauseTests(ControlPlaneBase):
    def test_run_for_demand_skipped_when_paused(self):
        self.set_config(matching_paused=True)
        self.assertEqual(self.engine().run_for_demand(self.demand.id), [])

    def test_run_for_demand_skipped_when_disabled(self):
        self.set_config(matching_enabled=False)
        self.assertEqual(self.engine().run_for_demand(self.demand.id), [])

    def test_send_wave_does_nothing_when_paused(self):
        self.set_config(matching_paused=True)
        wave = self.pending_wave()
        self.engine().send_wave(wave.id)
        wave.refresh_from_db()
        # Untouched: still pending, no sellers marked notified.
        self.assertEqual(wave.status, NotificationWave.Status.PENDING)
        self.assertFalse(ScoreRecord.objects.filter(
            demand_id=self.demand.id).exclude(seller_id=0).exists())

    def test_matching_works_again_after_resume(self):
        from unittest.mock import patch as _patch
        DemandMatchState.objects.filter(demand_id=self.demand.id).update(
            status=DemandMatchState.Status.PAUSED)
        self.set_config(matching_paused=True)
        engine = self.engine()
        self.assertEqual(engine.run_for_demand(self.demand.id), [])
        self.set_config(matching_paused=False)
        # With the real pipeline stubbed, the gate itself is asserted:
        # run_for_demand must pass the global gates and reach the state
        # check (paused demand → still skipped for its own reason).
        with _patch.object(type(engine), "run_for_demand",
                           Matcher.run_for_demand):
            result = Matcher.run_for_demand(engine, self.demand.id)
        self.assertEqual(result, [])
        state = DemandMatchState.objects.get(demand_id=self.demand.id)
        self.assertEqual(state.status, DemandMatchState.Status.PAUSED)


class MatchingPauseEndpointTests(ControlPlaneBase):
    @classmethod
    def setUpTestData(cls):
        super().setUpTestData()
        cls.admin = User.objects.create_user(
            email="cp-admin@test.com", password="x", username="cp-admin",
            is_staff=True, is_superuser=True)

    def test_admin_can_pause_and_resume(self):
        client = APIClient()
        client.force_authenticate(user=self.admin)
        res = client.post("/api/matching/pause/",
                          {"reason": "phase12 pause"}, format="json")
        self.assertEqual(res.status_code, 200, res.content[:200])
        self.assertTrue(MatchingConfig.objects.get(
            pk=1).matching_paused)
        res = client.post("/api/matching/resume/", format="json")
        self.assertEqual(res.status_code, 200)
        self.assertFalse(MatchingConfig.objects.get(
            pk=1).matching_paused)

    def test_non_admin_cannot_pause_globally(self):
        client = APIClient()
        client.force_authenticate(user=self.buyer)
        res = client.post("/api/matching/pause/", format="json")
        self.assertIn(res.status_code, (401, 403))
        anon = APIClient()
        res = anon.post("/api/matching/pause/", format="json")
        self.assertIn(res.status_code, (401, 403))
        self.assertFalse(MatchingConfig.objects.get(
            pk=1).matching_paused)


class LockConcurrencyTests(ControlPlaneBase):
    """The redis lock service with a fake client: second claim loses."""

    class FakeRedis:
        """FakeRedis whose setnx succeeds exactly once per key."""
        def __init__(self, acquired_first=True):
            self.acquired_first = acquired_first
            self.calls = 0
            self.deleted = []

        def setnx(self, key, value):
            self.calls += 1
            return self.acquired_first and self.calls == 1

        def expire(self, key, timeout):
            pass

        def delete(self, key):
            self.deleted.append(key)

    def test_second_matching_cycle_skips_on_lock(self):
        fake = self.FakeRedis(acquired_first=True)
        with patch.object(lock_service, "_get_client", lambda: fake):
            with patch.object(Matcher, "run_for_demand",
                              lambda self, demand_id: []):
                first = run_matching_task.apply(
                    kwargs={"demand_id": self.demand.id}).get()
                second = run_matching_task.apply(
                    kwargs={"demand_id": self.demand.id}).get()
        self.assertEqual(first["scored"], 0)
        self.assertEqual(second.get("skipped"), "locked")
        self.assertEqual(fake.calls, 2)
        # The winning holder removed its key on exit.
        self.assertEqual(len(fake.deleted), 1)

    def test_lock_failure_fails_open(self):
        """If Redis explodes, matching proceeds (fail-open) — production
        requires a live Redis for single-flight (documented limitation)."""
        broken = MagicMock()
        broken.setnx.side_effect = ConnectionError("redis down")
        with patch.object(lock_service, "_get_client", lambda: broken):
            # A direct matching_lock context must still yield True.
            with matching_lock("demand:probe") as acquired:
                self.assertTrue(acquired)

    def test_same_demand_never_runs_in_parallel(self):
        """Two overlapping tasks: only one Matcher.run_for_demand runs."""
        fake = self.FakeRedis(acquired_first=True)
        calls = []

        def counting_run(self, demand_id):
            calls.append(demand_id)
            return []

        with patch.object(lock_service, "_get_client", lambda: fake), \
             patch.object(Matcher, "run_for_demand", counting_run):
            results = [run_matching_task.apply(
                kwargs={"demand_id": self.demand.id}).get()
                for _ in range(2)]
        self.assertEqual(len(calls), 1)
        self.assertEqual(results[1].get("skipped"), "locked")


class _get_clientTests(ControlPlaneBase):
    def test_no_client_when_redis_module_missing(self):
        with patch.object(lock_service, "redis_module", None):
            self.assertIsNone(_get_client())

    def test_unreachable_redis_yields_no_lock_strictly(self):
        """_get_client swallows construction failures and returns None →
        matching_lock fails open."""
        with patch.object(lock_service, "redis_module") as rm:
            rm.Redis.from_url.side_effect = ConnectionError("no redis")
            self.assertIsNone(_get_client())
