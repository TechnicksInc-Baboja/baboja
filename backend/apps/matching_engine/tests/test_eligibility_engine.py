"""Phase 4: seller eligibility engine tests.

Covers every deterministic gate; the AI/semantic scorer is never involved.
Key acceptance criterion verified here: an ineligible seller receives no
matching notification and cannot submit an offer through a matching
opportunity even when an old notification or cached score exists.
"""
from datetime import timedelta
from decimal import Decimal
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from accounts.models import SellerProfile, SellerCategoryCapacity, UserBlock
from marketplace.models import BuyerRequest, Category, Offer

from ..models import (DemandMatchState, MatchNotificationLog, MatchingConfig,
                      NotificationWaveLog, ScoreRecord, SellerMatchingStatus)
from ..selectors import get_demand_data, get_eligible_seller_ids
from ..services import eligibility as el

User = get_user_model()


class EligibilityEngineBase(TestCase):
    """A buyer with one live demand (approved, public, matching) and
    helpers to create verified candidate sellers with history."""

    @classmethod
    def setUpTestData(cls):
        cls.buyer = User.objects.create_user(
            email="el-buyer@test.com", password="x", username="el-buyer",
            is_buyer=True)
        cls.category = Category.objects.create(name="Cat E", slug="cat-e")
        cls.demand = BuyerRequest.objects.create(
            buyer=cls.buyer, category=cls.category, title="Main demand",
            budget=Decimal("1000.00"), quantity=10, location="Lagos",
        )
        DemandMatchState.objects.get_or_create(
            demand_id=cls.demand.id,
            defaults={"status": DemandMatchState.Status.DRAFT},
        )
        BuyerRequest.objects.filter(id=cls.demand.id).update(
            moderation_status="approved")
        DemandMatchState.objects.filter(demand_id=cls.demand.id).update(
            status=DemandMatchState.Status.MATCHING, is_active=True)

    @classmethod
    def make_seller(cls, name, verified=True, offer=True, price="50.00"):
        user = User.objects.create_user(
            email=f"{name}@test.com", password="x", username=name,
            is_seller=True, is_verified=verified)
        SellerProfile.objects.create(user=user)
        if offer:
            Offer.objects.create(
                buyer_request=cls.demand, seller=user,
                offered_price=Decimal(price), message="can do",
                delivery_days=2)
        return user

    def demand_data(self, **overrides):
        data = get_demand_data(self.demand.id)
        data.update(overrides)
        return data


