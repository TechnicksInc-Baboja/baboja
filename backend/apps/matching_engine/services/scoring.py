import math
from decimal import Decimal


def _diminishing(value, scale):
    """Diminishing returns: each additional unit contributes less."""
    return scale * (1 - math.exp(-value / scale))


def compute_trust_score(inputs, weights=None):
    """Deterministic trust score from raw seller data. Returns 0–100.

    Optional weights dict overrides default multipliers:
      - review_impact_weight (default 1.0) → positive reviews
      - dispute_penalty_weight (default 2.0) → negative reviews
      - fraud_penalty_weight (default 5.0) → dispute count
    """
    w = weights or {}
    pos = _diminishing(inputs.get("positive_reviews", 0), 50)
    neg = _diminishing(inputs.get("negative_reviews", 0), 20)
    disputes = _diminishing(inputs.get("dispute_count", 0), 10)
    completed = _diminishing(inputs.get("completed_orders", 0), 50)
    cancel_rate = min(inputs.get("cancellation_rate", 0) / 2, 50)
    bonus = 10 if inputs.get("is_verified", False) else 0

    raw = (
        pos * float(w.get("review_impact_weight", 1))
        - neg * float(w.get("dispute_penalty_weight", 2))
        - disputes * float(w.get("fraud_penalty_weight", 5))
        + completed - cancel_rate + bonus
    )
    return max(0, min(100, round(raw)))


def compute_rule_score(demand, seller, rules):
    """Pure rule-based scoring. Returns dict of metric → weighted score."""
    result = {}
    for rule in rules:
        metric = rule["metric"]
        weight = Decimal(str(rule["weight"]))
        score = _score_metric(metric, demand, seller)
        result[metric] = score
    return result


def _score_metric(metric, demand, seller):
    """Score a single metric 0.0–1.0 range before weight application."""
    if metric == "category_match":
        return 1.0 if demand.get("category") in seller.get("categories", []) else 0.0

    if metric == "budget_fit":
        return 0.5

    if metric == "location_match":
        demand_loc = demand.get("location")
        seller_loc = seller.get("location")
        if demand_loc and seller_loc and demand_loc.lower() == seller_loc.lower():
            return 1.0
        return 0.3

    if metric == "trust_score":
        return seller.get("trust_score", 50.0) / 100.0

    if metric == "completed_orders":
        co = min(seller.get("completed_orders", 0), 50)
        return co / 50.0

    if metric == "response_time":
        rt = seller.get("avg_response_time_hours")
        if rt and rt > 0:
            return max(0.0, 1.0 - (rt / 72.0))
        return 0.5

    if metric == "delivery_accuracy":
        dr = seller.get("on_time_delivery_rate")
        if dr:
            return dr / 100.0
        return 0.5

    return 0.5


def compute_weighted_total(rule_scores, rules, ai_score=None):
    """Combine rule scores with optional AI boost (60/40 blend)."""
    weight_total = Decimal("0")
    rule_total = Decimal("0")

    rule_map = {r["metric"]: Decimal(str(r["weight"])) for r in rules}

    for metric, raw in rule_scores.items():
        w = rule_map.get(metric, Decimal("1"))
        weight_total += w
        rule_total += Decimal(str(raw)) * w

    if weight_total == 0:
        base = Decimal("0")
    else:
        base = rule_total / weight_total

    if ai_score is not None:
        base = base * Decimal("0.6") + Decimal(str(ai_score)) * Decimal("0.4")

    return max(Decimal("0"), min(Decimal("100"), base))


# calculate_trust_from_data replaced by compute_trust_score above


# ── Scoring v2 factors (supplier recommendation) ────────────────────────
#
# Pure, deterministic component scores (0–100) consumed by Matcher's
# weighted blend. They depend only on plain dicts built by selectors, so
# they stay unit-testable without a database. Every factor is neutral or
# optimistic with missing data where that matches the legacy behaviour;
# each docstring states its missing-data convention.

def compute_category_fit(seller, category_id=None, category_name=None, ancestor_ids=None):
    """How well the seller specialises in the demand's category.

    Convention:
      100 – the category is a declared primary specialization (SellerProfile
            M2M specializations)
      80  – the category is a declared secondary category (Phase 2)
      60  – the seller has offer/order history in the category, but does
            not declare specialisation
      0   – no declared specialisation and no history, or no demand
            category supplied
    """
    if category_id is None and not category_name:
        return 0.0
    spec_ids = seller.get("specialization_ids") or []
    if category_id is not None and category_id in spec_ids:
        return 100.0
    ancestor_ids = set(ancestor_ids or ())
    if ancestor_ids.intersection(spec_ids):
        return 90.0
    names = [n.lower() for n in (seller.get("specialization_names") or [])]
    if category_name and str(category_name).lower() in names:
        return 100.0
    secondary_ids = seller.get("secondary_category_ids") or []
    if category_id is not None and category_id in secondary_ids:
        return 80.0
    if ancestor_ids.intersection(secondary_ids):
        return 70.0
    secondary_names = [
        n.lower() for n in (seller.get("secondary_category_names") or [])
    ]
    if category_name and str(category_name).lower() in secondary_names:
        return 80.0
    history = [c.lower() for c in (seller.get("categories") or [])]
    if category_name and str(category_name).lower() in history:
        return 60.0
    return 0.0


