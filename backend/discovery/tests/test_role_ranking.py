"""Section 10: buyer/seller-aware discovery ranking.

The feed may order demands differently per role, but it must never grant
eligibility: offers remain the existing workflow's responsibility.
"""

from datetime import timedelta
from decimal import Decimal
from unittest.mock import patch

from django.core.cache import cache
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APITestCase

from accounts.models import Follow, SellerProfile, User, UserBlock
from apps.matching_engine.models import DemandMatchState
from discovery.models import DemandInteraction
from discovery import ranking
from discovery.tests.test_explore import add_offer, create_demand
from marketplace.models import BuyerRequest, Category, Offer


class RoleFeedBase(APITestCase):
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
        cls.third_buyer = User.objects.create_user(
            email="buyer3@example.com", password="pass12345", username="buyer3",
            first_name="Cy", last_name="Buyer", is_buyer=True,
        )
        cls.seller = User.objects.create_user(
            email="seller@example.com", password="pass12345", username="seller",
            first_name="Sol", last_name="Seller", is_seller=True,
        )
        cls.category_a = Category.objects.create(name="Electronics", slug="electronics")
        cls.category_b = Category.objects.create(name="Furniture", slug="furniture")

    def setUp(self):
        cache.clear()

    def feed(self, user=None, **params):
        if user is not None:
            self.client.force_authenticate(user)
        params.setdefault("page_size", 50)
        return self.client.get("/api/discovery/feed/", params)

    def ids(self, response):
        return [row["id"] for row in response.data["results"]]

    def interest(self, buyer, demand, kind=DemandInteraction.Kind.SAVE):
        DemandInteraction.objects.create(
            demand=demand,
            user=buyer,
            actor_key=f"u{buyer.pk}",
            kind=kind,
            day_bucket=timezone.localdate(),
            created_at=timezone.now(),
        )


class BuyerFeedTests(RoleFeedBase):
    def test_buyer_feed_ranks_interest_before_unrelated_demands(self):
        interested = create_demand(self.other_buyer, self.category_a, "Saved category")
        unrelated = create_demand(self.other_buyer, self.category_b, "Unrelated")
        self.interest(self.buyer, interested)

        res = self.feed(self.buyer, tab="for-you")
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        ids = self.ids(res)
        self.assertLess(ids.index(interested.id), ids.index(unrelated.id))
        self.assertEqual(res.data["viewer_role"], "buyer")

    def test_buyer_feed_includes_own_demand_after_approval(self):
        own = create_demand(
            self.buyer,
            self.category_a,
            "My own demand",
            moderation=BuyerRequest.ModerationStatus.PENDING_REVIEW,
        )
        other = create_demand(self.other_buyer, self.category_a, "Someone else")

        first_ids = self.ids(self.feed(self.buyer))
        self.assertNotIn(own.id, first_ids)
        self.assertIn(other.id, first_ids)

        BuyerRequest.objects.filter(pk=own.pk).update(
            moderation_status=BuyerRequest.ModerationStatus.APPROVED,
            updated_at=timezone.now(),
        )
        ranking.invalidate_feed_cache()

        approved_ids = self.ids(self.feed(self.buyer))
        self.assertIn(own.id, approved_ids)
        self.assertIn(other.id, approved_ids)

    def test_buyer_feed_is_not_private_information(self):
        demand = create_demand(self.other_buyer, self.category_a, "Public demand")

        res = self.feed(self.buyer)
        row = next(item for item in res.data["results"] if item["id"] == demand.id)
        self.assertNotIn("@", str(row["buyer"]))
        self.assertNotIn("email", row)


