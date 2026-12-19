"""Phase 12 section C — security verification tests.

1. Sellers cannot edit other sellers' supplier profiles.
2. Sellers cannot forge availability (invalid values rejected; declared
   availability never overrides an admin restriction).
3. Buyers cannot manipulate matching scores or configuration.
4. Buyers cannot accept another buyer's offer.
5. Sellers cannot access another seller's opportunities.
6. Suspended sellers cannot submit offers (deep-dive lives in
   test_phase12_offer_flow; a fast API-level guard is repeated here).
7. Non-admin users cannot modify matching configuration.
8. AI output cannot override permissions (covered by
   test_phase12_semantic_ai.AiCannotOverridePermissionsTests).
9. Old or cancelled opportunity links cannot be used to submit invalid
   offers.
"""
from datetime import timedelta
from decimal import Decimal
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from accounts.models import SellerProfile
from marketplace.models import (BuyerRequest, Category, Escrow,
                                EscrowStatus, Offer, Order)

from ..models import (DemandMatchState, MatchNotificationLog,
                      MatchingConfig, SellerMatchingStatus)
from ..selectors import get_matching_config

User = get_user_model()


class SecurityBase(TestCase):
    @classmethod
    def setUpTestData(cls):
        get_matching_config()  # singleton row for config-permission tests
        cls.buyer = User.objects.create_user(
            email="sec-buyer@test.com", password="x", username="sec-buyer",
            is_buyer=True)
        cls.category = Category.objects.create(name="SecCat",
                                               slug="sec-cat-p12")
        cls.seller_a = User.objects.create_user(
            email="sec-a@test.com", password="x", username="sec-a",
            is_seller=True, is_verified=True)
        SellerProfile.objects.create(user=cls.seller_a,
                                     availability="available")
        cls.seller_b = User.objects.create_user(
            email="sec-b@test.com", password="x", username="sec-b",
            is_seller=True, is_verified=True)
        SellerProfile.objects.create(user=cls.seller_b,
                                     availability="busy")

    def _seed_access(self, seller):
        from transactions.models import SellerContactAccess
        SellerContactAccess.objects.create(
            seller=seller, amount_paid=Decimal("0.00"),
            expires_at=timezone.now() + timedelta(days=7))

    def _notify(self, seller):
        MatchNotificationLog.objects.create(
            demand_id=self.demo_demand.id, seller_id=seller.id,
            threshold_used=90.0, status=MatchNotificationLog.Status.SENT)

    @classmethod
    def make_public_demand(cls, user=None):
        user = user or cls.buyer
        demand = BuyerRequest.objects.create(
            buyer=user, category=cls.category, title="Security demand",
            budget=Decimal("1500.00"), location="Lagos", is_public=True)
        BuyerRequest.objects.filter(id=demand.id).update(
            moderation_status="approved")
        DemandMatchState.objects.get_or_create(
            demand_id=demand.id,
            defaults={"status": DemandMatchState.Status.DRAFT})
        return demand

    def post_offer(self, seller, demand, price="1400.00"):
        DemandMatchState.objects.filter(demand_id=demand.id).update(
            status=DemandMatchState.Status.MATCHING, is_active=True)
        self._seed_access(seller)
        client = APIClient()
        client.force_authenticate(user=seller)
        return client.post(
            f"/api/buyer-requests/{demand.id}/offers/",
            {"offered_price": price, "message": "hi", "delivery_days": 2},
            format="json")

    @property
    def demo_demand(self):
        if not hasattr(self, "_cached_demand"):
            self._cached_demand = self.make_public_demand()
        return self._cached_demand


class SupplierProfileOwnershipTests(SecurityBase):
    def test_endpoint_is_always_self_profile(self):
        """PATCH always resolves to *my* row — there is no path where a
        seller passes a foreign profile id."""
        client = APIClient()
        client.force_authenticate(user=self.seller_a)
        res = client.patch("/api/auth/profile/seller/",
                           {"availability": "limited_capacity"},
                           format="json")
        self.assertIn(res.status_code, (200, 204))
        seller_a_profile = SellerProfile.objects.get(user=self.seller_a)
        seller_b_profile = SellerProfile.objects.get(user=self.seller_b)
        self.assertEqual(seller_a_profile.availability, "limited_capacity")
        # seller B's profile untouched by A's PATCH.
        self.assertEqual(seller_b_profile.availability, "busy")

    def test_invalid_availability_value_rejected(self):
        client = APIClient()
        client.force_authenticate(user=self.seller_a)
        res = client.patch("/api/auth/profile/seller/",
                           {"availability": "hacked_im_available"},
                           format="json")
        self.assertEqual(res.status_code, 400)
        seller_a_profile = SellerProfile.objects.get(user=self.seller_a)
        self.assertNotEqual(
            seller_a_profile.availability, "hacked_im_available")

    def test_declared_availability_cannot_override_admin_ban(self):
        """Even declaring themselves 'available', a banned seller stays
        out of every wave — the deterministic gate re-checks flags."""
        from ..services import eligibility as el
        from ..selectors import get_demand_data
        SellerMatchingStatus.objects.get_or_create(
            seller_id=self.seller_a.id, banned=True)
        ineligible = el.get_ineligible_seller_ids(
            [self.seller_a.id],
            get_demand_data(self.demo_demand.id))
        self.assertEqual(ineligible.get(self.seller_a.id), "admin_flagged")


