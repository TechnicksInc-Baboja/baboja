from datetime import timedelta

from django.utils import timezone
from rest_framework import status

from discovery.models import DemandInteraction, DiscoveryEvent, RecommendationPreference
from discovery.scoring import category_affinity
from marketplace.models import BuyerRequest, Category
from stories.models import Story

from .test_explore import ExploreBase, create_demand


class DiscoveryEventTests(ExploreBase):
    def _impression(self, demand, event="demand_impression"):
        return self.client.post(
            "/api/discovery/events/",
            {"event": event, "object": "demand", "id": demand.id},
            format="json",
        )

    def test_demand_impression_is_deduped_per_actor_and_day(self):
        demand = create_demand(self.buyer, self.category_a)

        first = self._impression(demand)
        second = self._impression(demand)

        self.assertEqual(first.status_code, status.HTTP_200_OK)
        self.assertTrue(first.data["recorded"])
        self.assertFalse(second.data["recorded"])
        self.assertEqual(
            DiscoveryEvent.objects.filter(
                event_type=DiscoveryEvent.Type.DEMAND_IMPRESSION
            ).count(),
            1,
        )

    def test_impression_for_closed_demand_is_ignored(self):
        demand = create_demand(
            self.buyer, self.category_a,
            status_value=BuyerRequest.Status.COMPLETED,
        )

        res = self._impression(demand)
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        self.assertFalse(res.data["recorded"])

    def test_owner_impression_is_ignored(self):
        demand = create_demand(self.buyer, self.category_a)
        self.client.force_authenticate(self.buyer)

        res = self._impression(demand)
        self.assertFalse(res.data["recorded"])
        self.assertFalse(DiscoveryEvent.objects.exists())

    def test_batch_events_are_recorded_and_unknown_events_rejected(self):
        one = create_demand(self.buyer, self.category_a, "One")
        two = create_demand(self.buyer, self.category_b, "Two")

        res = self.client.post(
            "/api/discovery/events/",
            {
                "events": [
                    {"event": "demand_impression", "object": "demand", "id": one.id},
                    {"event": "demand_impression", "object": "demand", "id": two.id},
                ]
            },
            format="json",
        )
        self.assertEqual(res.data["recorded"], 2)

        bad = self.client.post(
            "/api/discovery/events/",
            {"event": "offer_accepted", "object": "demand", "id": one.id},
            format="json",
        )
        self.assertEqual(bad.status_code, status.HTTP_400_BAD_REQUEST)

    def test_story_impression_requires_a_live_story(self):
        demand = create_demand(self.buyer, self.category_a)
        story = Story.objects.create(
            creator=self.buyer, demand=demand, body="Hello",
            expires_at=timezone.now() + timedelta(hours=2),
        )
        self.client.force_authenticate(self.seller)

        res = self.client.post(
            "/api/discovery/events/",
            {"event": "story_impression", "object": "story", "id": story.id},
            format="json",
        )
        self.assertTrue(res.data["recorded"])

        Story.objects.filter(pk=story.pk).update(
            expires_at=timezone.now() - timedelta(minutes=1)
        )
        expired = self.client.post(
            "/api/discovery/events/",
            {"event": "story_completion", "object": "story", "id": story.id},
            format="json",
        )
        self.assertFalse(expired.data["recorded"])

    def test_category_selection_is_recorded_from_explore_and_search(self):
        self.client.force_authenticate(self.seller)

        self.client.get(
            "/api/discovery/explore/recent/",
            {"category": self.category_a.id},
        )
        self.client.get(
            "/api/demands/search/",
            {"q": "office chairs", "category": self.category_b.id},
        )

        selected = set(
            DiscoveryEvent.objects.filter(
                event_type=DiscoveryEvent.Type.CATEGORY_SELECTION
            ).values_list("object_id", flat=True)
        )
        self.assertEqual(selected, {self.category_a.id, self.category_b.id})
        # The same category twice in one day is one signal.
        self.client.get(
            "/api/discovery/explore/recent/",
            {"category": self.category_a.id},
        )
        self.assertEqual(
            DiscoveryEvent.objects.filter(
                event_type=DiscoveryEvent.Type.CATEGORY_SELECTION,
                object_id=self.category_a.id,
            ).count(),
            1,
        )

    def test_search_is_recorded_for_signed_in_users_only(self):
        self.client.force_authenticate(self.seller)
        self.client.get("/api/demands/search/", {"q": "  Solar   Generators "})
        self.client.get("/api/demands/search/", {"q": "solar generators"})

        event = DiscoveryEvent.objects.get(event_type=DiscoveryEvent.Type.SEARCH)
        self.assertEqual(event.metadata["q"], "Solar Generators")
        self.assertEqual(
            DiscoveryEvent.objects.filter(
                event_type=DiscoveryEvent.Type.SEARCH
            ).count(),
            1,
        )

        DiscoveryEvent.objects.all().delete()
        self.client.force_authenticate(None)
        self.client.get("/api/demands/search/", {"q": "pressure washer"})
        self.assertFalse(DiscoveryEvent.objects.exists())


