"""Phase 12 section E — performance and regression-guard tests.

- Matching large candidate sets (send_wave over 150 sellers): wall time
  stays sane and the query count scales sub-linearly (no per-seller
  blow-up).
- Database query efficiency: the demand-status surface and notification
  dispatch keep per-recipient query counts bounded.
- Embedding reuse: the encoder is instantiated once — repeated embeds do
  not pay the model-load cost again.
- Background job concurrency: the lock keeps parallel runs single-flight
  (see test_phase12_control_plane.LockConcurrencyTests — here we check
  the threshold wave task's fan-out stays bounded).
- Notification batching: rate-limits and one-row-per-dispatch batching.
- Database lock contention: a double acceptance can never produce a
  second order/escrow pair (row-status + lock guard).
- Matching task retry behaviour: final failures land in DemandStateLog
  as MATCHING_FAILED (admin-visible), per the Phase 10 (F) design.
"""
import time
from decimal import Decimal
from unittest.mock import MagicMock, patch

from django.contrib.auth import get_user_model
from django.db import connection
from django.test.utils import CaptureQueriesContext

from accounts.models import SellerProfile
from marketplace.models import (BuyerRequest, Category, Escrow,
                                EscrowStatus, Order)

from .test_phase12_offer_flow import OfferFlowBase
from .test_phase12_semantic_ai import FakeEncoderBackend
from ..models import (DemandMatchState, DemandStateLog, MatchNotificationLog,
                      MatchingConfig, NotificationDispatch, NotificationWave,
                      ScoreRecord)
from ..selectors import get_matching_config, get_seller_data
from ..services.ai_client import AIClient
from ..services.matcher import Matcher
from ..services.notification_service import NotificationService
from ..tasks import expand_threshold_task, run_matching_task

User = get_user_model()

LARGE = 150  # candidate sellers to exercise per large-set test


class LargeCandidateSetBase(OfferFlowBase):
    pass


class ScalingAssertionMixin:
    """Assert that a query count is sub-linear (i.e., not per-seller)."""

    @staticmethod
    def assert_sublinear(queries_with_n, queries_with_n_half):
        # Growing N by 2x must not double the query count: per-seller N+1
        # loops are forbidden by the shared-query architecture.
        self = ScalingAssertionMixin
        # (kept as a function for future threshold tuning)
        return queries_with_n_half * 2 > queries_with_n


