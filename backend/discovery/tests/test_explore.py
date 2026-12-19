from datetime import timedelta
from decimal import Decimal

from django.core.cache import cache
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APITestCase

from accounts.models import User
from discovery.models import DemandInteraction, DiscoveryConfig
from marketplace.models import BuyerRequest, Category, Offer


def create_demand(buyer, category, title="Demand", *, status_value=None, moderation=None, is_public=True):
    # Create pending, then flip fields with queryset updates: that keeps the
    # protected matching engine's approval signals (and their Celery tasks)
    # out of discovery tests, which only care about visibility.
    demand = BuyerRequest.objects.create(
        buyer=buyer,
        category=category,
        title=title,
        budget=Decimal("100.00"),
        location="Lagos, NG",
    )
    BuyerRequest.objects.filter(pk=demand.pk).update(
        status=status_value or BuyerRequest.Status.OPEN,
        moderation_status=moderation or BuyerRequest.ModerationStatus.APPROVED,
        is_public=is_public,
    )
    demand.refresh_from_db()
    return demand


def age_demand(demand, days):
    BuyerRequest.objects.filter(pk=demand.pk).update(
        created_at=timezone.now() - timedelta(days=days)
    )
    demand.refresh_from_db()


def add_interaction(demand, actor, *, kind=DemandInteraction.Kind.DETAIL_VIEW, hours_ago=1):
    when = timezone.now() - timedelta(hours=hours_ago)
    return DemandInteraction.objects.create(
        demand=demand,
        actor_key=f"test-{actor}-{kind}-{int(when.timestamp())}",
        kind=kind,
        day_bucket=when.date(),
        created_at=when,
    )


def add_offer(demand, seller, price="90.00"):
    return Offer.objects.create(
        buyer_request=demand,
        seller=seller,
        offered_price=Decimal(price),
        message="Offer",
        delivery_days=3,
    )


class ExploreBase(APITestCase):
    @classmethod
    def setUpTestData(cls):
        cls.buyer = User.objects.create_user(
            email="buyer@example.com", password="pass12345", username="buyer",
            first_name="Bea", last_name="Buyer", is_buyer=True,
        )
        cls.other_buyer = User.objects.create_user(
            email="buyer2@example.com", password="pass12345", username="buyer2",
            first_name="Bo", last_name="Buyer", is_buyer=True,
        )
        cls.seller = User.objects.create_user(
            email="seller@example.com", password="pass12345", username="seller",
            first_name="Sol", last_name="Seller", is_seller=True,
        )
        cls.category_a = Category.objects.create(name="Electronics", slug="electronics")
        cls.category_b = Category.objects.create(name="Furniture", slug="furniture")

    def setUp(self):
        cache.clear()