class PreferenceLearningTests(ExploreBase):
    def _interaction(self, demand, *, days_ago, kind=DemandInteraction.Kind.DETAIL_VIEW):
        when = timezone.now() - timedelta(days=days_ago)
        return DemandInteraction.objects.create(
            demand=demand,
            user=self.other_buyer,
            actor_key=f"u{self.other_buyer.pk}-{kind}-{days_ago}",
            kind=kind,
            day_bucket=when.date(),
            created_at=when,
        )

    def test_recent_interactions_carry_more_weight_than_old_ones(self):
        old_category = Category.objects.create(name="Old Interest", slug="old-interest")
        new_category = Category.objects.create(name="New Interest", slug="new-interest")
        old_demand = create_demand(self.buyer, old_category, "Old demand")
        new_demand = create_demand(self.buyer, new_category, "New demand")

        self._interaction(old_demand, days_ago=26)
        self._interaction(new_demand, days_ago=1)

        affinity = category_affinity(self.other_buyer)
        self.assertGreater(
            affinity[new_category.id], affinity[old_category.id]
        )

    def test_search_terms_learn_the_matching_category(self):
        self._interaction(
            create_demand(self.buyer, self.category_b), days_ago=1,
        )
        self.client.force_authenticate(self.other_buyer)
        self.client.get("/api/demands/search/", {"q": "electronics fans"})

        affinity = category_affinity(self.other_buyer)
        self.assertGreater(affinity[self.category_a.id], 0)

    def test_personalisation_can_be_switched_off_and_back_on(self):
        demand = create_demand(self.buyer, self.category_a)
        self._interaction(demand, days_ago=1)
        self.client.force_authenticate(self.other_buyer)

        res = self.client.get("/api/discovery/preferences/")
        self.assertTrue(res.data["personalisation_enabled"])
        self.assertTrue(res.data["interests"])

        res = self.client.patch(
            "/api/discovery/preferences/",
            {"personalisation_enabled": False},
            format="json",
        )
        self.assertFalse(res.data["personalisation_enabled"])
        self.assertEqual(res.data["interests"], [])
        self.assertFalse(category_affinity(self.other_buyer))

        res = self.client.patch(
            "/api/discovery/preferences/",
            {"personalisation_enabled": True},
            format="json",
        )
        self.assertTrue(res.data["interests"])

    def test_reset_clears_signals_and_old_activity_stays_out(self):
        demand = create_demand(self.buyer, self.category_a)
        self._interaction(demand, days_ago=1)
        DiscoveryEvent.objects.create(
            user=self.other_buyer,
            actor_key=f"u{self.other_buyer.pk}",
            event_type=DiscoveryEvent.Type.CATEGORY_SELECTION,
            object_type=DiscoveryEvent.ObjectType.CATEGORY,
            object_id=self.category_a.id,
            dedupe_key="reset-test",
        )
        self.client.force_authenticate(self.other_buyer)

        res = self.client.post("/api/discovery/preferences/reset/")
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        self.assertFalse(
            DemandInteraction.objects.filter(user=self.other_buyer).exists()
        )
        self.assertFalse(
            DiscoveryEvent.objects.filter(user=self.other_buyer).exists()
        )
        self.assertIsNotNone(res.data["reset_at"])

        # A freshly re-created interaction from before the reset still cannot
        # leak into the profile because learning starts at reset_at.
        when = timezone.now() - timedelta(days=2)
        DemandInteraction.objects.create(
            demand=demand,
            user=self.other_buyer,
            actor_key="pre-reset",
            kind=DemandInteraction.Kind.SAVE,
            day_bucket=when.date(),
            created_at=when,
        )
        self.assertFalse(category_affinity(self.other_buyer))

    def test_preferences_require_authentication(self):
        self.assertEqual(
            self.client.get("/api/discovery/preferences/").status_code,
            status.HTTP_401_UNAUTHORIZED,
        )
        self.assertEqual(
            self.client.post("/api/discovery/preferences/reset/").status_code,
            status.HTTP_401_UNAUTHORIZED,
        )

    def test_recommended_demands_boost_followed_buyers(self):
        from accounts.models import Follow

        followed_demand = create_demand(self.other_buyer, self.category_b, "Followed buyer")
        plain_demand = create_demand(self.buyer, self.category_b, "Plain buyer")
        Follow.objects.create(follower=self.seller, following=self.other_buyer)
        self.client.force_authenticate(self.seller)

        res = self.client.get("/api/discovery/explore/recommended/", {"page_size": 50})
        ids = [row["id"] for row in res.data["results"]]
        self.assertLess(ids.index(followed_demand.id), ids.index(plain_demand.id))

    def test_reset_keeps_marketplace_facts_and_follows(self):
        from accounts.models import Follow

        Follow.objects.create(follower=self.other_buyer, following=self.buyer)
        self.client.force_authenticate(self.other_buyer)
        self.client.post("/api/discovery/preferences/reset/")

        self.assertTrue(
            Follow.objects.filter(
                follower=self.other_buyer, following=self.buyer
            ).exists()
        )
        self.assertTrue(
            RecommendationPreference.objects.filter(user=self.other_buyer).exists()
        )