class MandatoryExclusionTests(EligibilityEngineBase):

    def eligible(self, *sellers):
        ids = set(get_eligible_seller_ids(self.demand_data()))
        return ids

    def test_account_banned_seller_excluded(self):
        seller = self.make_seller("acc-ban")
        User.objects.filter(id=seller.id).update(account_status="banned")
        seller_ids = self.eligible()
        self.assertNotIn(seller.id, seller_ids)

    def test_account_suspended_seller_excluded(self):
        seller = self.make_seller("acc-susp")
        User.objects.filter(id=seller.id).update(
            account_status="suspended", suspended_until=timezone.now() + timedelta(days=3))
        self.assertNotIn(seller.id, self.eligible())

    def test_expired_suspension_sale_reactivates_seller(self):
        """A suspension whose suspended_until passed is cleared, matching
        the accounts app behaviour."""
        seller = self.make_seller("acc-old-susp")
        User.objects.filter(id=seller.id).update(
            account_status="suspended",
            suspended_until=timezone.now() - timedelta(days=1))
        self.assertIn(seller.id, self.eligible())

    def test_deactivated_seller_excluded(self):
        seller = self.make_seller("acc-dead")
        User.objects.filter(id=seller.id).update(is_active=False)
        self.assertNotIn(seller.id, self.eligible())

    def test_unverified_seller_never_eligible(self):
        seller = self.make_seller("acc-unver", verified=False)
        self.assertNotIn(seller.id, self.eligible())

    def test_admin_matching_flags_excluded_and_whitelist_exempts(self):
        seller = self.make_seller("adm-flags")
        SellerMatchingStatus.objects.create(
            seller_id=seller.id, suspended=True, banned=True,
            under_investigation=True)
        self.assertNotIn(seller.id, self.eligible())

        SellerMatchingStatus.objects.filter(seller_id=seller.id).update(
            whitelisted=True)
        self.assertIn(seller.id, self.eligible())

    def test_under_investigation_excluded(self):
        seller = self.make_seller("adm-invest")
        SellerMatchingStatus.objects.create(
            seller_id=seller.id, under_investigation=True)
        self.assertNotIn(seller.id, self.eligible())

    def test_category_not_authorised_excluded_even_if_whitelisted(self):
        seller = self.make_seller("adm-cat")
        status = SellerMatchingStatus.objects.create(
            seller_id=seller.id, whitelisted=True)
        status.blocked_categories.add(self.category)
        self.assertNotIn(seller.id, self.eligible())

    def test_disabled_category_excludes_everyone(self):
        verified = self.make_seller("cat-off-a")
        self.make_seller("cat-off-b")
        Category.objects.filter(id=self.category.id).update(is_active=False)
        self.assertEqual(self.eligible(), set())
        Category.objects.filter(id=self.category.id).update(is_active=True)
        self.assertIn(verified.id, self.eligible())

    def test_buyer_blocks_seller_matching_excluded(self):
        seller = self.make_seller("blk-buyer")
        UserBlock.objects.create(blocker=self.buyer, blocked=seller)
        self.assertNotIn(seller.id, self.eligible())

    def test_seller_blocked_buyer_matching_excluded(self):
        seller = self.make_seller("blk-seller")
        UserBlock.objects.create(blocker=seller, blocked=self.buyer)
        self.assertNotIn(seller.id, self.eligible())

    def test_subscription_rule_off_by_default(self):
        """Without the platform switch, expired/no subscription keeps the
        seller eligible (open marketplace preserved)."""
        seller = self.make_seller("sub-off")
        self.assertIn(seller.id, self.eligible())

    def test_subscription_rule_enforced_when_enabled(self):
        seller = self.make_seller("sub-on")
        MatchingConfig.objects.update_or_create(
            pk=1, defaults={"require_active_subscription": True})
        try:
            # No active subscription → not eligible.
            self.assertNotIn(seller.id, self.eligible())
            # Active, unexpired subscription → eligible again.
            from subscriptions.models import SellerSubscription
            from subscriptions.models import SubscriptionPlan
            plan = SubscriptionPlan.objects.create(
                name="Pro", slug=f"pro-{seller.id}", price=Decimal("10.00"),
                duration_days=30)
            SellerSubscription.objects.create(
                seller=seller, plan=plan,
                start_date=timezone.now() - timedelta(days=1),
                end_date=timezone.now() + timedelta(days=29),
                status=SellerSubscription.Status.ACTIVE)
            self.assertIn(seller.id, self.eligible())
            # A stale ACTIVE row whose end_date has passed is not active.
            SellerSubscription.objects.filter(seller=seller).update(
                end_date=timezone.now() - timedelta(days=1))
            self.assertNotIn(seller.id, self.eligible())
        finally:
            MatchingConfig.objects.update_or_create(
                pk=1, defaults={"require_active_subscription": False})


class DemandEligibilityTests(EligibilityEngineBase):

    def test_live_matching_demand_is_matchable(self):
        ok, reason = el.is_demand_matchable(self.demand_data())
        self.assertTrue(ok, reason)
        self.assertIsNone(reason)

    def test_unapproved_demand_not_matchable(self):
        data = self.demand_data(moderation_status="pending_review")
        ok, reason = el.is_demand_matchable(data)
        self.assertFalse(ok)
        self.assertEqual(reason, "demand_not_approved")

    def test_hidden_or_rejected_moderation_not_matchable(self):
        for hidden in ("hidden", "rejected", "flagged"):
            data = self.demand_data(moderation_status=hidden)
            ok, reason = el.is_demand_matchable(data)
            self.assertFalse(ok, hidden)

    def test_unpublished_demand_not_matchable(self):
        data = self.demand_data(is_public=False)
        ok, reason = el.is_demand_matchable(data)
        self.assertFalse(ok)
        self.assertEqual(reason, "demand_not_published")

    def test_closed_or_cancelled_demand_not_matchable(self):
        for status in ("matched", "accepted", "completed", "cancelled"):
            data = self.demand_data(status=status)
            ok, reason = el.is_demand_matchable(data)
            self.assertFalse(ok, status)

    def test_non_matching_state_not_matchable(self):
        """Negotiating / offer_accepted / completed / cancelled states all
        mean the demand is no longer looking for sellers — one definition."""
        for state in ("negotiating", "offer_accepted", "completed",
                      "cancelled", "paused", "draft"):
            data = self.demand_data()
            ok, reason = el.is_demand_matchable(data, state_status=state)
            self.assertFalse(ok, state)
            self.assertTrue(reason.startswith("demand_state_"), state)

    def test_banned_buyer_demand_not_matchable(self):
        User.objects.filter(id=self.buyer.id).update(account_status="banned")
        try:
            ok, reason = el.is_demand_matchable(self.demand_data())
            self.assertFalse(ok)
            self.assertIn("buyer_", reason)
        finally:
            User.objects.filter(id=self.buyer.id).update(account_status="active")

    def test_missing_demand_not_matchable(self):
        ok, reason = el.is_demand_matchable(None)
        self.assertFalse(ok)