def compute_location_fit(seller, location):
    """How well the seller's geography covers the demand location.

    Convention:
      100 – seller supports nationwide delivery, or the demand location
            appears in the seller's coverage areas (delivery coverage,
            states/cities served) or in the seller's own business location
      0   – no coverage match, or either side has no location data
    """
    demand_location = (location or "").strip().lower()
    if not demand_location:
        return 0.0
    if seller.get("supports_nationwide"):
        return 100.0
    coverage = set(seller.get("delivery_coverage_areas") or [])
    coverage.update(seller.get("states_served") or [])
    coverage.update(seller.get("cities_served") or [])
    if demand_location in coverage:
        return 100.0
    seller_location = (seller.get("location") or "").strip().lower()
    if seller_location and demand_location in seller_location:
        return 100.0
    return 0.0


def compute_budget_fit(seller, budget):
    """Fit between the demand budget and the seller's historical pricing.

    Uses the median of the seller's COMPLETED transaction prices
    (never rejected/expired/withdrawn offers — see
    selectors.get_seller_historical_pricing). Keeps ``avg_price`` as a
    fallback so pre-Phase-2 seller dicts still score.

    Convention:
      no sample pricing  → 50 (neutral, no evidence)
      median ≤ budget    → 100
      degrades linearly  → 0 once median = 2× the budget
    """
    pricing = seller.get("historical_pricing") or {}
    hist_price = pricing.get("median_price") or pricing.get("avg_price")
    try:
        budget_value = float(budget)
    except (TypeError, ValueError):
        return 0.0
    if budget_value <= 0 or not hist_price or hist_price <= 0:
        return 50.0
    ratio = hist_price / budget_value
    return round(max(0.0, min(100.0, 100.0 * (2.0 - ratio))), 2)


def compute_workload_score(seller):
    """Fulfilment capacity headroom for the seller.

    Convention:
      100 – no declared cap (`max_concurrent_orders` is None: unlimited)
      degrades linearly from 100 (idle) to 0 (capacity saturated)
    """
    max_orders = seller.get("max_concurrent_orders")
    if max_orders is None:
        return 100.0
    active = seller.get("active_workload", 0) or 0
    load = active / float(max_orders) if max_orders > 0 else 1.0
    return round(max(0.0, min(100.0, 100.0 * (1.0 - load))), 2)


def compute_availability_score(seller):
    """Seller-declared availability as a 0–100 ranking factor.

    Convention (mirrors SellerProfile.Availability):
      AVAILABLE          → 100
      LIMITED_CAPACITY    → 60
      BUSY               → 20
      UNAVAILABLE        → 0
      unknown enum value → 50 (neutral, no guessing)
    Note: UNAVAILABLE/BUSY sellers are already excluded by the
    deterministic eligibility gates; this factor only matters for
    ranking states that remain matchable, and degrades neutrally when
    no availability data exists.
    """
    from accounts.models import SellerProfile
    value = seller.get("availability") or SellerProfile.Availability.AVAILABLE
    mapping = {
        SellerProfile.Availability.AVAILABLE: 100.0,
        SellerProfile.Availability.LIMITED_CAPACITY: 60.0,
        SellerProfile.Availability.BUSY: 20.0,
        SellerProfile.Availability.UNAVAILABLE: 0.0,
    }
    return mapping.get(value, 50.0)


def compute_factor_scores(seller, demand=None):
    """Compute all scoring-v2 components for one seller against a demand.

    Returns a dict of factor name → 0–100 score. When ``demand`` is None
    the demand-dependent factors degrade to neutral (they can only reach
    the final blend if an admin enables the matching weight). The
    availability state is plain seller data (Phase 10 availability
    weight); it degrades to neutral when unknown.
    """
    demand = demand or {}
    completion_rate = seller.get("completion_rate")
    return {
        "category_fit": compute_category_fit(
            seller, demand.get("category_id"), demand.get("category"),
            demand.get("category_ancestor_ids"),
        ),
        "location_fit": compute_location_fit(seller, demand.get("location")),
        "budget_fit": compute_budget_fit(seller, demand.get("budget")),
        "completion": (
            completion_rate
            if isinstance(completion_rate, (int, float))
            else 50.0
        ),
        "workload": compute_workload_score(seller),
        "availability": compute_availability_score(seller),
    }


def compute_weighted_v2(ai_similarity, factors, weights, similarity_weight=0.40):
    """Combine AI similarity and scored factors with configured weights.

    Formula:
        score = sw * ai + (1 - sw) * Σ (w_i / Σw) * factor_i

    The non-AI term is normalised by Σw, so with the shipped default
    weights (trust/feedback/delivery/response/subscription = 0.12 each,
    new factors 0.00) the result is identical to the legacy even split
    across the same five components — see MatchingConfig in models.py.

    ``weights`` maps factor name → float weight. Unknown factor names in
    the weights dict are ignored; missing factor scores treat that weight
    as unusable (excluded from both sums) rather than guessing a value.
    """
    sw = float(similarity_weight)
    ai_score = float(ai_similarity or 0.0) * 100.0

    weight_sum = 0.0
    weighted = 0.0
    for name, weight in weights.items():
        if name not in factors:
            continue
        w = float(weight)
        weight_sum += w
        weighted += w * float(factors[name] or 0.0)

    if weight_sum <= 0:
        blended = 0.0
    else:
        blended = (1.0 - sw) * weighted / weight_sum

    return round(max(0.0, min(100.0, sw * ai_score + blended)), 2)