class SellerFeedTests(RoleFeedBase):
    def make_seller_profile(self, **overrides):
        profile = SellerProfile.objects.create(
            user=self.seller,
            location="Lagos, Nigeria",
            operating_city="Lagos",
            operating_state="Lagos",
            cities_served="Lagos, Ikeja",
            **overrides,
        )
        profile.specializations.add(self.category_a)
        return profile

    def test_seller_feed_prioritises_category_location_and_delivery_fit(self):
        self.make_seller_profile()
        fitting = create_demand(self.other_buyer, self.category_a, "Demand A")
        distant = create_demand(self.other_buyer, self.category_b, "Demand B")
        BuyerRequest.objects.filter(pk=distant.pk).update(location="Abuja, NG")
        BuyerRequest.objects.filter(pk=distant.pk).update(budget=Decimal("40.00"))

        res = self.feed(self.seller, tab="for-you")
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        ids = self.ids(res)
        self.assertLess(ids.index(fitting.id), ids.index(distant.id))
        self.assertEqual(res.data["viewer_role"], "seller")

    def test_ranking_is_permissive_and_never_hides_unmatched_categories(self):
        # Ranking is not eligibility: a seller without any declared fit still
        # discovers public demands, exactly as before this upgrade.
        demand = create_demand(self.other_buyer, self.category_b, "Unmatched")

        ids = self.ids(self.feed(self.seller))
        self.assertIn(demand.id, ids)

    def test_seller_feed_keeps_demands_already_offered_visible(self):
        offered = create_demand(self.other_buyer, self.category_a, "Already quoted")
        available = create_demand(self.other_buyer, self.category_a, "Still open")
        add_offer(offered, self.seller)

        ids = self.ids(self.feed(self.seller))
        self.assertIn(offered.id, ids)
        self.assertIn(available.id, ids)

    def test_seller_feed_and_public_search_have_the_same_visibility(self):
        offered = create_demand(self.other_buyer, self.category_a, "Already quoted")
        add_offer(offered, self.seller)

        feed_ids = set(self.ids(self.feed(self.seller)))
        search = self.client.get("/api/demands/search/", {"page_size": 50})
        self.assertEqual(search.status_code, status.HTTP_200_OK)
        search_ids = {row["id"] for row in search.data["results"]}

        self.assertIn(offered.id, feed_ids)
        self.assertEqual(feed_ids, search_ids)

    def test_offer_added_after_feed_cache_does_not_hide_demand(self):
        offered = create_demand(self.other_buyer, self.category_a, "Warm cache")
        self.assertIn(offered.id, self.ids(self.feed(self.seller)))

        add_offer(offered, self.seller)

        self.assertIn(offered.id, self.ids(self.feed(self.seller)))

    def test_explore_recommended_and_diverse_keep_offered_demand_visible(self):
        offered = create_demand(self.other_buyer, self.category_a, "Explore match")
        add_offer(offered, self.seller)

        response = self.client.get("/api/discovery/explore/")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        for section in ("recommended", "diverse"):
            ids = {row["id"] for row in response.data[section]}
            self.assertIn(offered.id, ids)

    def test_discovery_never_creates_or_grants_offers(self):
        create_demand(self.other_buyer, self.category_a, "Opportunity")

        self.feed(self.seller)

        self.assertFalse(Offer.objects.filter(seller=self.seller).exists())

    def test_recommended_demand_still_fails_existing_offer_eligibility(self):
        # The feed can surface and rank a demand for a seller, but that is
        # never an offer licence: the existing endpoint must still refuse an
        # ineligible seller.
        opportunity = create_demand(self.other_buyer, self.category_a, "Ranked opportunity")
        DemandMatchState.objects.update_or_create(
            demand_id=opportunity.id,
            defaults={"status": DemandMatchState.Status.MATCHING, "is_active": True},
        )
        User.objects.filter(pk=self.seller.pk).update(
            account_status=User.AccountStatus.BANNED,
        )
        self.seller.refresh_from_db()

        feed = self.feed(self.seller, tab="for-you")
        self.assertEqual(feed.status_code, status.HTTP_200_OK)
        self.assertEqual(self.ids(feed)[0], opportunity.id)

        response = self.client.post(
            f"/api/buyer-requests/{opportunity.id}/offers/",
            {"offered_price": "90.00", "message": "Offer", "delivery_days": 3},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)
        self.assertFalse(
            Offer.objects.filter(buyer_request=opportunity, seller=self.seller).exists()
        )

    def test_blocked_buyer_is_not_exposed_through_discovery(self):
        blocked = create_demand(self.other_buyer, self.category_a, "Blocked buyer")
        visible = create_demand(self.third_buyer, self.category_a, "Visible buyer")
        UserBlock.objects.create(blocker=self.other_buyer, blocked=self.seller)

        ids = self.ids(self.feed(self.seller))
        self.assertNotIn(blocked.id, ids)
        self.assertIn(visible.id, ids)


