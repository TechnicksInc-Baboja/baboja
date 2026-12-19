"""Section 16 — abuse prevention on discovery ingestion."""
from django.test import RequestFactory, override_settings
from rest_framework import status
from rest_framework.test import APITestCase

from accounts.models import User
from discovery import scoring
from discovery.models import DiscoveryEvent
from discovery.tests.test_explore import create_demand
from marketplace.models import Category


class DiscoveryIngestSecurityTests(APITestCase):
    @classmethod
    def setUpTestData(cls):
        cls.buyer = User.objects.create_user(
            email="buyer@example.com", password="pass12345", username="buyer",
            is_buyer=True,
        )
        cls.seller = User.objects.create_user(
            email="seller@example.com", password="pass12345", username="seller",
            is_seller=True,
        )
        cls.category = Category.objects.create(name="General", slug="general")

    def test_anonymous_save_share_and_enquiry_are_rejected(self):
        demand = create_demand(self.buyer, self.category)
        for kind in ("save", "share", "enquiry"):
            res = self.client.post(
                "/api/discovery/interactions/",
                {"demand": demand.id, "kind": kind},
                format="json",
            )
            self.assertEqual(
                res.status_code, status.HTTP_401_UNAUTHORIZED, (kind, res.data),
            )

    def test_anonymous_detail_view_is_still_allowed(self):
        demand = create_demand(self.buyer, self.category)
        res = self.client.post(
            "/api/discovery/interactions/",
            {"demand": demand.id, "kind": "detail_view"},
            format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        self.assertTrue(res.data["recorded"])

    def test_signed_in_save_is_deduped_daily(self):
        demand = create_demand(self.buyer, self.category)
        self.client.force_authenticate(self.seller)
        first = self.client.post(
            "/api/discovery/interactions/",
            {"demand": demand.id, "kind": "save"},
            format="json",
        )
        second = self.client.post(
            "/api/discovery/interactions/",
            {"demand": demand.id, "kind": "save"},
            format="json",
        )
        self.assertTrue(first.data["recorded"])
        self.assertFalse(second.data["recorded"])

    def test_anonymous_story_and_reel_events_are_ignored(self):
        for event, obj in (
            ("story_impression", "story"),
            ("story_completion", "story"),
            ("reel_impression", "reel"),
            ("reel_replay", "reel"),
        ):
            res = self.client.post(
                "/api/discovery/events/",
                {"event": event, "object": obj, "id": 1},
                format="json",
            )
            self.assertEqual(res.status_code, status.HTTP_200_OK)
            self.assertEqual(res.data["recorded"], 0)
        self.assertFalse(DiscoveryEvent.objects.exists())

    def test_anonymous_demand_impression_is_still_recorded_once(self):
        demand = create_demand(self.buyer, self.category)
        payload = {
            "event": "demand_impression",
            "object": "demand",
            "id": demand.id,
            "surface": "feed",
        }
        first = self.client.post("/api/discovery/events/", payload, format="json")
        second = self.client.post("/api/discovery/events/", payload, format="json")
        self.assertEqual(first.data["recorded"], 1)
        self.assertEqual(second.data["recorded"], 0)

    def test_forwarded_for_is_only_trusted_when_enabled(self):
        factory = RequestFactory()
        first = factory.post("/", REMOTE_ADDR="10.0.0.1",
                             HTTP_X_FORWARDED_FOR="203.0.113.9")
        second = factory.post("/", REMOTE_ADDR="10.0.0.1",
                              HTTP_X_FORWARDED_FOR="203.0.113.10")
        self.assertEqual(scoring.actor_key(first), scoring.actor_key(second))

        with override_settings(TRUST_X_FORWARDED_FOR=True):
            self.assertNotEqual(
                scoring.actor_key(first), scoring.actor_key(second),
            )
