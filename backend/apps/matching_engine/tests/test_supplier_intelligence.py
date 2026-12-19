"""Phase 2 supplier-intelligence tests: availability states, fulfilment
capacity gates, dispatch-time re-checks and completed-only historical
pricing.
"""
from decimal import Decimal

from django.contrib.auth import get_user_model
from django.test import TestCase

from accounts.models import (SellerCategoryCapacity, SellerProfile)
from marketplace.models import BuyerRequest, Category, Offer, Order

from ..models import (DemandMatchState, MatchNotificationLog,
                      NotificationWave, NotificationWaveLog, ScoreRecord,
                      SellerMatchingStatus)
from ..selectors import (get_demand_data, get_eligible_seller_ids,
                         get_matching_config, get_seller_historical_pricing)
from ..services.matcher import Matcher

User = get_user_model()


class SupplierIntelligenceBase(TestCase):
    """Two sellers, both with a pending offer in the same category as the
    demand — so both are candidate pool members purely on history."""

    @classmethod
    def setUpTestData(cls):
        cls.buyer = User.objects.create_user(
            email="buyer@test.com", password="x", username="buyer", is_buyer=True)
        cls.buyer2 = User.objects.create_user(
            email="buyer2@test.com", password="x", username="buyer2", is_buyer=True)
        cls.category = Category.objects.create(name="Cat X", slug="cat-x")
        cls.demand = BuyerRequest.objects.create(
            buyer=cls.buyer, category=cls.category, title="Main demand",
            budget=Decimal("500.00"), quantity=5, location="Lagos",
            allows_partial_fulfilment=True,
        )
        DemandMatchState.objects.get_or_create(
            demand_id=cls.demand.id,
            defaults={"status": DemandMatchState.Status.DRAFT},
        )
        # Wave-dispatch tests arm pending waves directly; the demand must
        # satisfy the Phase 4 demand gate (approved moderation). Updated
        # via queryset so the approval signal does not fire here.
        BuyerRequest.objects.filter(id=cls.demand.id).update(
            moderation_status="approved")
        cls.seller_a = cls._make_seller_with_offer("seller-a", "50.00")
        cls.seller_b = cls._make_seller_with_offer("seller-b", "60.00")

    @classmethod
    def _make_seller_with_offer(cls, name, price, demand=None, status=None):
        user = User.objects.create_user(
            email=f"{name}@test.com", password="x", username=name,
            is_seller=True, is_verified=True)
        SellerProfile.objects.create(user=user)
        Offer.objects.create(
            buyer_request=demand or cls.demand, seller=user,
            offered_price=Decimal(price), message="can do", delivery_days=2,
            **({"status": status} if status else {}),
        )
        return user

    def demand_data(self, demand=None):
        data = get_demand_data((demand or self.demand).id)
        self.assertIsNotNone(data)
        return data

    def eligible_ids(self, demand=None):
        return set(get_eligible_seller_ids(self.demand_data(demand)))

    def completed_order(self, seller, price, quantity=1, status="completed"):
        """A completed transaction for historical-pricing tests."""
        demand = BuyerRequest.objects.create(
            buyer=self.buyer2, category=self.category, title=f"Hist {seller.id}-{price}",
            budget=Decimal("100.00"), quantity=quantity, location="Lagos")
        offer = Offer.objects.create(
            buyer_request=demand, seller=seller, offered_price=Decimal(price),
            message="done", delivery_days=1)
        return Order.objects.create(
            buyer=self.buyer2, seller=seller, offer=offer,
            buyer_request=demand, status=status)


class GetDemandDataTests(SupplierIntelligenceBase):
    def test_demand_data_includes_quantity(self):
        data = self.demand_data()
        self.assertEqual(data["quantity"], 5)


