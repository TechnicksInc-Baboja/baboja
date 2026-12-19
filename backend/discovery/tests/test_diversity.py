"""Section 11: configurable discovery diversity and its monitoring."""

from datetime import timedelta
from decimal import Decimal
from types import SimpleNamespace

from django.core.cache import cache
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APITestCase

from accounts.models import User
from discovery import ranking, scoring
from discovery.models import DemandInteraction, DiscoveryConfig, DiscoveryEvent
from discovery.tests.test_explore import create_demand
from marketplace.models import Category, Offer


class DiversityConfigTests(APITestCase):
    def setUp(self):
        cache.clear()
        self.config = DiscoveryConfig.objects.create()

    def scored(self, rows):
        now = timezone.now()
        return [
            (
                score,
                SimpleNamespace(
                    category_id=category_id,
                    created_at=now - timedelta(minutes=minutes),
                ),
            )
            for score, category_id, minutes in rows
        ]

    def test_feed_penalty_spreads_a_busy_category(self):
        self.config.diversity_soft_cap = 1
        self.config.diversity_penalty = 100.0
        self.config.save()
        rows = self.scored([
            (100, 1, 1),
            (90, 1, 2),
            (80, 1, 3),
            (70, 2, 4),
        ])

        order = ranking._apply_diversity(rows)

        self.assertEqual([row.category_id for row in order], [1, 2, 1, 1])

    def test_feed_diversity_can_be_disabled(self):
        self.config.diversity_enabled = False
        self.config.save()
        rows = self.scored([
            (100, 1, 1),
            (90, 1, 2),
            (80, 1, 3),
            (70, 2, 4),
        ])

        order = ranking._apply_diversity(rows)

        self.assertEqual([row.category_id for row in order], [1, 1, 1, 2])

    def test_exploration_ratio_moves_slots_between_new_and_familiar(self):
        fresh = ["fresh-1", "fresh-2"]
        familiar = ["known-1", "known-2", "known-3"]

        self.assertEqual(
            scoring._merge_exploration(fresh, familiar, 0.0),
            familiar + fresh,
        )
        self.assertEqual(
            scoring._merge_exploration(fresh, familiar, 0.5),
            ["fresh-1", "known-1", "fresh-2", "known-2", "known-3"],
        )
        self.assertEqual(
            scoring._merge_exploration(fresh, familiar, 1.0),
            fresh + familiar,
        )


class DiverseSectionTests(APITestCase):
    @classmethod
    def setUpTestData(cls):
        cls.buyer = User.objects.create_user(
            email="buyer@example.com", password="pass12345", username="buyer",
            is_buyer=True,
        )
        cls.viewer = User.objects.create_user(
            email="viewer@example.com", password="pass12345", username="viewer",
            is_buyer=True,
        )
        cls.category_a = Category.objects.create(name="Electronics", slug="electronics")
        cls.category_b = Category.objects.create(name="Building", slug="building")

    def setUp(self):
        cache.clear()

    def explore(self, config):
        config.save()
        self.client.force_authenticate(self.viewer)
        res = self.client.get("/api/discovery/explore/diverse/", {"page_size": 50})
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        return [row["id"] for row in res.data["results"]]

    def seed(self, config):
        known = create_demand(self.buyer, self.category_a, "Known category")
        DemandInteraction.objects.create(
            demand=known,
            user=self.viewer,
            actor_key="u-viewer-save",
            kind=DemandInteraction.Kind.SAVE,
            day_bucket=timezone.localdate(),
        )
        fresh = create_demand(self.buyer, self.category_b, "New category")
        return known, fresh

    def test_ratio_zero_keeps_familiar_categories_first(self):
        config = DiscoveryConfig.objects.create(diversity_exploration_ratio=0.0)
        known, _ = self.seed(config)

        self.assertEqual(self.explore(config)[0], known.id)

    def test_default_ratio_leads_with_an_unexplored_category(self):
        config = DiscoveryConfig.objects.create()
        _, fresh = self.seed(config)

        self.assertEqual(self.explore(config)[0], fresh.id)

    def test_disabled_diversity_falls_back_to_recent_order(self):
        config = DiscoveryConfig.objects.create(diversity_enabled=False)
        _, fresh = self.seed(config)

        # Both remain discoverable; disabling exploration keeps the plain
        # newest-first ordering instead of reserving fresh-category slots.
        self.assertEqual(self.explore(config)[0], fresh.id)