class CategoryEligibilityTests(EligibilityEngineBase):
    """C: declared supply qualifies; the hard category gate cannot be
    crossed by semantics."""

    def test_specialisation_declared_seller_included_without_history(self):
        seller = self.make_seller("spec-only", offer=False)
        profile = SellerProfile.objects.get(user=seller)
        profile.specializations.add(self.category)
        self.assertIn(seller.id, get_eligible_seller_ids(self.demand_data()))

    def test_secondary_category_declared_seller_included(self):
        seller = self.make_seller("sec-only", offer=False)
        profile = SellerProfile.objects.get(user=seller)
        profile.secondary_categories.add(self.category)
        self.assertIn(seller.id, get_eligible_seller_ids(self.demand_data()))

    def test_capacity_row_declared_seller_included(self):
        seller = self.make_seller("cap-row", offer=False)
        SellerCategoryCapacity.objects.create(
            seller_profile=SellerProfile.objects.get(user=seller),
            category=self.category, max_supply_qty=10)
        self.assertIn(seller.id, get_eligible_seller_ids(self.demand_data()))

    def test_no_history_and_no_declared_supply_is_not_candidate(self):
        seller = self.make_seller("outsider", offer=False)
        other = Category.objects.create(name="Other Cat", slug="other-cat")
        profile = SellerProfile.objects.get(user=seller)
        profile.specializations.add(other)
        self.assertNotIn(seller.id, get_eligible_seller_ids(self.demand_data()))


class GeoEligibilityTests(EligibilityEngineBase):

    def test_nationwide_seller_covers_any_destination(self):
        seller = self.make_seller("geo-nat", offer=False)
        SellerProfile.objects.filter(user=seller).update(
            supports_nationwide=True)
        result = el.get_geo_ineligible_seller_ids(
            [seller.id], self.demand_data(delivery_destination="Lagos"))
        self.assertNotIn(seller.id, result)

    def test_state_served_covers_destination_token(self):
        seller = self.make_seller("geo-state", offer=False)
        SellerProfile.objects.filter(user=seller).update(
            states_served="Lagos, Ogun", cities_served="Lekki")
        result = el.get_geo_ineligible_seller_ids(
            [seller.id],
            self.demand_data(delivery_destination="Victoria Island, Lagos"))
        self.assertNotIn(seller.id, result)

    def test_non_covering_declared_scope_excludes(self):
        seller = self.make_seller("geo-abj", offer=False)
        SellerProfile.objects.filter(user=seller).update(
            states_served="Abuja", supports_nationwide=False)
        result = el.get_geo_ineligible_seller_ids(
            [seller.id], self.demand_data(delivery_destination="Lagos"))
        self.assertIn(seller.id, result)

    def test_city_served_covers_exact_destination(self):
        seller = self.make_seller("geo-city", offer=False)
        SellerProfile.objects.filter(user=seller).update(
            cities_served="Lagos Mainland")
        profile = SellerProfile.objects.get(user=seller)
        self.assertTrue(el._seller_covers_destination(profile, "Lagos Mainland"))

    def test_no_declared_scope_never_excluded(self):
        """Without any declared coverage the engine cannot prove the
        seller can't deliver — they stay eligible (no guessing)."""
        seller = self.make_seller("geo-none", offer=False)
        result = el.get_geo_ineligible_seller_ids(
            [seller.id], self.demand_data(delivery_destination="Lagos"))
        self.assertNotIn(seller.id, result)

    def test_unspecified_destination_runs_no_check(self):
        seller = self.make_seller("geo-blank")
        SellerProfile.objects.filter(user=seller).update(states_served="Abuja")
        result = el.get_geo_ineligible_seller_ids(
            [seller.id], self.demand_data(delivery_destination="", location=""))
        self.assertEqual(result, {})


