"""Section 19: end-to-end regression protection for the discovery surfaces.

These tests use the public buyer/seller APIs and the existing admin and
offer workflows, then assert what the discovery surfaces show. The protected
matching engine is stubbed only at ``Matcher.run_for_demand`` (the same seam
used by ``test_phase12_offer_flow``); its state transitions and signals stay
active so an accidental change in either direction is caught here.
"""

from datetime import timedelta
from decimal import Decimal
from unittest.mock import patch

from django.core.cache import cache
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APITestCase

from accounts.models import SellerProfile, User
from apps.matching_engine.models import DemandMatchState
from discovery.models import DiscoveryConfig
from marketplace.models import BuyerRequest, Category, Escrow, EscrowStatus, Order
from reels.tests.test_reels import ReelMediaBase, _reel
from transactions.models import SellerContactAccess, Wallet


class DiscoveryRegressionBase(APITestCase):
    @classmethod
    def setUpTestData(cls):
        cls.buyer = User.objects.create_user(
            email="reg-buyer@test.com", username="reg-buyer", password="pass12345",
            first_name="Bea", last_name="Buyer", is_buyer=True,
        )
        cls.seller_offer = User.objects.create_user(
            email="reg-seller-offer@test.com", username="reg-seller-offer",
            password="pass12345", first_name="Ola", last_name="Offer",
            is_seller=True, is_verified=True,
        )
        cls.seller_viewer = User.objects.create_user(
            email="reg-seller-viewer@test.com", username="reg-seller-viewer",
            password="pass12345", first_name="Vic", last_name="Viewer",
            is_seller=True, is_verified=True,
        )
        cls.admin = User.objects.create_superuser(
            email="reg-admin@test.com", username="reg-admin",
            password="pass12345",
        )
        cls.category = Category.objects.create(
            name="Electronics", slug="reg-electronics",
        )
        SellerProfile.objects.create(user=cls.seller_offer)
        SellerProfile.objects.create(user=cls.seller_viewer)

    def setUp(self):
        super().setUp()
        # Rolled-back tests reuse primary keys, so ranked-id caches from an
        # earlier test must never leak into this one.
        cache.clear()
        # The embedding pipeline is expensive and downloads a model; nothing
        # under test here depends on its output.
        self._run_patch = patch(
            "apps.matching_engine.services.matcher.Matcher.run_for_demand",
            lambda self, demand_id: [],
        )
        self._run_patch.start()
        self.addCleanup(self._run_patch.stop)

    def create_demand(self, *, is_public=True, **overrides):
        payload = {
            "category": self.category.id,
            "title": "Steel pipes for warehouse",
            "description": "Need 40 steel pipes delivered to the warehouse.",
            "budget": "450.00",
            "quantity": 40,
            "location": "Lagos",
            "urgency": "medium",
            "is_public": is_public,
        }
        payload.update(overrides)
        self.client.force_authenticate(self.buyer)
        response = self.client.post(
            "/api/buyer-requests/", payload, format="json",
        )
        self.assertEqual(
            response.status_code, status.HTTP_201_CREATED,
            response.content[:400],
        )
        return BuyerRequest.objects.get(pk=response.data["id"])

    def approve(self, demand):
        self.client.force_authenticate(self.admin)
        response = self.client.post(
            f"/api/admin/demands/{demand.pk}/approve/",
            {"note": "Approved by regression suite"},
            format="json",
        )
        self.assertEqual(
            response.status_code, status.HTTP_200_OK,
            response.content[:400],
        )
        demand.refresh_from_db()
        self.assertEqual(
            demand.moderation_status,
            BuyerRequest.ModerationStatus.APPROVED,
        )
        return demand

    def create_approved_demand(self, **overrides):
        return self.approve(self.create_demand(**overrides))

    def feed(self, user=None, **params):
        self.client.force_authenticate(user)
        params.setdefault("page_size", 50)
        response = self.client.get("/api/discovery/feed/", params)
        self.assertEqual(
            response.status_code, status.HTTP_200_OK,
            response.content[:400],
        )
        return response

    def feed_ids(self, user=None, **params):
        return [row["id"] for row in self.feed(user, **params).data["results"]]

    def explore_overview(self):
        self.client.force_authenticate(None)
        response = self.client.get("/api/discovery/explore/")
        self.assertEqual(
            response.status_code, status.HTTP_200_OK,
            response.content[:400],
        )
        return response

    def explore_ids(self, payload):
        ids = set()
        for section in ("trending", "near_you", "recommended", "recent", "diverse"):
            ids.update(row["id"] for row in payload.get(section, []))
        return ids