class AvailabilityEligibilityTests(SupplierIntelligenceBase):
    """Seller-declared availability values gate eligibility deterministically."""

    def _set_availability(self, seller, value):
        SellerProfile.objects.filter(user=seller).update(availability=value)

    def test_all_sellers_available_by_default(self):
        eligible = self.eligible_ids()
        self.assertIn(self.seller_a.id, eligible)
        self.assertIn(self.seller_b.id, eligible)

    def test_unavailable_seller_excluded(self):
        self._set_availability(self.seller_a, SellerProfile.Availability.UNAVAILABLE)
        self.assertNotIn(self.seller_a.id, self.eligible_ids())
        self.assertIn(self.seller_b.id, self.eligible_ids())

    def test_busy_seller_excluded(self):
        self._set_availability(self.seller_a, SellerProfile.Availability.BUSY)
        self.assertNotIn(self.seller_a.id, self.eligible_ids())

    def test_limited_capacity_with_fitting_demand_included(self):
        self._set_availability(self.seller_a, SellerProfile.Availability.LIMITED_CAPACITY)
        SellerProfile.objects.filter(user=self.seller_a).update(
            max_concurrent_orders=2)
        self.assertIn(self.seller_a.id, self.eligible_ids())

    def test_limited_capacity_with_active_workload_excluded(self):
        """A LIMITED_CAPACITY seller whose only declared order slot is
        occupied receives nothing new."""
        self._set_availability(self.seller_a, SellerProfile.Availability.LIMITED_CAPACITY)
        SellerProfile.objects.filter(user=self.seller_a).update(
            max_concurrent_orders=1)
        Order.objects.create(
            buyer=self.buyer, seller=self.seller_a,
            offer=Offer.objects.get(seller=self.seller_a, buyer_request=self.demand),
            buyer_request=self.demand, status="processing")
        self.assertNotIn(self.seller_a.id, self.eligible_ids())

    def test_limited_capacity_frees_up_includes_again(self):
        profile = SellerProfile.objects.get(user=self.seller_a)
        profile.max_concurrent_orders = 1
        profile.availability = SellerProfile.Availability.LIMITED_CAPACITY
        profile.save(update_fields=("max_concurrent_orders", "availability"))
        Order.objects.create(
            buyer=self.buyer, seller=self.seller_a,
            offer=Offer.objects.get(seller=self.seller_a, buyer_request=self.demand),
            buyer_request=self.demand, status="processing")
        self.assertNotIn(self.seller_a.id, self.eligible_ids())
        # Workload closes → the seller becomes matchable again.
        Order.objects.update(status="completed")
        self.assertIn(self.seller_a.id, self.eligible_ids())

    def test_limited_capacity_without_declared_cap_degrades_to_available(self):
        """A no-data LIMITED_CAPACITY can't be verified; seller is not
        blocked on guesses."""
        self._set_availability(self.seller_a, SellerProfile.Availability.LIMITED_CAPACITY)
        self.assertIn(self.seller_a.id, self.eligible_ids())

    def test_no_auto_busy_without_declared_cap(self):
        """Active orders alone never auto-block a seller who declared no cap
        (unreliable data rule)."""
        Order.objects.create(
            buyer=self.buyer, seller=self.seller_a,
            offer=Offer.objects.get(seller=self.seller_a, buyer_request=self.demand),
            buyer_request=self.demand, status="processing")
        self.assertIn(self.seller_a.id, self.eligible_ids())

    def test_auto_busy_with_declared_saturated_cap(self):
        SellerProfile.objects.filter(user=self.seller_a).update(
            max_concurrent_orders=1)
        Order.objects.create(
            buyer=self.buyer, seller=self.seller_a,
            offer=Offer.objects.get(seller=self.seller_a, buyer_request=self.demand),
            buyer_request=self.demand, status="processing")
        self.assertNotIn(self.seller_a.id, self.eligible_ids())
        self.assertIn(self.seller_b.id, self.eligible_ids())

    def test_admin_restriction_overrides_profile_availability(self):
        """An admin ban blocks the seller even though their profile says
        AVAILABLE."""
        self._set_availability(self.seller_a, SellerProfile.Availability.AVAILABLE)
        SellerMatchingStatus.objects.create(seller_id=self.seller_a.id, banned=True)
        self.assertNotIn(self.seller_a.id, self.eligible_ids())