class CapacityEligibilityTests(EligibilityEngineBase):
    """E: over-capacity sellers are excluded by default and only ever
    admitted when the BUYER explicitly permits partial fulfilment."""

    def _seller_with_capacity(self, name, **row):
        seller = self.make_seller(name)
        SellerCategoryCapacity.objects.create(
            seller_profile=SellerProfile.objects.get(user=seller),
            category=self.category, **row)
        return seller

    def _set_buyer_partial(self, allowed):
        BuyerRequest.objects.filter(id=self.demand.id).update(
            allows_partial_fulfilment=allowed)

    def test_over_capacity_excluded_by_default(self):
        # quantity is 10; seller can supply 6 and nobody permits partials.
        seller = self._seller_with_capacity(
            "cap-over", min_order_qty=1, max_supply_qty=6)
        self._set_buyer_partial(None)
        self.assertNotIn(seller.id, get_eligible_seller_ids(self.demand_data()))

    def test_over_capacity_kept_only_when_buyer_permits_partials(self):
        seller = self._seller_with_capacity(
            "cap-part", min_order_qty=1, max_supply_qty=6,
            supports_partial_fulfilment=True)
        # Buyer permission off → excluded...
        self._set_buyer_partial(False)
        self.assertNotIn(seller.id, get_eligible_seller_ids(self.demand_data()))
        # ...buyer explicitly permits → included.
        self._set_buyer_partial(True)
        self.assertIn(seller.id, get_eligible_seller_ids(self.demand_data()))

    def test_seller_partial_alone_is_not_enough(self):
        """The seller alone declaring partial support is NOT the buyer's
        permission — capacity must never be misrepresented."""
        seller = self._seller_with_capacity(
            "cap-onlysel", min_order_qty=1, max_supply_qty=6,
            supports_partial_fulfilment=True)
        self._set_buyer_partial(None)
        self.assertNotIn(seller.id, get_eligible_seller_ids(self.demand_data()))

    def test_zero_available_qty_never_notified(self):
        seller = self._seller_with_capacity(
            "cap-zero", min_order_qty=1, max_supply_qty=50,
            available_qty=0, supports_partial_fulfilment=True)
        self._set_buyer_partial(True)
        self.assertNotIn(seller.id, get_eligible_seller_ids(self.demand_data()))


class BudgetEligibilityTests(EligibilityEngineBase):
    """F: verified completed-order pricing only; unknown pricing never
    excludes; tolerance is configurable."""

    def completed_order(self, seller, price, demand_qty=1):
        hist_demand = BuyerRequest.objects.create(
            buyer=self.buyer, category=self.category,
            title=f"hist-{seller.id}-{price}",
            budget=Decimal("100.00"), quantity=demand_qty,
            location="Lagos")
        offer = Offer.objects.create(
            buyer_request=hist_demand, seller=seller,
            offered_price=Decimal(price), message="done", delivery_days=1)
        from marketplace.models import Order
        Order.objects.create(buyer=self.buyer, seller=seller, offer=offer,
                             buyer_request=hist_demand, status="completed")

    def _tolerance(self, percent):
        MatchingConfig.objects.update_or_create(
            pk=1, defaults={"budget_tolerance_percent": Decimal(percent)})
        self.addCleanup(MatchingConfig.objects.update_or_create,
                        pk=1, defaults={"budget_tolerance_percent": Decimal("10.00")})

    def test_seller_without_pricing_history_never_excluded(self):
        seller = self.make_seller("bud-none")
        ineligible = el.get_budget_ineligible_seller_ids(
            [seller.id], self.demand_data())
        self.assertNotIn(seller.id, ineligible)
        self.assertIn(seller.id, get_eligible_seller_ids(self.demand_data()))

    def test_over_budget_completed_median_excluded(self):
        seller = self.make_seller("bud-over")
        # Completed at 2500 total on a qty-1 demand → unit price 2500,
        # far above budget 1000/10 scaled unit allowance (110).
        self.completed_order(seller, "2500.00")
        result = el.get_budget_ineligible_seller_ids(
            [seller.id], self.demand_data())
        self.assertIn(seller.id, result)
        self.assertNotIn(seller.id, get_eligible_seller_ids(self.demand_data()))

    def test_within_budget_seller_included(self):
        seller = self.make_seller("bud-in")
        self.completed_order(seller, "90.00")   # 90 ≤ 110 allowance
        self.assertIn(seller.id, get_eligible_seller_ids(self.demand_data()))

    def test_budget_tolerance_is_configurable(self):
        seller = self.make_seller("bud-tol")
        self.completed_order(seller, "150.00")  # 150 ≤ 200 when tolerance=100
        result = el.get_budget_ineligible_seller_ids(
            [seller.id], self.demand_data())
        self.assertIn(seller.id, result)
        self._tolerance("100.00")
        result = el.get_budget_ineligible_seller_ids(
            [seller.id], self.demand_data())
        self.assertNotIn(seller.id, result)


