"""Section 17: performance and scalability.

Ranking caches order, never objects. These tests pin three guarantees:

- Explore only asks the database for the rows it displays.
- A cached ranking is re-hydrated through live eligibility, so a fulfilled
  demand or withdrawn Reel disappears before its cache entry expires.
- Raw history is purged in bounded batches, and never inside the window
  ranking still reads.
"""

from datetime import timedelta
from decimal import Decimal

from django.core.cache import cache
from django.db import connection
from django.test import TestCase
from django.test.utils import CaptureQueriesContext
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APITestCase

from accounts.models import User
from discovery.models import DemandInteraction, DiscoveryConfig, DiscoveryEvent
from discovery.retention import purge_discovery_history
from discovery.scoring import recent_demands
from discovery.tests.test_explore import create_demand
from marketplace.models import BuyerRequest, Category
from reels.tests.test_reels import ReelMediaBase, _demand as make_reel_demand
from reels.tests.test_reels import _reel, _user as make_reel_user

OVERVIEW_SECTION_SIZE = 10


def mk_user(name, **kwargs):
    return User.objects.create_user(
        email=f"{name}@example.com", password="pass12345", username=name, **kwargs,
    )


class ExploreQueryShapeTests(APITestCase):
    @classmethod
    def setUpTestData(cls):
        cls.buyer = mk_user("perf_buyer", is_buyer=True)
        cls.category = Category.objects.create(name="Tools", slug="tools")

    def setUp(self):
        cache.clear()

    def test_overview_sections_are_capped_at_the_display_size(self):
        for index in range(25):
            create_demand(self.buyer, self.category, f"Demand {index}")

        res = self.client.get("/api/discovery/explore/")
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        for section in ("trending", "near_you", "recommended", "recent", "diverse"):
            self.assertLessEqual(len(res.data[section]), OVERVIEW_SECTION_SIZE, section)

    def test_recent_section_limits_in_sql(self):
        # The cap happens in the database, not after materialising every demand.
        queryset = recent_demands(limit=OVERVIEW_SECTION_SIZE)
        self.assertIn(f"LIMIT {OVERVIEW_SECTION_SIZE}", str(queryset.query).upper())


class FeedCacheFreshnessTests(APITestCase):
    @classmethod
    def setUpTestData(cls):
        cls.buyer = mk_user("feed_buyer", is_buyer=True)
        cls.category = Category.objects.create(name="Books", slug="books")

    def setUp(self):
        cache.clear()

    def feed(self):
        return self.client.get(
            "/api/discovery/feed/", {"tab": "for-you", "page_size": 50},
        )

    def ids(self, response):
        return [row["id"] for row in response.data["results"]]

    def test_fulfilled_demand_never_served_from_cached_feed(self):
        demand = create_demand(self.buyer, self.category, "Live opportunity")
        self.assertIn(demand.id, self.ids(self.feed()))
        self.assertIn(demand.id, self.ids(self.feed()))  # second call is cached

        BuyerRequest.objects.filter(pk=demand.pk).update(
            status=BuyerRequest.Status.COMPLETED,
        )

        self.assertNotIn(demand.id, self.ids(self.feed()))

    def test_admin_visibility_change_bypasses_cached_order(self):
        create_demand(self.buyer, self.category, "Cheap demand")
        self.assertEqual(self.feed().data["count"], 1)

        DiscoveryConfig.objects.create(visibility_min_budget=Decimal("500.00"))

        self.assertEqual(self.feed().data["count"], 0)

    def test_explore_diverse_drops_fulfilled_demand_from_cached_ids(self):
        demand = create_demand(self.buyer, self.category, "Diverse demand")

        first = self.client.get("/api/discovery/explore/")
        self.assertEqual([row["id"] for row in first.data["diverse"]], [demand.id])
        self.client.get("/api/discovery/explore/")  # cached ID list

        BuyerRequest.objects.filter(pk=demand.pk).update(
            status=BuyerRequest.Status.CANCELLED,
        )

        third = self.client.get("/api/discovery/explore/")
        self.assertEqual(third.data["diverse"], [])