class CategoryCapacityEligibilityTests(SupplierIntelligenceBase):
    def _capacity(self, seller, **kwargs):
        profile = SellerProfile.objects.get(user=seller)
        return SellerCategoryCapacity.objects.create(
            seller_profile=profile, category=self.category, **kwargs)

    def test_demand_below_min_order_qty_excluded(self):
        self._capacity(self.seller_a, min_order_qty=10)
        self.assertNotIn(self.seller_a.id, self.eligible_ids())
        self.assertIn(self.seller_b.id, self.eligible_ids())

    def test_demand_within_min_order_qty_included(self):
        self._capacity(self.seller_a, min_order_qty=5)
        self.assertIn(self.seller_a.id, self.eligible_ids())

    def test_demand_over_max_supply_qty_excluded_unless_partial(self):
        self._capacity(self.seller_a, min_order_qty=1, max_supply_qty=4)
        self.assertNotIn(self.seller_a.id, self.eligible_ids())

    def test_partial_fulfilment_seller_kept_for_oversized_demand(self):
        self._capacity(
            self.seller_a, min_order_qty=1, max_supply_qty=4,
            supports_partial_fulfilment=True)
        self.assertIn(self.seller_a.id, self.eligible_ids())

    def test_available_qty_limit_blocks_oversized_demand(self):
        self._capacity(self.seller_a, available_qty=3)
        self.assertNotIn(self.seller_a.id, self.eligible_ids())

    def test_capacity_row_for_other_category_is_ignored(self):
        other = Category.objects.create(name="Cat Y", slug="cat-y")
        profile = SellerProfile.objects.get(user=self.seller_a)
        SellerCategoryCapacity.objects.create(
            seller_profile=profile, category=other, min_order_qty=999)
        self.assertIn(self.seller_a.id, self.eligible_ids())


class HistoricalPricingTests(SupplierIntelligenceBase):
    def test_no_data_returns_empty_sample(self):
        pricing = get_seller_historical_pricing(self.seller_a.id, self.category.id)
        self.assertEqual(pricing["sample_size"], 0)
        self.assertIsNone(pricing["median_price"])
        self.assertEqual(pricing["recent_prices"], [])

    def test_median_range_and_recent_from_completed_orders(self):
        self.completed_order(self.seller_a, "100.00", quantity=2)
        self.completed_order(self.seller_a, "300.00", quantity=2)
        pricing = get_seller_historical_pricing(self.seller_a.id, self.category.id)
        self.assertEqual(pricing["sample_size"], 2)
        self.assertEqual(pricing["median_price"], 200.0)
        self.assertEqual(pricing["min_price"], 100.0)
        self.assertEqual(pricing["max_price"], 300.0)
        self.assertEqual(len(pricing["recent_prices"]), 2)
        self.assertEqual(pricing["median_unit_price"], 100.0)  # 100/2 and 300/2

    def test_rejected_offers_never_used_as_completed_prices(self):
        self.completed_order(self.seller_a, "150.00")
        rejected_demand = BuyerRequest.objects.create(
            buyer=self.buyer2, category=self.category, title="Rejected demand",
            budget=Decimal("100.00"), quantity=1, location="Lagos")
        Offer.objects.create(
            buyer_request=rejected_demand, seller=self.seller_a,
            offered_price=Decimal("5000.00"), message="no one took this",
            delivery_days=1, status=Offer.Status.REJECTED)
        pricing = get_seller_historical_pricing(self.seller_a.id, self.category.id)
        self.assertEqual(pricing["sample_size"], 1)
        self.assertEqual(pricing["median_price"], 150.0)
        self.assertNotIn(5000.0, pricing["recent_prices"])

    def test_pending_offers_not_used_as_completed_prices(self):
        self.completed_order(self.seller_a, "120.00")
        pricing = get_seller_historical_pricing(self.seller_a.id, self.category.id)
        # One pending offer on the class demand (60.00) excluded as well.
        self.assertEqual(pricing["sample_size"], 1)

    def test_category_scoping(self):
        other = Category.objects.create(name="Cat Z", slug="cat-z")
        other_demand = BuyerRequest.objects.create(
            buyer=self.buyer2, category=other, title="Other cat demand",
            budget=Decimal("100.00"), quantity=1, location="Lagos")
        offer = Offer.objects.create(
            buyer_request=other_demand, seller=self.seller_a,
            offered_price=Decimal("999.00"), message="other", delivery_days=1)
        Order.objects.create(
            buyer=self.buyer2, seller=self.seller_a, offer=offer,
            buyer_request=other_demand, status="completed")
        pricing = get_seller_historical_pricing(self.seller_a.id, self.category.id)
        self.assertEqual(pricing["sample_size"], 0)
        pricing = get_seller_historical_pricing(self.seller_a.id, other.id)
        self.assertEqual(pricing["sample_size"], 1)
        self.assertEqual(pricing["median_price"], 999.0)