class DiversityAnalyticsTests(APITestCase):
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
        cls.staff = User.objects.create_user(
            email="staff@example.com", password="pass12345", username="staff",
            is_staff=True,
        )
        cls.category = Category.objects.create(name="Electronics", slug="electronics")

    def setUp(self):
        cache.clear()

    def impression(self, demand, surface, actor="u1", key=None):
        return DiscoveryEvent.objects.create(
            user=self.buyer,
            actor_key=actor,
            event_type=DiscoveryEvent.Type.DEMAND_IMPRESSION,
            object_type=DiscoveryEvent.ObjectType.DEMAND,
            object_id=demand.id,
            metadata={"surface": surface},
            dedupe_key=key or f"{surface}-{demand.id}",
        )

    def test_report_compares_diverse_against_other_surfaces(self):
        diverse = create_demand(self.buyer, self.category, "Diverse demand")
        other = create_demand(self.buyer, self.category, "Other demand")
        self.impression(diverse, "diverse")
        self.impression(other, "feed")

        DemandInteraction.objects.create(
            demand=diverse, user=self.seller, actor_key="u-seller",
            kind=DemandInteraction.Kind.SAVE, day_bucket=timezone.localdate(),
        )
        DemandInteraction.objects.create(
            demand=diverse, user=self.seller, actor_key="u-seller",
            kind=DemandInteraction.Kind.DETAIL_VIEW,
            day_bucket=timezone.localdate(),
        )
        Offer.objects.bulk_create([
            Offer(
                buyer_request=diverse,
                seller=self.seller,
                offered_price=Decimal("90.00"),
                message="Offer",
                delivery_days=3,
            )
        ])

        self.client.force_authenticate(self.staff)
        res = self.client.get("/api/discovery/analytics/", {"days": 30})

        self.assertEqual(res.status_code, status.HTTP_200_OK)
        self.assertEqual(res.data["window_days"], 30)
        self.assertEqual(res.data["diverse"]["impressions"], 1)
        self.assertEqual(res.data["diverse"]["demands"], 1)
        self.assertEqual(res.data["diverse"]["engaged_demands"], 1)
        self.assertEqual(res.data["diverse"]["interactions"]["save"], 1)
        self.assertEqual(res.data["diverse"]["interactions"]["detail_view"], 1)
        self.assertEqual(res.data["diverse"]["offers"], 1)
        self.assertEqual(res.data["diverse"]["engagement_rate"], 100.0)
        self.assertEqual(res.data["other"]["impressions"], 1)
        self.assertEqual(res.data["other"]["offers"], 0)
        self.assertEqual(res.data["comparison"]["offer_rate_delta"], 100.0)

    def test_report_is_staff_only_and_validates_the_window(self):
        demand = create_demand(self.buyer, self.category, "Demand")
        self.client.force_authenticate(self.seller)
        res = self.client.get("/api/discovery/analytics/")
        self.assertEqual(res.status_code, status.HTTP_403_FORBIDDEN)

        self.client.force_authenticate(self.staff)
        for days in ("0", "366", "soon"):
            res = self.client.get("/api/discovery/analytics/", {"days": days})
            self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)

    def test_demand_impressions_keep_surface_attribution_per_day(self):
        demand = create_demand(self.buyer, self.category, "Attributed")
        self.client.force_authenticate(self.seller)
        payload = {
            "event": "demand_impression",
            "object": "demand",
            "id": demand.id,
            "surface": "diverse",
        }

        first = self.client.post("/api/discovery/events/", payload, format="json")
        repeat = self.client.post("/api/discovery/events/", payload, format="json")
        other_surface = self.client.post(
            "/api/discovery/events/",
            {**payload, "surface": "feed"},
            format="json",
        )

        self.assertEqual(first.data["recorded"], 1)
        self.assertEqual(repeat.data["recorded"], 0)
        self.assertEqual(other_surface.data["recorded"], 1)
        self.assertEqual(
            DiscoveryEvent.objects.filter(
                object_id=demand.id, metadata__surface="diverse",
            ).count(),
            1,
        )