class CombinedGateTests(EligibilityEngineBase):

    def test_combined_reason_map(self):
        banned = self.make_seller("comb-banned")
        busy = self.make_seller("comb-busy")
        geo = self.make_seller("comb-geo", offer=False)
        SellerProfile.objects.filter(user=geo).update(states_served="Abuja")
        User.objects.filter(id=banned.id).update(account_status="banned")
        SellerProfile.objects.filter(user=busy).update(
            availability=SellerProfile.Availability.BUSY)

        reasons = el.get_ineligible_seller_ids(
            [banned.id, busy.id, geo.id], self.demand_data())
        self.assertEqual(reasons.get(banned.id), "seller_banned")
        self.assertEqual(reasons.get(busy.id), "availability_or_capacity")
        self.assertEqual(reasons.get(geo.id), "no_delivery_coverage")


class WaveDispatchEligibilityTests(EligibilityEngineBase):
    """Acceptance: an ineligible seller cannot receive a matching
    notification even if a cached score exists."""

    @classmethod
    def setUpTestData(cls):
        super().setUpTestData()
        cls.seller = cls.make_seller("wave-seller")

    def _seed_score_and_wave(self):
        from ..services.matcher import Matcher
        from ..models import NotificationWave
        from django.utils import timezone
        ScoreRecord.objects.get_or_create(
            demand_id=self.demand.id, seller_id=self.seller.id,
            defaults={"buyer_id": self.buyer.id,
                      "total_score": Decimal("95.00")})
        with patch.object(Matcher, "__init__", lambda self: None):
            engine = Matcher()
        from ..selectors import get_matching_config
        engine.config = get_matching_config()
        engine._schedule_threshold_waves(self.demand.id, 0.9)
        wave = NotificationWave.objects.get(
            demand_id=self.demand.id, wave_number=1)
        # Each test starts the wave fresh, whatever previous tests did.
        wave.scheduled_at = timezone.now()
        wave.status = NotificationWave.Status.PENDING
        wave.save(update_fields=("scheduled_at", "status"))
        return wave

    def test_seller_block_added_after_scoring_not_notified(self):
        wave = self._seed_score_and_wave()
        UserBlock.objects.create(blocker=self.buyer, blocked=self.seller)
        try:
            from ..services.matcher import Matcher
            from ..selectors import get_matching_config
            with patch.object(Matcher, "__init__", lambda self: None):
                engine = Matcher()
            engine.config = get_matching_config()
            engine.send_wave(wave.id)
            self.assertFalse(NotificationWaveLog.objects.filter(
                seller_id=self.seller.id).exists())
        finally:
            UserBlock.objects.filter(blocker=self.buyer,
                                     blocked=self.seller).delete()

    def test_category_disabled_after_scoring_cancels_wave(self):
        wave = self._seed_score_and_wave()
        Category.objects.filter(id=self.category.id).update(is_active=False)
        try:
            from ..services.matcher import Matcher
            from ..models import NotificationWave
            from ..selectors import get_matching_config
            with patch.object(Matcher, "__init__", lambda self: None):
                engine = Matcher()
            engine.config = get_matching_config()
            engine.send_wave(wave.id)
            wave.refresh_from_db()
            self.assertEqual(
                wave.status, NotificationWave.Status.CANCELLED)
            self.assertFalse(NotificationWaveLog.objects.filter(
                seller_id=self.seller.id).exists())
        finally:
            Category.objects.filter(id=self.category.id).update(is_active=True)