class FeedTabTests(RoleFeedBase):
    def test_following_tab_only_returns_followed_buyers(self):
        followed = create_demand(self.other_buyer, self.category_a, "Followed")
        plain = create_demand(self.third_buyer, self.category_a, "Not followed")
        Follow.objects.create(follower=self.seller, following=self.other_buyer)

        ids = self.ids(self.feed(self.seller, tab="following"))
        self.assertIn(followed.id, ids)
        self.assertNotIn(plain.id, ids)

    def test_following_tab_is_empty_for_anonymous_viewers(self):
        create_demand(self.other_buyer, self.category_a, "Public")

        res = self.feed(tab="following")
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        self.assertEqual(res.data["count"], 0)

    def test_nearby_tab_uses_role_location(self):
        self.make_profile()
        lagos = create_demand(self.other_buyer, self.category_a, "Lagos demand")
        abuja = create_demand(self.other_buyer, self.category_b, "Abuja demand")
        BuyerRequest.objects.filter(pk=abuja.pk).update(location="Abuja, NG")

        ids = self.ids(self.feed(self.seller, tab="nearby"))
        self.assertIn(lagos.id, ids)
        self.assertNotIn(abuja.id, ids)

    def make_profile(self):
        profile = SellerProfile.objects.create(
            user=self.seller, location="Lagos, Nigeria", operating_city="Lagos",
        )
        profile.specializations.add(self.category_a)

    def test_latest_tab_is_chronological(self):
        older = create_demand(self.other_buyer, self.category_a, "Older")
        newer = create_demand(self.other_buyer, self.category_a, "Newer")
        BuyerRequest.objects.filter(pk=older.pk).update(
            created_at=timezone.now() - timedelta(days=2)
        )

        ids = self.ids(self.feed(tab="latest"))
        self.assertLess(ids.index(newer.id), ids.index(older.id))

        oldest_first = self.ids(self.feed(tab="latest", ordering="created_at"))
        self.assertLess(oldest_first.index(older.id), oldest_first.index(newer.id))


class FeedVisibilityTests(RoleFeedBase):
    def test_private_closed_and_unapproved_demands_never_appear(self):
        public = create_demand(self.other_buyer, self.category_a, "Public")
        private = create_demand(self.other_buyer, self.category_a, "Private", is_public=False)
        closed = create_demand(
            self.other_buyer, self.category_a, "Closed",
            status_value=BuyerRequest.Status.COMPLETED,
        )
        pending = create_demand(
            self.other_buyer, self.category_a, "Pending moderation",
            moderation=BuyerRequest.ModerationStatus.PENDING_REVIEW,
        )

        ids = self.ids(self.feed())
        self.assertIn(public.id, ids)
        for hidden in (private, closed, pending):
            self.assertNotIn(hidden.id, ids)

    def test_anonymous_feed_is_public_and_not_personalised(self):
        create_demand(self.other_buyer, self.category_a, "Public")
        create_demand(self.other_buyer, self.category_a, "Private", is_public=False)

        res = self.feed()
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        self.assertEqual(res.data["viewer_role"], "anonymous")
        self.assertEqual(res.data["count"], 1)

    def test_pagination_pages_are_disjoint_and_count_is_stable(self):
        for index in range(25):
            create_demand(self.other_buyer, self.category_a, f"Demand {index}")

        first = self.feed(tab="for-you", page=1, page_size=10)
        second = self.feed(tab="for-you", page=2, page_size=10)

        self.assertEqual(first.data["count"], 25)
        first_ids = set(self.ids(first))
        second_ids = set(self.ids(second))
        self.assertEqual(len(first_ids), 10)
        self.assertEqual(len(second_ids), 10)
        self.assertFalse(first_ids & second_ids)

    def test_unknown_tab_and_budget_are_rejected(self):
        self.assertEqual(
            self.client.get("/api/discovery/feed/", {"tab": "magic"}).status_code,
            status.HTTP_400_BAD_REQUEST,
        )
        self.assertEqual(
            self.client.get("/api/discovery/feed/", {"budget": "huge"}).status_code,
            status.HTTP_400_BAD_REQUEST,
        )


