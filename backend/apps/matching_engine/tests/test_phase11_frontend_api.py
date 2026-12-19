"""Phase 11 — React frontend integration API tests.

Covers the additive response fields that the buyer and seller dashboards
consume. The original contract keys must remain untouched (additive only):

- ``GET /api/matching/status/<demand_id>/`` gains ``history``.
- ``GET /api/matching/me/notification-logs/`` gains demand summary,
  offer status and expiration countdown fields.
- ``GET /api/matching/me/offer-tracking/`` gains ``demand_title``.
"""
from datetime import timedelta
from decimal import Decimal

from django.contrib.auth import get_user_model
from django.urls import reverse
from django.utils import timezone
from rest_framework.test import APIClient, APITestCase

from marketplace.models import BuyerRequest, Category, Offer

from ..models import (DemandMatchState, DemandStateLog, MatchNotificationLog,
                      MatchOfferTracking, ScoreRecord)
from ..selectors import get_matching_config

User = get_user_model()


class Phase11ApiBase(APITestCase):
    @classmethod
    def setUpTestData(cls):
        cls.buyer = User.objects.create_user(
            email="buyer@test.com", password="x", username="buyer",
            is_buyer=True)
        cls.seller = User.objects.create_user(
            email="seller@test.com", password="x", username="seller",
            is_seller=True, is_verified=True)
        cls.other_seller = User.objects.create_user(
            email="other@test.com", password="x", username="other",
            is_seller=True, is_verified=True)
        cls.category = Category.objects.create(name="Cat", slug="cat-ph11")
        cls.demand = BuyerRequest.objects.create(
            buyer=cls.buyer, category=cls.category, title="Fix my sink",
            budget=Decimal("500.00"), location="Lagos")

        cls.status_url = reverse(
            "matching_engine:matching-status", args=[cls.demand.id])
        cls.logs_url = reverse("matching_engine:my-notification-logs")
        cls.tracking_url = reverse("matching_engine:my-offer-tracking")

    def setUp(self):
        self.client = APIClient()


class MatchingStatusHistoryTests(Phase11ApiBase):
    def test_owner_gets_history_with_original_keys(self):
        self.client.force_authenticate(self.buyer)
        state, _ = DemandMatchState.objects.get_or_create(
            demand_id=self.demand.id,
            defaults={"status": DemandMatchState.Status.DRAFT},
        )
        state.transition_to(
            DemandMatchState.Status.APPROVED,
            reason="phase11_test",
        )
        ScoreRecord.objects.create(
            demand_id=self.demand.id, seller_id=self.seller.id,
            buyer_id=self.buyer.id, category_id=self.category.id,
            total_score=Decimal("80.00"))

        res = self.client.get(self.status_url)
        self.assertEqual(res.status_code, 200)
        data = res.json()

        # Original contract keys are unchanged.
        for key in ("demand_id", "status", "is_active",
                    "current_threshold", "last_run_at", "cycle_count",
                    "sellers_scored"):
            self.assertIn(key, data)
        self.assertEqual(data["demand_id"], self.demand.id)
        self.assertEqual(data["sellers_scored"], 1)

        # New: history of recent state events.
        self.assertIn("history", data)
        self.assertIsInstance(data["history"], list)
        self.assertTrue(data["history"])
        event = data["history"][0]
        self.assertEqual(
            event["event"], DemandStateLog.Event.CREATED)
        self.assertEqual(event["detail"], "phase11_test")
        self.assertIn("created_at", event)

    def test_history_capped_at_ten_events(self):
        for _ in range(14):
            DemandStateLog.objects.create(
                demand_id=self.demand.id,
                event=DemandStateLog.Event.CREATED,
                metadata={},
            )
        self.client.force_authenticate(self.buyer)
        res = self.client.get(self.status_url)
        self.assertEqual(res.status_code, 200)
        self.assertEqual(len(res.json()["history"]), 10)

    def test_non_owner_cannot_read_history(self):
        self.client.force_authenticate(self.other_seller)
        res = self.client.get(self.status_url)
        self.assertEqual(res.status_code, 403)


class MyNotificationLogEnrichmentTests(Phase11ApiBase):
    @classmethod
    def setUpTestData(cls):
        super().setUpTestData()
        cls.log = MatchNotificationLog.objects.create(
            demand_id=cls.demand.id,
            seller_id=cls.seller.id,
            threshold_used=0.75,
            status=MatchNotificationLog.Status.SENT,
        )
        MatchOfferTracking.objects.create(
            demand_id=cls.demand.id,
            seller_id=cls.seller.id,
            offer_status=MatchOfferTracking.OfferStatus.SENT,
        )

    def test_sent_log_has_expiration_and_demand_fields(self):
        self.client.force_authenticate(self.seller)
        res = self.client.get(self.logs_url)
        self.assertEqual(res.status_code, 200)
        rows = res.json()
        self.assertEqual(len(rows), 1)
        row = rows[0]

        # Original serializer keys preserved.
        for key in ("demand_id", "seller_id", "threshold_used",
                    "sent_at", "status"):
            self.assertIn(key, row)
        self.assertEqual(row["demand_id"], self.demand.id)

        # New additive fields.
        self.assertEqual(row["demand_title"], "Fix my sink")
        self.assertEqual(row["demand_budget"], "500.00")
        self.assertIn("buyer_name", row)
        self.assertEqual(row["offer_status"], "sent")
        self.assertIsNotNone(row["expires_at"])
        self.assertIsNotNone(row["expires_in_hours"])
        window = int(get_matching_config()["wave_interval_hours"] or 24)
        self.assertEqual(row["response_window_hours"], window)

        # Countdown = elapsed fraction of the response window.
        elapsed = (timezone.now() - self.log.sent_at).total_seconds() / 3600
        self.assertLessEqual(row["expires_in_hours"], window)
        self.assertGreater(
            row["expires_in_hours"], window - elapsed - 1)

    def test_responded_log_has_no_expiration(self):
        self.log.status = MatchNotificationLog.Status.RESPONDED
        self.log.save(update_fields=["status"])
        self.client.force_authenticate(self.seller)
        res = self.client.get(self.logs_url)
        row = res.json()[0]
        self.assertIsNone(row["expires_at"])
        self.assertIsNone(row["expires_in_hours"])
        # Restore for other tests.
        self.log.status = MatchNotificationLog.Status.SENT
        self.log.save(update_fields=["status"])

    def test_seller_only_sees_own_logs(self):
        self.client.force_authenticate(self.other_seller)
        res = self.client.get(self.logs_url)
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json(), [])


class MyOfferTrackingEnrichmentTests(Phase11ApiBase):
    def test_tracking_rows_include_demand_title(self):
        MatchOfferTracking.objects.get_or_create(
            demand_id=self.demand.id,
            seller_id=self.seller.id,
            defaults={"offer_status": MatchOfferTracking.OfferStatus.SENT},
        )
        self.client.force_authenticate(self.seller)
        res = self.client.get(self.tracking_url)
        self.assertEqual(res.status_code, 200)
        rows = res.json()
        self.assertTrue(rows)
        row = next(r for r in rows if r["demand_id"] == self.demand.id)
        # Original keys preserved + new title.
        for key in ("demand_id", "seller_id", "offer_status"):
            self.assertIn(key, row)
        self.assertEqual(row["demand_title"], "Fix my sink")