class WaveDispatchAvailabilityTests(SupplierIntelligenceBase):
    """Waves scheduled earlier must not notify sellers whose profile
    become BUSY/UNAVAILABLE (or capacity-blocked) before dispatch."""

    @classmethod
    def setUpTestData(cls):
        super().setUpTestData()
        # Phase 4: wave dispatch requires a matchable demand — arm the
        # state machine to MATCHING (the engine's "actively looking"
        # definition) since these tests dispatch waves directly.
        DemandMatchState.objects.filter(demand_id=cls.demand.id).update(
            status=DemandMatchState.Status.MATCHING, is_active=True)
        ScoreRecord.objects.create(
            demand_id=cls.demand.id, seller_id=cls.seller_a.id,
            buyer_id=cls.buyer.id, total_score=Decimal("95.00"))

    def _engine(self):
        from unittest.mock import patch
        with patch.object(Matcher, "__init__", lambda self: None):
            e = Matcher()
        e.config = get_matching_config()
        return e

    def _arm_wave(self):
        self._engine()._schedule_threshold_waves(self.demand.id, 0.9)
        wave = NotificationWave.objects.get(demand_id=self.demand.id,
                                            wave_number=1)
        from django.utils import timezone
        wave.scheduled_at = timezone.now()
        wave.status = NotificationWave.Status.PENDING
        wave.save(update_fields=("scheduled_at", "status"))
        return wave

    def test_busy_after_scoring_skips_wave_dispatch(self):
        wave = self._arm_wave()
        SellerProfile.objects.filter(user=self.seller_a).update(
            availability=SellerProfile.Availability.BUSY)
        self._engine().send_wave(wave.id)
        self.assertFalse(NotificationWaveLog.objects.filter(
            seller_id=self.seller_a.id).exists())
        self.assertFalse(ScoreRecord.objects.get(
            demand_id=self.demand.id, seller_id=self.seller_a.id
        ).is_notified)
        # Dedup marker so later waves never re-target this seller.
        self.assertTrue(MatchNotificationLog.objects.filter(
            demand_id=self.demand.id, seller_id=self.seller_a.id).exists())

    def test_limited_capacity_oversized_demand_skips_wave_dispatch(self):
        wave = self._arm_wave()
        # Demand quantity is 5; the seller declared a per-category supply
        # cap of 4 with no partial fulfilment → cannot fit at dispatch time.
        SellerProfile.objects.filter(user=self.seller_a).update(
            availability=SellerProfile.Availability.LIMITED_CAPACITY)
        SellerCategoryCapacity.objects.create(
            seller_profile=SellerProfile.objects.get(user=self.seller_a),
            category=self.category, min_order_qty=1, max_supply_qty=4)
        self._engine().send_wave(wave.id)
        self.assertFalse(NotificationWaveLog.objects.filter(
            seller_id=self.seller_a.id).exists())

    def test_limited_capacity_open_slot_is_notified(self):
        """LIMITED_CAPACITY with a free declared slot still gets dispatched."""
        wave = self._arm_wave()
        SellerProfile.objects.filter(user=self.seller_a).update(
            availability=SellerProfile.Availability.LIMITED_CAPACITY,
            max_concurrent_orders=3)
        self._engine().send_wave(wave.id)
        self.assertTrue(ScoreRecord.objects.get(
            demand_id=self.demand.id, seller_id=self.seller_a.id).is_notified)
        self.assertTrue(MatchNotificationLog.objects.filter(
            demand_id=self.demand.id, seller_id=self.seller_a.id).exists())