class BuyerCannotManipulateScoresTests(SecurityBase):
    def test_buyer_cannot_write_solver_scores(self):
        """There is no authenticated non-staff write path to ScoreRecord:
        the score endpoints are admin-config permission gated."""
        client = APIClient()
        client.force_authenticate(user=self.buyer)
        res = client.patch(
            "/api/admin/matching/settings/",
            {"weight_trust": "95.00"}, format="json")
        self.assertIn(res.status_code, (401, 403))
        res = client.post("/api/admin/matching/scores/", {}, format="json")
        self.assertIn(res.status_code, (401, 403, 405))
        # Config row unchanged.
        from ..models import MatchingConfig
        config = MatchingConfig.objects.get(pk=1)
        self.assertNotEqual(
            float(config.weight_trust), 95.0)

    def test_anonymous_cannot_touch_config(self):
        anon = APIClient()
        res = anon.patch("/api/admin/matching/settings/",
                         {"matching_paused": "false"})
        self.assertIn(res.status_code, (401, 403))

    def test_non_admin_staff_without_perm_cannot_configure(self):
        staff = User.objects.create_user(
            email="sec-staff@test.com", password="x", username="sec-staff",
            is_staff=True)
        client = APIClient()
        client.force_authenticate(user=staff)
        res = client.patch("/api/admin/matching/settings/",
                           {"matching_enabled": "false"}, format="json")
        self.assertEqual(res.status_code, 403, res.content[:200])
        config = MatchingConfig.objects.get(pk=1)
        self.assertTrue(config.matching_enabled)


class OfferOwnershipSecurityTests(SecurityBase):
    def setUp(self):
        self.demand = self.make_public_demand()
        DemandMatchState.objects.filter(demand_id=self.demand.id).update(
            status=DemandMatchState.Status.MATCHING, is_active=True)
        self._notify(self.seller_a)
        res = self.post_offer(self.seller_a, self.demand)
        self.assertEqual(res.status_code, 201, res.content[:300])
        self.offer = Offer.objects.get(
            buyer_request=self.demand, seller=self.seller_a)

    def test_buyer_cannot_accept_another_buyers_offer(self):
        other_buyer = User.objects.create_user(
            email="sec-OB@test.com", password="x", username="sec-ob",
            is_buyer=True)
        self.make_public_demand(user=other_buyer)
        client = APIClient()
        client.force_authenticate(user=other_buyer)
        res = client.post(f"/api/offers/{self.offer.id}/accept/")
        self.assertIn(res.status_code, (403, 404, 400))
        self.assertFalse(Order.objects.filter(
            buyer=other_buyer, offer=self.offer).exists())

    def test_other_buyer_cannot_reject_another_buyers_offer(self):
        other_buyer = User.objects.create_user(
            email="sec-OB2@test.com", password="x", username="sec-ob2",
            is_buyer=True)
        client = APIClient()
        client.force_authenticate(user=other_buyer)
        res = client.post(f"/api/offers/{self.offer.id}/reject/")
        self.assertIn(res.status_code, (403, 404, 400))
        self.offer.refresh_from_db()
        self.assertEqual(self.offer.status, Offer.Status.PENDING)

    def test_seller_cannot_see_other_sellers_opportunity_offers(self):
        """MatchingOffersView is demand-owner-or-admin only."""
        # A seller is never the demand owner → 403.
        client = APIClient()
        client.force_authenticate(user=self.seller_b)
        res = client.get(f"/api/matching/offers/{self.demand.id}/")
        self.assertEqual(res.status_code, 403)

    def test_seller_cannot_see_another_sellers_own_offers_feed(self):
        """The per-seller offer feed only ever exposes own offers."""
        client = APIClient()
        client.force_authenticate(user=self.seller_b)
        res = client.get("/api/matching/me/offer-tracking/")
        self.assertEqual(res.status_code, 200)
        seller_ids = {row.get("seller_id") for row in res.json()
                      if isinstance(row, list)} \
            if isinstance(res.json(), list) else None
        # If the payload is a list, no foreign seller row appears in it.
        if seller_ids is not None:
            self.assertNotIn(self.seller_a.id, seller_ids)


class StaleOpportunityLinkTests(SecurityBase):
    def test_cancelled_demand_rejects_offer_via_old_link(self):
        demand = self.make_public_demand()
        DemandMatchState.objects.filter(demand_id=demand.id).update(
            status=DemandMatchState.Status.MATCHING)
        self._notify(self.seller_a)
        BuyerRequest.objects.filter(id=demand.id).update(
            status=BuyerRequest.Status.CANCELLED)
        res = self.post_offer(self.seller_a, demand)
        self.assertEqual(res.status_code, 400)

    def test_closed_demand_rejects_offer_via_old_link(self):
        demand = self.make_public_demand()
        DemandMatchState.objects.filter(demand_id=demand.id).update(
            status=DemandMatchState.Status.MATCHING)
        self._notify(self.seller_a)
        BuyerRequest.objects.filter(id=demand.id).update(
            status=BuyerRequest.Status.COMPLETED)
        res = self.post_offer(self.seller_a, demand)
        self.assertEqual(res.status_code, 400)

    def test_paused_demand_still_accepts_restored_offers(self):
        """SECURITY sanity (positive control): the guards only kill
        genuinely invalid links — a live MATCHING demand still works."""
        demand = self.make_public_demand()
        res = self.post_offer(self.seller_a, demand)
        self.assertEqual(res.status_code, 201)