class DemandLifecycleRegressionTests(DiscoveryRegressionBase):
    """Scenarios 1, 5, 8 and 10 through the public/seller APIs."""

    def test_buyer_demand_reaches_feed_explore_and_location_discovery(self):
        demand = self.create_approved_demand()

        self.assertIn(demand.pk, self.feed_ids(self.seller_viewer))

        overview = self.explore_overview()
        self.assertTrue(overview.data["enabled"])
        self.assertIn(demand.pk, self.explore_ids(overview.data))

        locations = self.client.get("/api/discovery/locations/")
        self.assertEqual(locations.status_code, status.HTTP_200_OK)
        self.assertIn(
            {"name": "Lagos", "count": 1}, locations.data,
        )
        categories = self.client.get("/api/discovery/categories/")
        electronics = next(
            row for row in categories.data if row["id"] == self.category.id
        )
        self.assertEqual(electronics["count"], 1)

    def test_demand_edit_is_reflected_in_a_warm_feed_cache(self):
        demand = self.create_approved_demand(title="Old title")
        first = self.feed(self.seller_viewer)
        self.assertEqual(
            next(row for row in first.data["results"] if row["id"] == demand.pk)["title"],
            "Old title",
        )

        self.client.force_authenticate(self.buyer)
        edited = self.client.patch(
            f"/api/buyer-requests/{demand.pk}/",
            {"title": "Revised title"}, format="json",
        )
        self.assertEqual(
            edited.status_code, status.HTTP_200_OK, edited.content[:400],
        )

        # The feed caches only the ranked order, so a warm cache must still
        # serve the new text.
        second = self.feed(self.seller_viewer)
        self.assertEqual(
            next(row for row in second.data["results"] if row["id"] == demand.pk)["title"],
            "Revised title",
        )

    def test_buyer_withdrawal_removes_demand_from_warm_feed_and_explore(self):
        demand = self.create_approved_demand()
        self.assertIn(demand.pk, self.feed_ids(self.seller_viewer))
        self.assertIn(demand.pk, self.explore_ids(self.explore_overview().data))

        self.client.force_authenticate(self.buyer)
        withdrawn = self.client.delete(f"/api/buyer-requests/{demand.pk}/")
        self.assertEqual(
            withdrawn.status_code, status.HTTP_204_NO_CONTENT,
            withdrawn.content[:400],
        )

        self.assertNotIn(demand.pk, self.feed_ids(self.seller_viewer))
        self.assertNotIn(demand.pk, self.explore_ids(self.explore_overview().data))

        self.client.force_authenticate(None)
        detail = self.client.get(f"/api/buyer-requests/{demand.pk}/")
        self.assertEqual(detail.status_code, status.HTTP_404_NOT_FOUND)

    def test_private_demand_is_unreachable_through_discovery(self):
        demand = self.create_approved_demand(is_public=False)

        self.assertNotIn(demand.pk, self.feed_ids(self.seller_viewer))
        self.assertNotIn(demand.pk, self.explore_ids(self.explore_overview().data))

        self.client.force_authenticate(self.seller_viewer)
        detail = self.client.get(f"/api/buyer-requests/{demand.pk}/")
        self.assertEqual(detail.status_code, status.HTTP_404_NOT_FOUND)

        # The owner still sees it, so privacy is scoped to discovery/read,
        # not to the buyer's own workspace.
        self.client.force_authenticate(self.buyer)
        own = self.client.get(f"/api/buyer-requests/{demand.pk}/")
        self.assertEqual(own.status_code, status.HTTP_200_OK)