class AnonymousShuffleTests(RoleFeedBase):
    def test_same_seed_is_stable_and_different_seeds_reorder_the_full_set(self):
        demands = [
            create_demand(self.other_buyer, self.category_a, f"Demand {index}")
            for index in range(12)
        ]

        first = self.ids(self.feed(shuffle="seed-alpha"))
        repeated = self.ids(self.feed(shuffle="seed-alpha"))
        different = self.ids(self.feed(shuffle="seed-bravo"))

        self.assertEqual(first, repeated)
        self.assertNotEqual(first, different)
        self.assertEqual(set(first), {demand.id for demand in demands})
        self.assertEqual(self.feed(shuffle="seed-alpha").data["ranking_mode"], "shuffled")

    def test_shuffled_pages_are_disjoint_and_stable(self):
        for index in range(25):
            create_demand(self.other_buyer, self.category_a, f"Demand {index}")

        first = self.feed(shuffle="stable-seed", page=1, page_size=10)
        second = self.feed(shuffle="stable-seed", page=2, page_size=10)
        repeated = self.feed(shuffle="stable-seed", page=1, page_size=10)

        self.assertEqual(first.data["count"], 25)
        self.assertEqual(self.ids(first), self.ids(repeated))
        self.assertFalse(set(self.ids(first)) & set(self.ids(second)))

    def test_shuffle_bypasses_the_ranked_candidate_cap(self):
        demands = [
            create_demand(self.other_buyer, self.category_a, f"Demand {index}")
            for index in range(8)
        ]

        with patch.object(ranking, "CANDIDATE_POOL", 3):
            response = self.feed(shuffle="full-set-seed")

        self.assertEqual(response.data["count"], len(demands))
        self.assertEqual(set(self.ids(response)), {demand.id for demand in demands})

    def test_shuffle_never_includes_hidden_demands(self):
        public = create_demand(self.other_buyer, self.category_a, "Public")
        private = create_demand(self.other_buyer, self.category_a, "Private", is_public=False)
        closed = create_demand(
            self.other_buyer, self.category_a, "Closed",
            status_value=BuyerRequest.Status.COMPLETED,
        )
        pending = create_demand(
            self.other_buyer, self.category_a, "Pending",
            moderation=BuyerRequest.ModerationStatus.PENDING_REVIEW,
        )

        ids = self.ids(self.feed(shuffle="visibility-seed"))

        self.assertEqual(ids, [public.id])
        for hidden in (private, closed, pending):
            self.assertNotIn(hidden.id, ids)

    def test_authenticated_viewers_ignore_shuffle_and_keep_role_ranking(self):
        for index in range(8):
            create_demand(self.other_buyer, self.category_a, f"Demand {index}")

        normal = self.feed(self.buyer)
        shuffled_param = self.feed(self.buyer, shuffle="ignored-seed")

        self.assertEqual(self.ids(normal), self.ids(shuffled_param))
        self.assertEqual(shuffled_param.data["viewer_role"], "buyer")
        self.assertNotEqual(shuffled_param.data["ranking_mode"], "shuffled")

    def test_latest_ignores_shuffle_and_stays_chronological(self):
        older = create_demand(self.other_buyer, self.category_a, "Older")
        newer = create_demand(self.other_buyer, self.category_a, "Newer")
        BuyerRequest.objects.filter(pk=older.pk).update(
            created_at=timezone.now() - timedelta(days=2)
        )

        response = self.feed(tab="latest", shuffle="latest-seed")
        ids = self.ids(response)

        self.assertLess(ids.index(newer.id), ids.index(older.id))
        self.assertNotEqual(response.data["ranking_mode"], "shuffled")

    def test_shuffle_applies_the_existing_filters(self):
        matching = create_demand(self.other_buyer, self.category_a, "Matching laptops")
        other_category = create_demand(self.other_buyer, self.category_b, "Matching laptops")
        other_search = create_demand(self.other_buyer, self.category_a, "Office chairs")

        response = self.feed(
            shuffle="filtered-seed",
            category=self.category_a.id,
            search="laptops",
        )

        self.assertEqual(self.ids(response), [matching.id])
        self.assertNotIn(other_category.id, self.ids(response))
        self.assertNotIn(other_search.id, self.ids(response))

    def test_invalid_shuffle_seed_is_rejected(self):
        response = self.feed(shuffle="bad seed")

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("shuffle", response.data)