class OfferOpportunityGuardTests(EligibilityEngineBase):
    """Acceptance: an ineligible seller cannot submit an offer through a
    matching opportunity, even if an old notification or cached match
    exists. All decisions are server-side."""

    @classmethod
    def setUpTestData(cls):
        super().setUpTestData()

    def setUp(self):
        # Offers pause matching (NEGOTIATING); each test re-arms MATCHING
        # so the shared fixture demand is always "actively looking".
        DemandMatchState.objects.filter(demand_id=self.demand.id).update(
            status=DemandMatchState.Status.MATCHING, is_active=True)

    def tearDown(self):
        DemandMatchState.objects.filter(demand_id=self.demand.id).update(
            status=DemandMatchState.Status.MATCHING, is_active=True)
        Offer.objects.filter(buyer_request=self.demand).delete()

    def _access(self, seller):
        from transactions.models import SellerContactAccess
        SellerContactAccess.objects.create(
            seller=seller,
            amount_paid=Decimal("0.00"),
            expires_at=timezone.now() + timedelta(days=7))
        return APIClient()

    def _offer_payload(self):
        return {
            "offered_price": "500.00",
            "message": "I can do this",
            "delivery_days": 3,
        }

    def _post_offer(self, seller):
        client = self._access(seller)
        client.force_authenticate(user=seller)
        return client.post(
            f"/api/buyer-requests/{self.demand.id}/offers/",
            self._offer_payload(), format="json")

    def _notify(self, seller):
        MatchNotificationLog.objects.create(
            demand_id=self.demand.id, seller_id=seller.id,
            threshold_used=90.0, status=MatchNotificationLog.Status.SENT)

    def test_notified_then_banned_seller_cannot_offer(self):
        # offer=False: the guard tests POST offers via the API, and the
        # seeded pending offer would hit the duplicate-offer validation
        # (400) before the guard's decision is reachable.
        seller = self.make_seller("guard-ban", offer=False)
        self._notify(seller)
        User.objects.filter(id=seller.id).update(account_status="banned")
        response = self._post_offer(seller)
        self.assertEqual(response.status_code, 403)

    def test_stale_cached_match_loses_power_when_seller_turns_busy(self):
        seller = self.make_seller("guard-busy", offer=False)
        self._notify(seller)
        SellerProfile.objects.filter(user=seller).update(
            availability=SellerProfile.Availability.BUSY)
        response = self._post_offer(seller)
        self.assertEqual(response.status_code, 403)
        self.assertFalse(Offer.objects.filter(
            buyer_request=self.demand, seller=seller).exists())

    def test_block_after_notification_blocks_offering(self):
        seller = self.make_seller("guard-block", offer=False)
        self._notify(seller)
        UserBlock.objects.create(blocker=self.buyer, blocked=seller)
        response = self._post_offer(seller)
        self.assertEqual(response.status_code, 403)

    def test_category_blocked_seller_cannot_offer_even_without_notification(self):
        seller = self.make_seller("guard-cat", offer=False)
        status = SellerMatchingStatus.objects.create(seller_id=seller.id)
        status.blocked_categories.add(self.category)
        response = self._post_offer(seller)
        self.assertEqual(response.status_code, 403)

    def test_negotiating_demand_rejects_offers(self):
        seller = self.make_seller("guard-nego")
        DemandMatchState.objects.filter(demand_id=self.demand.id).update(
            status=DemandMatchState.Status.NEGOTIATING)
        try:
            response = self._post_offer(seller)
            self.assertEqual(response.status_code, 400)
        finally:
            DemandMatchState.objects.filter(demand_id=self.demand.id).update(
                status=DemandMatchState.Status.MATCHING)

    def test_hidden_moderation_rejects_offers(self):
        seller = self.make_seller("guard-hidden")
        BuyerRequest.objects.filter(id=self.demand.id).update(
            moderation_status="hidden")
        try:
            response = self._post_offer(seller)
            self.assertEqual(response.status_code, 400)
        finally:
            BuyerRequest.objects.filter(id=self.demand.id).update(
                moderation_status="approved")

    def test_eligible_notified_seller_can_still_offer(self):
        """The reverse case: eligibility intact → the notification is
        still worth something."""
        seller = self.make_seller("guard-ok", offer=False)
        self._notify(seller)
        response = self._post_offer(seller)
        self.assertEqual(response.status_code, 201)
        self.assertTrue(Offer.objects.filter(
            buyer_request=self.demand, seller=seller).exists())

    def test_open_marketplace_seller_without_notification_unaffected(self):
        """A fresh seller from the All Demands page (no matching
        notification) is not subject to the matching-path re-check."""
        seller = self.make_seller("guard-open", offer=False)
        response = self._post_offer(seller)
        self.assertEqual(response.status_code, 201)