class OfferAcceptanceRegressionTests(DiscoveryRegressionBase, ReelMediaBase):
    """Scenarios 2 and 4–8: the existing offer flow drives every surface."""

    def setUp(self):
        super().setUp()
        # The contact-access guard locks the seller's wallet before checking
        # the access row, so the wallet must exist even though access is
        # already granted for this test.
        Wallet.objects.create(user=self.seller_offer)
        SellerContactAccess.objects.create(
            seller=self.seller_offer, amount_paid=Decimal("0.00"),
            expires_at=timezone.now() + timedelta(days=7),
        )

    def _warm_surfaces(self, demand, story_id=None, reel_id=None):
        feed = self.feed(self.seller_viewer)
        self.assertIn(demand.pk, [row["id"] for row in feed.data["results"]])

        overview = self.explore_overview()
        self.assertIn(demand.pk, self.explore_ids(overview.data))

        self.client.force_authenticate(self.seller_viewer)
        stories = self.client.get("/api/stories/", {"page_size": 50})
        self.assertEqual(
            stories.status_code, status.HTTP_200_OK, stories.content[:400],
        )
        story_ids = [row["id"] for row in stories.data["results"]]
        self.assertIn(story_id, story_ids)

        reels = self.client.get("/api/reels/", {"page_size": 50})
        self.assertEqual(
            reels.status_code, status.HTTP_200_OK, reels.content[:400],
        )
        reel_ids = [row["id"] for row in reels.data["results"]]
        self.assertIn(reel_id, reel_ids)

    def test_accepting_an_offer_deactivates_every_discovery_surface(self):
        demand = self.create_approved_demand()
        DemandMatchState.objects.update_or_create(
            demand_id=demand.pk,
            defaults={"status": DemandMatchState.Status.MATCHING, "is_active": True},
        )

        self.client.force_authenticate(self.buyer)
        story_response = self.client.post(
            "/api/stories/",
            {"demand": demand.pk, "body": "Still collecting quotes."},
            format="json",
        )
        self.assertEqual(
            story_response.status_code, status.HTTP_201_CREATED,
            story_response.content[:400],
        )
        story_id = story_response.data["id"]
        reel = _reel(self.buyer, demand=demand)

        # Scenario 2: discover the demand, then use the existing offer API.
        self.assertIn(demand.pk, self.feed_ids(self.seller_viewer))
        self.client.force_authenticate(self.seller_offer)
        offer_response = self.client.post(
            f"/api/buyer-requests/{demand.pk}/offers/",
            {"offered_price": "420.00", "message": "I can deliver", "delivery_days": 3},
            format="json",
        )
        self.assertEqual(
            offer_response.status_code, status.HTTP_201_CREATED,
            offer_response.content[:400],
        )
        offer_id = offer_response.data["id"]

        # Warm every ranked-id cache before the status changes.
        self._warm_surfaces(demand, story_id=story_id, reel_id=reel.pk)

        # Scenario 4: acceptance keeps the existing status transition.
        self.client.force_authenticate(self.buyer)
        accepted = self.client.post(f"/api/offers/{offer_id}/accept/")
        self.assertEqual(
            accepted.status_code, status.HTTP_200_OK, accepted.content[:400],
        )
        demand.refresh_from_db()
        self.assertEqual(demand.status, BuyerRequest.Status.ACCEPTED)
        order = Order.objects.get(offer_id=offer_id)
        self.assertEqual(order.total_amount, Decimal("420.00"))
        self.assertEqual(order.escrow.status, EscrowStatus.VERIFICATION_PENDING)
        self.assertEqual(
            DemandMatchState.objects.get(demand_id=demand.pk).status,
            DemandMatchState.Status.OFFER_ACCEPTED,
        )

        # Scenario 5 + 8: cached Feed and Explore honour the status change.
        self.assertNotIn(demand.pk, self.feed_ids(self.seller_viewer))
        self.assertNotIn(demand.pk, self.explore_ids(self.explore_overview().data))

        # Scenario 6: the Story stays as history but no longer advertises an
        # open opportunity.
        self.client.force_authenticate(self.seller_viewer)
        stories = self.client.get("/api/stories/", {"page_size": 50})
        story = next(
            row for row in stories.data["results"] if row["id"] == story_id
        )
        self.assertFalse(story["demand"]["is_open"])
        self.assertFalse(story["demand"]["is_available_for_offers"])
        self.assertEqual(story["demand"]["action_label"], "Demand accepted")

        # Scenario 7: the Reel leaves the ranked feed from a warm cache.
        reels = self.client.get("/api/reels/", {"page_size": 50})
        reel_ids = [row["id"] for row in reels.data["results"]]
        self.assertNotIn(reel.pk, reel_ids)


class FeatureGateIsolationTests(DiscoveryRegressionBase):
    """Scenario 11: new surfaces can be disabled without breaking the Feed."""

    def test_disabling_new_surfaces_keeps_the_feed_working(self):
        demand = self.create_approved_demand()
        DiscoveryConfig.objects.create(
            feed_enabled=True,
            explore_enabled=False,
            stories_enabled=False,
            reels_enabled=False,
        )

        feed = self.feed(self.seller_viewer)
        self.assertTrue(feed.data["feed_enabled"])
        self.assertIn(demand.pk, [row["id"] for row in feed.data["results"]])

        overview = self.explore_overview()
        self.assertFalse(overview.data["enabled"])
        self.assertEqual(self.explore_ids(overview.data), set())
        section = self.client.get("/api/discovery/explore/recent/")
        self.assertEqual(section.status_code, status.HTTP_200_OK)
        self.assertEqual(section.data["results"], [])

        self.client.force_authenticate(self.seller_viewer)
        stories = self.client.get("/api/stories/")
        self.assertEqual(stories.status_code, status.HTTP_200_OK)
        self.assertFalse(stories.data["enabled"])
        self.assertEqual(stories.data["results"], [])

        reels = self.client.get("/api/reels/")
        self.assertEqual(reels.status_code, status.HTTP_200_OK)
        self.assertFalse(reels.data["enabled"])
        self.assertEqual(reels.data["results"], [])

    def test_public_status_exposes_flags_as_booleans_only(self):
        DiscoveryConfig.objects.create(
            ranking_enabled=False,
            ranking_rollout_percent=37,
            explore_enabled=False,
            stories_enabled=False,
            reels_enabled=False,
            behavioural_personalisation_enabled=False,
            trending_demands_enabled=False,
        )

        response = self.client.get("/api/discovery/status/")

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertFalse(response.data["ranking_enabled"])
        self.assertFalse(response.data["explore_enabled"])
        self.assertFalse(response.data["stories_enabled"])
        self.assertFalse(response.data["reels_enabled"])
        self.assertFalse(response.data["behavioural_personalisation_enabled"])
        self.assertFalse(response.data["trending_demands_enabled"])
        # Rollout share, weights, visibility and moderation settings stay
        # staff-only.
        self.assertNotIn("ranking_rollout_percent", response.data)
        self.assertNotIn("feed_buyer_weights", response.data)
        self.assertNotIn("visibility_min_budget", response.data)