class InteractionTrackingTests(ExploreBase):
    def test_same_actor_kind_day_is_recorded_once(self):
        demand = create_demand(self.buyer, self.category_a)
        payload = {"demand": demand.id, "kind": "detail_view"}

        first = self.client.post("/api/discovery/interactions/", payload, format="json")
        second = self.client.post("/api/discovery/interactions/", payload, format="json")

        self.assertEqual(first.status_code, status.HTTP_200_OK)
        self.assertTrue(first.data["recorded"])
        self.assertFalse(second.data["recorded"])
        self.assertEqual(DemandInteraction.objects.count(), 1)

    def test_owner_interactions_are_ignored(self):
        demand = create_demand(self.buyer, self.category_a)
        self.client.force_authenticate(self.buyer)
        res = self.client.post(
            "/api/discovery/interactions/",
            {"demand": demand.id, "kind": "save"},
            format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        self.assertFalse(res.data["recorded"])
        self.assertFalse(DemandInteraction.objects.exists())

    def test_unsupported_kind_rejected(self):
        demand = create_demand(self.buyer, self.category_a)
        res = self.client.post(
            "/api/discovery/interactions/",
            {"demand": demand.id, "kind": "offer"},
            format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)

    def test_detail_view_records_discovery_interaction(self):
        demand = create_demand(self.buyer, self.category_a)
        res = self.client.get(f"/api/buyer-requests/{demand.id}/")
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        self.assertTrue(
            DemandInteraction.objects.filter(
                demand=demand, kind=DemandInteraction.Kind.DETAIL_VIEW
            ).exists()
        )


class TrendingTests(ExploreBase):
    def _trending_ids(self):
        res = self.client.get("/api/discovery/explore/")
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        return [row["id"] for row in res.data["trending"]]

    def test_recent_activity_beats_old_lifetime_activity(self):
        fresh = create_demand(self.buyer, self.category_a, "Fresh")
        for actor in range(3):
            add_interaction(fresh, f"fresh-{actor}", hours_ago=2)

        stale = create_demand(self.buyer, self.category_a, "Stale")
        age_demand(stale, days=30)
        for actor in range(8):
            add_interaction(stale, f"stale-{actor}", hours_ago=24 * 20)

        trending = self._trending_ids()
        self.assertIn(fresh.id, trending)
        self.assertNotIn(stale.id, trending)

    def test_more_recent_engagement_ranks_first(self):
        busier = create_demand(self.buyer, self.category_a, "Busier")
        quieter = create_demand(self.buyer, self.category_a, "Quieter")
        for actor in range(5):
            add_interaction(busier, f"b-{actor}", hours_ago=1)
        for actor in range(2):
            add_interaction(quieter, f"q-{actor}", hours_ago=1)

        trending = self._trending_ids()
        self.assertLess(trending.index(busier.id), trending.index(quieter.id))

    def test_inactive_demands_never_trend(self):
        matched = create_demand(
            self.buyer, self.category_a, "Matched",
            status_value=BuyerRequest.Status.MATCHED,
        )
        hidden = create_demand(
            self.buyer, self.category_a, "Hidden",
            moderation=BuyerRequest.ModerationStatus.HIDDEN,
        )
        private = create_demand(self.buyer, self.category_a, "Private", is_public=False)
        for demand in (matched, hidden, private):
            for actor in range(3):
                add_interaction(demand, f"{demand.id}-{actor}")

        self.assertEqual(self._trending_ids(), [])

    def test_growth_component_rewards_increasing_engagement(self):
        growing = create_demand(self.buyer, self.category_a, "Growing")
        flat = create_demand(self.buyer, self.category_a, "Flat")
        for actor in range(2):
            add_interaction(growing, f"g-new-{actor}", hours_ago=1)
            add_interaction(flat, f"f-new-{actor}", hours_ago=1)
        # Same current engagement, but `flat` was already busy last period,
        # so its growth is negative and `growing` should rank higher.
        for actor in range(4):
            add_interaction(flat, f"f-old-{actor}", hours_ago=24 * 10)

        trending = self._trending_ids()
        self.assertLess(trending.index(growing.id), trending.index(flat.id))

    def test_offer_activity_counts_distinct_sellers(self):
        demand = create_demand(self.buyer, self.category_a, "With offers")
        sellers = [
            User.objects.create_user(
                email=f"offer-seller-{i}@example.com", password="pass12345",
                username=f"offer-seller-{i}", is_seller=True,
            )
            for i in range(3)
        ]
        for seller in sellers:
            add_offer(demand, seller)

        self.assertIn(demand.id, self._trending_ids())


class ExploreSectionsTests(ExploreBase):
    def test_overview_shape_and_eligibility(self):
        active = create_demand(self.buyer, self.category_a, "Active")
        add_interaction(active, "actor-1")
        closed = create_demand(
            self.buyer, self.category_a, "Closed",
            status_value=BuyerRequest.Status.COMPLETED,
        )

        res = self.client.get("/api/discovery/explore/")
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        for key in ("trending", "near_you", "recommended", "recent", "diverse", "categories", "locations"):
            self.assertIn(key, res.data)
        self.assertIn(active.id, [row["id"] for row in res.data["recent"]])
        self.assertNotIn(closed.id, [row["id"] for row in res.data["recent"]])

    def test_near_you_filters_on_existing_location_text(self):
        lagos = create_demand(self.buyer, self.category_a, "Lagos demand")
        abuja = create_demand(self.buyer, self.category_b, "Abuja demand")
        BuyerRequest.objects.filter(pk=abuja.pk).update(location="Abuja, NG")

        res = self.client.get("/api/discovery/explore/near-you/", {"location": "Lagos"})
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        ids = [row["id"] for row in res.data["results"]]
        self.assertIn(lagos.id, ids)
        self.assertNotIn(abuja.id, ids)

    def test_section_pagination_and_category_filter(self):
        for i in range(25):
            create_demand(self.buyer, self.category_a, f"Cat A {i}")
        create_demand(self.buyer, self.category_b, "Cat B only")

        res = self.client.get(
            "/api/discovery/explore/recent/",
            {"page_size": 10, "category": self.category_a.id},
        )
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        self.assertEqual(res.data["count"], 25)
        self.assertEqual(len(res.data["results"]), 10)

    def test_recommended_excludes_own_demands_but_keeps_offered_demands(self):
        own = create_demand(self.buyer, self.category_a, "Own demand")
        offered = create_demand(self.other_buyer, self.category_a, "Offered demand")
        add_offer(offered, self.seller)
        visible = create_demand(self.other_buyer, self.category_b, "Visible")

        self.client.force_authenticate(self.buyer)
        res = self.client.get("/api/discovery/explore/recommended/", {"page_size": 50})
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        ids = [row["id"] for row in res.data["results"]]
        self.assertNotIn(own.id, ids)
        self.assertIn(visible.id, ids)

        self.client.force_authenticate(self.seller)
        res = self.client.get("/api/discovery/explore/recommended/", {"page_size": 50})
        ids = [row["id"] for row in res.data["results"]]
        self.assertIn(visible.id, ids)
        self.assertIn(offered.id, ids)

    def test_diverse_leads_with_categories_the_user_has_not_explored(self):
        explored = create_demand(self.buyer, self.category_a, "Explored category")
        add_interaction(explored, "seed", kind=DemandInteraction.Kind.SAVE)
        DemandInteraction.objects.filter(demand=explored).update(user=self.other_buyer)
        fresh_category = create_demand(self.buyer, self.category_b, "New category")

        self.client.force_authenticate(self.other_buyer)
        res = self.client.get("/api/discovery/explore/diverse/", {"page_size": 50})
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        ids = [row["id"] for row in res.data["results"]]
        self.assertEqual(ids[0], fresh_category.id)

    def test_category_discovery_counts_only_active_demands(self):
        create_demand(self.buyer, self.category_a, "Open A")
        create_demand(self.buyer, self.category_a, "Second A")
        create_demand(
            self.buyer, self.category_a, "Matched A",
            status_value=BuyerRequest.Status.MATCHED,
        )

        res = self.client.get("/api/discovery/categories/")
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        counts = {row["id"]: row["count"] for row in res.data}
        self.assertEqual(counts[self.category_a.id], 2)

    def test_window_is_configurable(self):
        demand = create_demand(self.buyer, self.category_a, "Older activity")
        add_interaction(demand, "old", hours_ago=5)
        config = DiscoveryConfig.objects.create(recent_window_hours=2)

        res = self.client.get("/api/discovery/explore/")
        self.assertEqual(res.data["trending"], [])

        config.recent_window_hours = 48
        config.save()
        cache.clear()
        res = self.client.get("/api/discovery/explore/")
        self.assertIn(demand.id, [row["id"] for row in res.data["trending"]])