class ReelRankingCacheTests(ReelMediaBase):
    def setUp(self):
        super().setUp()
        cache.clear()
        self.buyer = make_reel_user("perf_reel_buyer", is_buyer=True)
        self.seller = make_reel_user("perf_reel_seller", is_seller=True)
        self.demand = make_reel_demand(self.buyer)

    def feed(self):
        return self.client.get("/api/reels/", {"page_size": 50})

    def test_fulfilled_demand_reel_leaves_cached_ranking(self):
        reel = _reel(self.buyer, self.demand, caption="Opportunity")
        self.client.force_authenticate(self.seller)
        self.assertEqual([r["id"] for r in self.feed().data["results"]], [reel.id])
        self.assertEqual([r["id"] for r in self.feed().data["results"]], [reel.id])

        BuyerRequest.objects.filter(pk=self.demand.pk).update(
            status=BuyerRequest.Status.COMPLETED,
        )

        self.assertEqual(self.feed().data["results"], [])

    def _authenticate_fresh(self):
        # ``force_authenticate`` reuses one user instance across requests, and
        # that instance caches related-object lookups; real requests get a
        # fresh user, so mirror that when counting queries.
        self.client.force_authenticate(User.objects.get(pk=self.seller.pk))

    def test_query_count_does_not_grow_with_reel_count(self):
        _reel(self.buyer, self.demand, caption="First")
        _reel(
            make_reel_user("perf_reel_buyer2", is_buyer=True),
            make_reel_demand(make_reel_user("perf_reel_buyer3", is_buyer=True)),
            caption="Second",
        )
        cache.clear()
        self._authenticate_fresh()
        with CaptureQueriesContext(connection) as few:
            self.feed()

        for index in range(6):
            buyer = make_reel_user(f"perf_reel_extra{index}", is_buyer=True)
            _reel(buyer, make_reel_demand(buyer), caption=f"Extra {index}")
        cache.clear()
        self._authenticate_fresh()
        with CaptureQueriesContext(connection) as many:
            self.feed()

        self.assertEqual(
            len(few), len(many),
            "Reel ranking queries must not scale with the number of Reels",
        )


class HistoryRetentionTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.buyer = mk_user("retention_buyer", is_buyer=True)
        cls.category = Category.objects.create(name="Garden", slug="garden")

    def setUp(self):
        cache.clear()

    def interaction(self, days_ago):
        demand = create_demand(self.buyer, self.category, f"Demand {days_ago}")
        row = DemandInteraction.objects.create(
            demand=demand,
            actor_key=f"actor-{days_ago}",
            kind=DemandInteraction.Kind.DETAIL_VIEW,
            day_bucket=timezone.localdate(),
        )
        DemandInteraction.objects.filter(pk=row.pk).update(
            created_at=timezone.now() - timedelta(days=days_ago),
        )
        return row

    def event(self, days_ago):
        row = DiscoveryEvent.objects.create(
            actor_key=f"anon-{days_ago}",
            event_type=DiscoveryEvent.Type.DEMAND_IMPRESSION,
            object_type=DiscoveryEvent.ObjectType.DEMAND,
            object_id=0,
            dedupe_key=f"retention-{days_ago}",
        )
        DiscoveryEvent.objects.filter(pk=row.pk).update(
            created_at=timezone.now() - timedelta(days=days_ago),
        )
        return row

    def test_purge_keeps_recent_rows_and_deletes_old_ones(self):
        old_interaction = self.interaction(60)
        new_interaction = self.interaction(2)
        old_event = self.event(60)
        new_event = self.event(2)

        counts = purge_discovery_history(
            interaction_retention_days=31, event_retention_days=31,
        )

        self.assertEqual(counts, {"interactions": 1, "events": 1})
        self.assertFalse(DemandInteraction.objects.filter(pk=old_interaction.pk).exists())
        self.assertFalse(DiscoveryEvent.objects.filter(pk=old_event.pk).exists())
        self.assertTrue(DemandInteraction.objects.filter(pk=new_interaction.pk).exists())
        self.assertTrue(DiscoveryEvent.objects.filter(pk=new_event.pk).exists())

    def test_configured_retention_days_are_used(self):
        DiscoveryConfig.objects.create()
        kept = self.interaction(40)
        dropped = self.interaction(100)
        kept_event = self.event(40)
        dropped_event = self.event(100)

        purge_discovery_history()

        self.assertTrue(DemandInteraction.objects.filter(pk=kept.pk).exists())
        self.assertFalse(DemandInteraction.objects.filter(pk=dropped.pk).exists())
        self.assertTrue(DiscoveryEvent.objects.filter(pk=kept_event.pk).exists())
        self.assertFalse(DiscoveryEvent.objects.filter(pk=dropped_event.pk).exists())

    def test_retention_can_never_cut_into_the_ranking_window(self):
        recent = self.interaction(5)
        recent_event = self.event(5)

        # A misconfigured 1 day would otherwise discard data ranking re-reads.
        purge_discovery_history(
            interaction_retention_days=1, event_retention_days=1,
        )

        self.assertTrue(DemandInteraction.objects.filter(pk=recent.pk).exists())
        self.assertTrue(DiscoveryEvent.objects.filter(pk=recent_event.pk).exists())
