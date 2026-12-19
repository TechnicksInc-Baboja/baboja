"""Pure scoring-math tests — no database."""
from decimal import Decimal

from django.test import SimpleTestCase

from ..services.scoring import (compute_budget_fit, compute_category_fit,
                                compute_location_fit, compute_trust_score,
                                compute_weighted_v2, compute_workload_score)


class TrustScoreTests(SimpleTestCase):
    """Deterministic trust formula behaviour."""

    def test_zeroed_inputs_score_below_verified_seller(self):
        empty = compute_trust_score({})
        verified = compute_trust_score({"is_verified": True})
        self.assertGreater(verified, empty)

    def test_negative_factors_reduce_score(self):
        good = compute_trust_score({
            "positive_reviews": 10, "completed_orders": 10, "is_verified": True,
        })
        bad = compute_trust_score({
            "positive_reviews": 10, "completed_orders": 10, "is_verified": True,
            "negative_reviews": 5, "dispute_count": 3,
        })
        self.assertGreater(good, bad)

    def test_scores_capped_0_100(self):
        self.assertLessEqual(
            compute_trust_score({"positive_reviews": 10 ** 6,
                                 "completed_orders": 10 ** 6}), 100)
        self.assertGreaterEqual(
            compute_trust_score({"negative_reviews": 10 ** 6}), 0)


class CategoryFitTests(SimpleTestCase):
    def test_specialization_match_scores_100(self):
        seller = {"specialization_ids": [7], "categories": []}
        self.assertEqual(compute_category_fit(seller, 7, "Plumbing"), 100.0)

    def test_history_only_scores_60(self):
        seller = {"specialization_ids": [], "categories": ["Plumbing"]}
        self.assertEqual(compute_category_fit(seller, 9, "plumbing"), 60.0)

    def test_parent_specialization_matches_nested_category(self):
        seller = {"specialization_ids": [7], "categories": []}
        self.assertEqual(
            compute_category_fit(seller, 12, "Laptops", ancestor_ids=[7]),
            90.0,
        )

    def test_no_match_scores_0(self):
        seller = {"specialization_ids": [1], "categories": ["Roofing"]}
        self.assertEqual(compute_category_fit(seller, 2, "Welding"), 0.0)

    def test_no_demand_category_scores_0(self):
        self.assertEqual(compute_category_fit({}, None, None), 0.0)


class LocationFitTests(SimpleTestCase):
    def test_coverage_match_scores_100(self):
        seller = {"location": "Abuja", "delivery_coverage_areas": ["lagos", "ibadan"]}
        self.assertEqual(compute_location_fit(seller, " Lagos "), 100.0)

    def test_business_location_match_scores_100(self):
        seller = {"location": "Lagos, Nigeria", "delivery_coverage_areas": []}
        self.assertEqual(compute_location_fit(seller, "lagos"), 100.0)

    def test_no_data_scores_0(self):
        self.assertEqual(compute_location_fit({"location": ""}, "Lagos"), 0.0)
        self.assertEqual(compute_location_fit({"location": "Lagos"}, ""), 0.0)


class BudgetFitTests(SimpleTestCase):
    def test_no_history_is_neutral_50(self):
        seller = {"historical_pricing": {"avg_price": None, "sample_size": 0}}
        self.assertEqual(compute_budget_fit(seller, 100), 50.0)

    def test_at_or_under_budget_scores_100(self):
        seller = {"historical_pricing": {"avg_price": 80.0, "sample_size": 3}}
        self.assertEqual(compute_budget_fit(seller, 100), 100.0)

    def test_degrades_to_zero_at_double_budget(self):
        seller = {"historical_pricing": {"avg_price": 200.0, "sample_size": 3}}
        self.assertEqual(compute_budget_fit(seller, 100), 0.0)

    def test_half_forecast_over_budget_scores_50(self):
        seller = {"historical_pricing": {"avg_price": 150.0, "sample_size": 3}}
        self.assertEqual(compute_budget_fit(seller, 100), 50.0)