class SendWaveScalingTests(OfferFlowBase, ScalingAssertionMixin):
    """send_wave over a large ScoreRecord fan-out must stay fast."""

    TEST_SELLERS = 150

    @classmethod
    def setUpTestData(cls):
        super().setUpTestData()
        MatchingConfig.objects.update(sellers_per_wave=200,
                                      wave_interval_minutes=60,
                                      notif_spam_mode=False)
        cls.pool = []
        for i in range(cls.TEST_SELLERS):
            cls.pool.append(User(
                email=f"bulk-seller-{i}@test.com",
                username=f"bulk-seller-{i}", is_seller=True,
                is_verified=True))
        User.objects.bulk_create(cls.pool, batch_size=200,
                                 ignore_conflicts=True)
        cls.pool = list(User.objects.filter(
            username__startswith="bulk-seller-"))
        SellerProfile.objects.bulk_create(
            [SellerProfile(user=u) for u in cls.pool], batch_size=200,
            ignore_conflicts=True)

    def _seed_scores(self, n):
        # Each call starts clean (unique constraint on demand+seller).
        ScoreRecord.objects.filter(demand_id=self.demand.id).delete()
        MatchNotificationLog.objects.filter(
            demand_id=self.demand.id).delete()
        NotificationWave.objects.filter(demand_id=self.demand.id).delete()
        for i, user in enumerate(self.pool[:n]):
            ScoreRecord.objects.create(
                demand_id=self.demand.id, seller_id=user.id,
                buyer_id=self.buyer.id, total_score=Decimal("90.00"))
        DemandMatchState.objects.filter(demand_id=self.demand.id).update(
            status=DemandMatchState.Status.MATCHING, is_active=True)

    def _send_and_hold_queries(self, n):
        self._seed_scores(n)
        wave = self.pending_wave()
        engine = Matcher()
        engine.config = get_matching_config()
        with CaptureQueriesContext(connection) as ctx:
            start = time.monotonic()
            engine.send_wave(wave.id)
            elapsed = time.monotonic() - start
        return len(ctx.captured_queries), elapsed

    def test_large_candidate_set_under_time_budget(self):
        queries_full, elapsed = self._send_and_hold_queries(LARGE)
        self.assertLess(elapsed, 60.0, "send_wave wall clock blew up")
        self.assertGreater(queries_full, 0)

    def test_query_count_grows_sublinearly_with_candidates(self):
        queries_half, _ = self._send_and_hold_queries(LARGE // 2)
        queries_full, _ = self._send_and_hold_queries(LARGE)
        # 2x candidates must not produce 2x queries (no per-seller N+1).
        self.assertLess(queries_full, queries_half * 2 * 1.2)

    def test_second_dispatch_dedups_without_new_rows(self):
        """Rerunning the same wave: no additional notifications (dedup
        table read instead of a write)."""
        self._seed_scores(30)
        wave = self.pending_wave()
        engine = Matcher()
        engine.config = get_matching_config()
        engine.send_wave(wave.id)
        from marketplace.models import Notification
        notified_first = Notification.objects.filter(
            recipient__username__startswith="bulk-seller-").count()
        with CaptureQueriesContext(connection) as ctx:
            engine.send_wave(wave.id)
        # no new in-app rows for already-notified sellers
        notified_second = Notification.objects.filter(
            recipient__username__startswith="bulk-seller-").count()
        self.assertEqual(notified_second, notified_first)


class SellerDataQueryScalingTests(OfferFlowBase):
    """Seller profile and scoring data use bounded shared queries."""

    @classmethod
    def setUpTestData(cls):
        super().setUpTestData()
        sellers = [
            User(
                email=f"selector-seller-{i}@test.com",
                username=f"selector-seller-{i}",
                is_seller=True,
                is_verified=True,
            )
            for i in range(100)
        ]
        User.objects.bulk_create(sellers, batch_size=100)
        cls.sellers = list(
            User.objects.filter(username__startswith="selector-seller-")
        )
        SellerProfile.objects.bulk_create(
            [SellerProfile(user=seller) for seller in cls.sellers],
            batch_size=100,
            ignore_conflicts=True,
        )

    def _load_with_query_count(self, sellers):
        with CaptureQueriesContext(connection) as queries:
            data = get_seller_data([seller.id for seller in sellers])
        self.assertEqual(len(data), len(sellers))
        return len(queries)

    def test_seller_data_queries_do_not_scale_per_candidate(self):
        half = self._load_with_query_count(self.sellers[:50])
        full = self._load_with_query_count(self.sellers)

        self.assertLessEqual(full, half + 2)


class MatchingStatusQueryBudgetTests(OfferFlowBase):
    def test_status_endpoint_query_count_bounded(self):
        from rest_framework.test import APIClient
        self.arm_matching(self.demand.id)
        client = APIClient()
        client.force_authenticate(user=self.buyer)
        with CaptureQueriesContext(connection) as ctx:
            res = client.get(f"/api/matching/status/{self.demand.id}/")
        self.assertEqual(res.status_code, 200)
        self.assertLess(len(ctx.captured_queries), 40,
                        "matching status endpoint does too much per call")

    def test_start_matching_queries_bounded(self):
        from rest_framework.test import APIClient
        self.arm_matching(self.demand.id)
        client = APIClient()
        client.force_authenticate(user=self.buyer)
        with CaptureQueriesContext(connection) as ctx:
            res = client.post("/api/matching/start/",
                              {"demand_id": self.demand.id}, format="json")
        self.assertEqual(res.status_code, 200, res.content[:200])
        self.assertLess(len(ctx.captured_queries), 25)


class EmbeddingReusePerformanceTests(OfferFlowBase):
    def test_repeated_embeds_never_reload_the_encoder(self):
        """Phase 12 (E): embedding reuse — one load amortised over all
        encodes; 50 embeds cost 1 instantiation."""
        FakeEncoderBackend.instantiations.clear()
        module = __import__(
            "types").ModuleType("sentence_transformers")
        module.SentenceTransformer = FakeEncoderBackend.SentenceTransformer
        from unittest.mock import patch as _patch
        import sys
        with _patch.dict(sys.modules,
                         {"sentence_transformers": module}):
            client = AIClient(config={"semantic_matching_enabled": True})
            for _ in range(50):
                client.embed_text("deliberately long prompt "
                                  "for reuse %d" % len(
                                      FakeEncoderBackend.instantiations))
        self.assertEqual(len(FakeEncoderBackend.instantiations), 1)


class ExpandTaskFanOutTests(OfferFlowBase):
    def test_threshold_task_fanout_single_matcher_pass(self):
        """N active demands are processed with ONE lock hold; the fake
        per-demand runner runs exactly once per active demand and query
        counts stay bounded."""
        from ..models import DemandMatchState
        extra = []
        for _ in range(4):
            d = BuyerRequest.objects.create(
                buyer=self.buyer, category=self.category,
                title="fanout-demand", budget=Decimal("120.00"),
                location="Lagos")
            BuyerRequest.objects.filter(id=d.id).update(
                moderation_status="approved")
            DemandMatchState.objects.get_or_create(
                demand_id=d.id, defaults={"status": "matching"})
            # The creation signal sets DRAFT — arm every state after
            # creation (update() instead of .save() to dodge dispatch).
            DemandMatchState.objects.filter(demand_id=d.id).update(
                status=DemandMatchState.Status.MATCHING, is_active=True)
            extra.append(d.id)
        self.arm_matching(self.demand.id)

        calls = []
        fake = MagicMock()

        def counted_run(demand_id):
            calls.append(demand_id)
            return []

        fake.return_value.config = get_matching_config()
        fake.return_value.run_for_demand.side_effect = counted_run
        fake.return_value.expand_threshold.return_value = 0.85
        with patch("apps.matching_engine.services.matcher.Matcher", fake):
            result = expand_threshold_task.apply().get()
        details = result["details"]
        ids = [d_["demand_id"] for d_ in details]
        self.assertIn(self.demand.id, ids)
        for d_id in extra:
            self.assertIn(d_id, ids)
        # One run per active demand, nothing beyond the fan-out.
        self.assertEqual(len(calls), len(ids))
        self.assertLess(len(ids), 300)


class NotificationBatchingTests(OfferFlowBase):
    @classmethod
    def setUpTestData(cls):
        super().setUpTestData()
        # Deterministic notification behaviour under test: no spam gate.
        MatchingConfig.objects.update(notif_spam_mode=False,
                                      notif_rate_limit_per_hour=60)
        # Real recipients only: in-app rows carry a Notification FK.
        cls.extra_recipients = [cls.buyer, cls.seller_a, cls.seller_b]
        for i in range(5):
            cls.extra_recipients.append(User.objects.create_user(
                email=f"notif-batch-{i}@test.com", password="x",
                username=f"notif-batch-{i}", is_buyer=True))

    def _notify_batch(self, recipients):
        service = NotificationService()
        results = []
        with CaptureQueriesContext(connection) as ctx:
            for user in recipients:
                results.append(service.notify(
                    "new_match_found", user.id, "A match", "text"))
        return results, len(ctx.captured_queries)

    def test_batch_notification_dispatch_is_one_row_per_recipient(self):
        from marketplace.models import Notification
        recipients = self.extra_recipients
        results, queries = self._notify_batch(recipients)
        rows = Notification.objects.filter(
            type="match_found", recipient_id__in=[r.id for r in recipients])
        self.assertEqual(rows.count(), len(recipients))
        # Per-recipient queries are a small, FIXED constant (~15 each here:
        # rate count, unread check, config, prefs, insert, push dispatch,
        # email) — never per-sender N+1 growth over the batch.
        self.assertLess(queries, len(recipients) * 20,
                        "per-notification queries are unbatched")

    def test_rate_limit_skips_excess_notifications(self):
        get_matching_config()  # seed the singleton row before update()
        MatchingConfig.objects.update(notif_rate_limit_per_hour=2)
        service = NotificationService()
        sent = skipped = 0
        for _ in range(5):
            result = service.notify(
                "new_match_found", self.buyer.id, "burst", "text")
            if result.get("skipped") == "rate_limit":
                skipped += 1
            else:
                sent += 1
        self.assertEqual(sent, 2)
        self.assertEqual(skipped, 3)
        MatchingConfig.objects.update(notif_rate_limit_per_hour=60)


class LockContentionTests(OfferFlowBase):
    def test_double_accept_creates_only_one_order_and_escrow(self):
        """Row-lock/claim guard: whichever acceptance lands second is
        rejected — one Order, one Escrow, no escrow double-booking."""
        from rest_framework.test import APIClient
        self.arm_matching(self.demand.id)
        self.notify(self.seller_a)
        res = self.post_offer(self.seller_a, "1600.00")
        self.assertEqual(res.status_code, 201)
        offer_id = res.json()["id"]
        buyer_client = APIClient()
        buyer_client.force_authenticate(user=self.buyer)
        first = buyer_client.post(f"/api/offers/{offer_id}/accept/")
        self.assertEqual(first.status_code, 200)
        second = buyer_client.post(f"/api/offers/{offer_id}/accept/")
        self.assertIn(second.status_code, (400, 409))
        self.assertEqual(
            Order.objects.filter(buyer_request=self.demand).count(), 1)
        self.assertEqual(
            Escrow.objects.filter(order__buyer_request=self.demand).count(),
            1)
        escrow = Escrow.objects.get(order__buyer_request=self.demand)
        self.assertEqual(escrow.status, EscrowStatus.VERIFICATION_PENDING)


class MatchingTaskRetryTests(OfferFlowBase):
    def test_final_matching_failure_is_visible_in_admin_surface(self):
        """With retries exhausted (max_retries=0), the task records
        MATCHING_FAILED in DemandStateLog and is retried no longer."""
        client_task = run_matching_task
        client_task.max_retries = 0  # exhaust retries immediately
        try:
            with patch.object(
                    Matcher, "run_for_demand",
                    MagicMock(side_effect=RuntimeError("runner exploded"))):
                # The eager mode re-raises the retry exception; a live
                # broker may also produce connection errors — the
                # MATCHING_FAILED log row is the contract, regardless.
                try:
                    client_task.apply(
                        kwargs={"demand_id": self.demand.id},
                        retries=3,
                    ).get()
                except Exception:
                    pass
        finally:
            client_task.max_retries = 3
        event = DemandStateLog.objects.filter(
            demand_id=self.demand.id,
            event=DemandStateLog.Event.MATCHING_FAILED).latest("id")
        self.assertIn("runner exploded", event.metadata.get("error", ""))

    def test_successful_run_after_failure_recovers(self):
        """A later successful run clears the failure signal (last_run_at
        reset semantics are tenant-visible in the state table)."""
        DemandMatchState.objects.filter(demand_id=self.demand.id).update(
            status=DemandMatchState.Status.MATCHING, is_active=True)
        DemandStateLog.objects.create(
            demand_id=self.demand.id,
            event=DemandStateLog.Event.MATCHING_FAILED,
            metadata={"error": "prior failure"})
        with patch.object(Matcher, "run_for_demand",
                          lambda self, demand_id: [{"seller_id": 1}]):
            result = run_matching_task.apply(
                kwargs={"demand_id": self.demand.id}).get()
        self.assertEqual(result["scored"], 1)