class WorkloadScoreTests(SimpleTestCase):
    def test_no_declared_cap_is_100(self):
        self.assertEqual(
            compute_workload_score({"max_concurrent_orders": None}), 100.0)

    def test_idle_seller_is_100(self):
        seller = {"max_concurrent_orders": 5, "active_workload": 0}
        self.assertEqual(compute_workload_score(seller), 100.0)

    def test_saturated_seller_is_0(self):
        seller = {"max_concurrent_orders": 5, "active_workload": 5}
        self.assertEqual(compute_workload_score(seller), 0.0)


class WeightedV2Tests(SimpleTestCase):
    """The v2 blend must reproduce the legacy formula with default weights."""

    DEFAULTS = {
        "trust": 0.12, "feedback": 0.12, "delivery": 0.12,
        "response": 0.12, "subscription": 0.12,
        "category_fit": 0.0, "location_fit": 0.0, "budget_fit": 0.0,
        "completion": 0.0, "workload": 0.0,
    }

    @staticmethod
    def _legacy(seller, sw):
        ai = seller.get("ai_similarity", 0.0) * 100
        each = (1.0 - float(sw)) / 5
        return round(
            float(sw) * ai
            + each * (seller.get("trust_score", 0))
            + each * (seller.get("rating", 0) or 0)
            + each * (seller.get("on_time_delivery_rate", 0) or 0)
            + each * (seller.get("response_rate", 0) or 0)
            + each * (seller.get("subscription_score", 0) or 0),
            2,
        )

    def test_default_weights_bite_identical_legacy(self):
        cases = [
            {"ai_similarity": 0.0, "trust_score": 40, "rating": None,
             "on_time_delivery_rate": None, "response_rate": None,
             "subscription_score": 0},
            {"ai_similarity": 0.5, "trust_score": 55, "rating": 80.0,
             "on_time_delivery_rate": 95.0, "response_rate": 60.0,
             "subscription_score": 50},
            {"ai_similarity": 1.0, "trust_score": 100, "rating": 100.0,
             "on_time_delivery_rate": 100.0, "response_rate": 100.0,
             "subscription_score": 100},
            {"ai_similarity": 0.73, "trust_score": 62, "rating": 45.5,
             "on_time_delivery_rate": 0, "response_rate": 12.5,
             "subscription_score": 75},
        ]
        for seller in cases:
            for sw in (0.0, 0.2, 0.4, 0.6, 1.0):
                factors = {
                    "trust": seller["trust_score"],
                    "feedback": seller.get("rating", 0) or 0,
                    "delivery": seller.get("on_time_delivery_rate", 0) or 0,
                    "response": seller.get("response_rate", 0) or 0,
                    "subscription": seller.get("subscription_score", 0) or 0,
                    "category_fit": 0.0, "location_fit": 0.0,
                    "budget_fit": 0.0, "completion": 0.0, "workload": 0.0,
                }
                # Even enabled-looking monotonic new factors are dead at 0.00.
                factors.update({
                    "category_fit": 73.3, "location_fit": 18.1,
                    "budget_fit": 91.9, "completion": 66.6, "workload": 12.4,
                })
                self.assertEqual(
                    compute_weighted_v2(
                        seller["ai_similarity"], factors, self.DEFAULTS, sw),
                    self._legacy(seller, sw),
                    f"drift at sw={sw} seller={seller}",
                )

    def test_enabled_factor_changes_ranking(self):
        """Pure single-factor weight: factor 0..100 → 0..(1 - sw)."""
        factors_zero = {name: 0 for name in self.DEFAULTS}
        factors_high = dict(factors_zero, location_fit=100.0)
        weights = {name: 0 for name in self.DEFAULTS}
        weights["location_fit"] = Decimal("1.00")
        self.assertEqual(
            compute_weighted_v2(0.0, factors_zero, weights, 0.4), 0.0)
        self.assertEqual(
            compute_weighted_v2(0.0, factors_high, weights, 0.4), 60.0)

    def test_result_always_clamped_0_100(self):
        weights = dict(self.DEFAULTS, trust=Decimal("1.00"))
        self.assertLessEqual(
            compute_weighted_v2(1.0, {"trust": 100}, weights, 0.0), 100.0)
