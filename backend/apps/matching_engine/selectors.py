"""Bridge between the isolated matching engine and external business apps.
    
This is the ONLY module in matching_engine that imports from
marketplace, accounts, or any other app. It translates external
ORM objects into plain dicts for the engine services.
"""
import logging
from itertools import groupby
from decimal import Decimal

from django.contrib.auth import get_user_model
from django.db.models import Avg, Count, F, OuterRef, Q, Subquery

logger = logging.getLogger(__name__)

User = get_user_model()


# ── Demand ─────────────────────────────────────────────────────────────

def get_demand_data(demand_id):
    """Fetch a buyer request and return as a plain dict."""
    from marketplace.models import BuyerRequest, Category
    try:
        req = BuyerRequest.objects.select_related("category", "subcategory", "buyer").get(id=demand_id)
    except BuyerRequest.DoesNotExist:
        return None

    category_ancestor_ids = []
    current_category = req.category.parent
    seen_category_ids = {req.category_id}
    while current_category and current_category.pk not in seen_category_ids:
        seen_category_ids.add(current_category.pk)
        category_ancestor_ids.append(current_category.pk)
        current_category = current_category.parent

    return {
        "id": req.id,
        "buyer_id": req.buyer_id,
        "title": req.title,
        "description": req.description,
        "category_id": req.category_id,
        "category": req.category.name if req.category else None,
        "category_ancestor_ids": category_ancestor_ids,
        "category_attribute_values": req.category_attribute_values or {},
        # ── Structured demand requirements (Phase 3, additive) ──────
        "subcategory": req.subcategory.name if req.subcategory_id else None,
        "subcategory_id": req.subcategory_id,
        "unit_of_measurement": req.unit_of_measurement or "",
        "currency": req.currency or "",
        "delivery_destination": req.delivery_destination or "",
        "delivery_location": req.delivery_destination or "",
        "delivery_deadline": req.delivery_deadline.isoformat() if req.delivery_deadline else None,
        "product_specifications": req.product_specifications or "",
        "brand_preferences": req.brand_preferences or "",
        "customisation_requirements": req.customisation_requirements or "",
        "min_quality_requirements": req.min_quality_requirements or "",
        "allows_partial_fulfilment": req.allows_partial_fulfilment,
        "ai_interpretation": req.ai_interpretation,
        # ── Hard eligibility flags (Phase 4) ────────────────────────
        "is_public": req.is_public,
        "moderation_status": req.moderation_status,
        # ── Legacy fields (unchanged) ───────────────────────────────
        "budget": float(req.budget) if req.budget else 0,
        "quantity": req.quantity,
        "location": req.location or "",
        "urgency": req.urgency or "",
        "tags": req.tags or [],
        "status": req.status,
    }


def get_demand_buyer_id(demand_id):
    """Return the buyer user ID for a demand."""
    from marketplace.models import BuyerRequest
    try:
        return BuyerRequest.objects.values_list("buyer_id", flat=True).get(id=demand_id)
    except BuyerRequest.DoesNotExist:
        return None


def get_demand_category_id(demand_id):
    """Return the category ID for a demand."""
    from marketplace.models import BuyerRequest
    try:
        return BuyerRequest.objects.values_list("category_id", flat=True).get(id=demand_id)
    except BuyerRequest.DoesNotExist:
        return None


def get_demand_offers(demand_id):
    """Return marketplace offers for a demand as plain dicts."""
    from marketplace.models import Offer
    offers = Offer.objects.filter(buyer_request_id=demand_id)
    return [
        {
            "id": o.id,
            "seller_id": o.seller_id,
            "price": str(o.offered_price),
            "description": o.message,
            "status": o.status,
            "created_at": o.created_at.isoformat() if o.created_at else None,
        }
        for o in offers.select_related("seller").only(
            "id", "seller_id", "offered_price", "message", "status", "created_at"
        )
    ]


# ── Sellers ────────────────────────────────────────────────────────────

def get_eligible_seller_ids(demand_data):
    """Return seller IDs eligible to be matched for a demand.

    Deterministic eligibility only (Phase 4) — this runs BEFORE any
    semantic scoring or ranking, and its gates can never be overridden
    by AI scores or configured weights:

      1. Category candidates: sellers with pending/accepted offers or
         completed orders in the demand's category (history), plus
         sellers who explicitly DECLARE supply for it — specialisation,
         secondary categories or a per-category capacity row (C).
      2. Mandatory exclusions (A): not the buyer, deactivated, banned,
         suspended (account or matching-engine, investigation,
         whitelisting honoured), not verified, category unavailable/not
         authorised, mutual user blocks, optional subscription rule.
      3. Availability/capacity gates (Phase 2 shared helper) — opt-out,
         declared availability, saturation, per-category fit (see
         get_intelligence_blocked_seller_ids).
      4. Geographic gates (D) and budget gates (F) via the eligibility
         service.

    The gates reflect the seller-profile contract and current fulfilment
    reality; they are not score-weighted.
    """
    from .services.eligibility import (
        get_budget_ineligible_seller_ids,
        get_geo_ineligible_seller_ids,
        get_mandatory_ineligible_seller_ids,
    )
    from .models import SellerMatchingStatus
    from marketplace.models import Offer, OrderStatus
    from accounts.models import SellerCategoryCapacity, SellerProfile

    category_id = demand_data.get("category_id")
    buyer_id = demand_data.get("buyer_id")
    if not category_id:
        return []

    # ── 1. Candidates: history OR declared supply for this category ──
    from_category = User.objects.filter(
        offers__buyer_request__category_id=category_id,
        offers__status__in=[Offer.Status.PENDING, Offer.Status.ACCEPTED],
    )
    from_orders = User.objects.filter(
        orders_as_seller__buyer_request__category_id=category_id,
        orders_as_seller__status=OrderStatus.COMPLETED,
    )
    # C: declared supply counts as valid equivalence — specialisations,
    # secondary categories and declared per-category capacity rows are
    # hard data the seller owns, never a semantic guess.
    profile_for_user = SellerProfile
    declared = profile_for_user.objects.filter(
        Q(specializations__id=category_id)
        | Q(secondary_categories__id=category_id)
        | Q(category_capacities__category_id=category_id),
    ).values_list("user_id", flat=True)
    declared_users = User.objects.filter(id__in=declared, is_seller=True)

    candidates = (from_category | from_orders | declared_users).filter(
        is_active=True,
        is_verified=True,
    ).exclude(
        id=buyer_id,
    ).values_list("id", flat=True).distinct()
    candidate_ids = [
        sid for sid in candidates
        if sid != buyer_id
    ]

    # ── 2. Mandatory exclusions (admin/account/blocks/category) ──────
    config = get_matching_config()
    ineligible = get_mandatory_ineligible_seller_ids(
        candidate_ids, demand_data, config)

    # ── 3./4. Availability, capacity, geography, budget ──────────────
    # Phase 10: the capacity and geographic evaluation switches can turn
    # those evaluation stages off globally. Hard gates (account/admin
    # flags, verification) above are never skipped.
    outstanding = [sid for sid in candidate_ids if sid not in ineligible]
    if config.get("capacity_evaluation_enabled", True):
        for sid in get_intelligence_blocked_seller_ids(
                outstanding, demand_data, config=config):
            ineligible[sid] = "availability_or_capacity"
    else:
        for sid in get_intelligence_blocked_seller_ids(
                outstanding, demand_data, include_capacity=False):
            ineligible[sid] = "availability_or_capacity"
    outstanding = [sid for sid in candidate_ids if sid not in ineligible]
    if config.get("geographic_evaluation_enabled", True):
        for sid, reason in get_geo_ineligible_seller_ids(outstanding, demand_data).items():
            ineligible[sid] = reason
    outstanding = [sid for sid in candidate_ids if sid not in ineligible]
    for sid, reason in get_budget_ineligible_seller_ids(
            outstanding, demand_data, config).items():
        ineligible[sid] = reason

    return [sid for sid in candidate_ids if sid not in ineligible][:100]


# ── Seller availability & capacity gates (Phase 2) ─────────────────────

def get_seller_availability_state(seller_id):
    """Seller-declared availability for dashboard/inspection use.

    Returns one of SellerProfile.Availability values; AVAILABLE when the
    seller has no profile. This is the *declared* state only — the
    engine's effective exclusion decision is deterministic and lives in
    get_intelligence_blocked_seller_ids.
    """
    from accounts.models import SellerProfile
    return (
        SellerProfile.objects.filter(user_id=seller_id)
        .values_list("availability", flat=True).first()
        or SellerProfile.Availability.AVAILABLE
    )


def get_intelligence_blocked_seller_ids(seller_ids, demand_data,
                                        include_capacity=True, config=None):
    """Deterministic supplier-intelligence gates shared by matching and
    wave dispatch.

    Rules (evaluated per seller, in order):
      1. Opt-out: ``is_accepting_orders=False`` → blocked.
      2. Declared availability:
           UNAVAILABLE / BUSY → blocked from new matching.
           LIMITED_CAPACITY   → eligible while any declared order slot is
                                free (remaining > 0). Order capacity is
                                per-order, so quantity fit is enforced
                                through the seller's per-category
                                declared capacity below. Without a
                                declared cap the state cannot be
                                verified, so it degrades to AVAILABLE
                                (permissive, no guessing).
           AVAILABLE          → normal matching.
      3. Saturation (auto-BUSY): only computed when the seller declared a
         cap — that data is reliable because the seller chose to set it.
         Sellers who never declared a cap are never auto-blocked.
      4. Per-category declared capacity (SellerCategoryCapacity row for
         the demand's category, when present):
           demand quantity < min_order_qty                  → blocked
           demand quantity > max_supply_qty and no partial  → blocked
           demand quantity > available_qty and no partial   → blocked
         Missing rows/fields mean "unspecified", never "zero".

    Administrator restrictions (SellerMatchingStatus suspension/ban/
    investigation, account status) are deliberately NOT part of this
    helper: they are evaluated first by the callers and always take
    precedence, and nothing in profile data can override them.
    """
    from accounts.models import SellerCategoryCapacity, SellerProfile
    from marketplace.models import Order

    if not seller_ids:
        return set()

    profiles = {
        p.user_id: p
        for p in SellerProfile.objects.filter(user_id__in=seller_ids)
        .only("user_id", "is_accepting_orders", "max_concurrent_orders",
              "availability")
    }
    demand_qty = demand_data.get("quantity") or 1

    blocked = set()
    capped_ids = []
    for seller_id, profile in profiles.items():
        if not profile.is_accepting_orders:
            blocked.add(seller_id)
            continue
        if profile.availability in (SellerProfile.Availability.UNAVAILABLE,
                                    SellerProfile.Availability.BUSY):
            blocked.add(seller_id)
            continue
        if profile.max_concurrent_orders is not None:
            capped_ids.append(seller_id)

    # Saturation: declared capacity fully consumed by active work. Order
    # slots are per-order (one demand → one order), so the only fit
    # question on this dimension is "any slot left?". Quantity-aware fit
    # is handled through the seller's per-category declared capacity.
    # Skipped when capacity evaluation is globally disabled (Phase 10).
    if capped_ids and include_capacity:
        active_counts = dict(
            Order.objects.filter(
                seller_id__in=capped_ids,
                status__in=ACTIVE_WORKLOAD_STATUSES,
            ).values("seller_id").annotate(n=Count("id")).values_list("seller_id", "n")
        )
        for seller_id in capped_ids:
            cap = profiles[seller_id].max_concurrent_orders
            if active_counts.get(seller_id, 0) >= cap:
                blocked.add(seller_id)

    # Partial fulfilment: buyer-declared flag; when the demand says
    # nothing (None) the platform default applies (Phase 10 D).
    category_id = demand_data.get("category_id")
    buyer_partial = demand_data.get("allows_partial_fulfilment")
    if buyer_partial is None and config is not None:
        buyer_partial = bool(config.get("partial_fulfilment_default", False))
    buyer_allows_partial = buyer_partial is True
    if category_id and include_capacity:
        eligible_for_rows = [sid for sid in seller_ids if sid not in blocked]
        if eligible_for_rows:
            rows = SellerCategoryCapacity.objects.filter(
                seller_profile__user_id__in=eligible_for_rows,
                category_id=category_id,
            ).only("seller_profile__user_id", "min_order_qty", "max_supply_qty",
                   "available_qty", "supports_partial_fulfilment")
            for row in rows:
                seller_id = row.seller_profile.user_id
                if row.min_order_qty and demand_qty < row.min_order_qty:
                    blocked.add(seller_id)
                    continue
                # Zero available supply: the seller currently has no
                # units of this product/service at all — never excluded
                # by fiat unless partial fulfilment is permitted by BOTH
                # the buyer (demand flag) and the seller (row flag); and
                # even then zero stock cannot supply anything.
                if row.available_qty == 0:
                    blocked.add(seller_id)
                    continue
                # Quantity fit: the seller is over their declared supply
                # limit and can only ever take part when the BUYER
                # explicitly permits partial fulfilment (Phase 4 E) AND
                # the seller's row supports partials.
                if row.max_supply_qty and demand_qty > row.max_supply_qty \
                        and not (buyer_allows_partial
                                 and row.supports_partial_fulfilment):
                    blocked.add(seller_id)
                elif row.available_qty is not None and demand_qty > row.available_qty \
                        and not (buyer_allows_partial
                                 and row.supports_partial_fulfilment):
                    blocked.add(seller_id)

    return blocked


def get_seller_data(seller_ids, category_id=None):
    """Return list of seller dicts for the given IDs."""
    if not seller_ids:
        return []

    from accounts.models import SellerProfile
    from marketplace.models import (
        Category,
        Offer,
        Order,
        OrderStatus,
        SellerReview,
    )
    from messaging.models import Conversation
    from subscriptions.models import SellerSubscription
    from .models import TrustSnapshot

    seller_ids = list(dict.fromkeys(seller_ids))
    latest_trust = TrustSnapshot.objects.filter(
        seller_id=OuterRef("pk")
    ).order_by("-computed_at").values("total_score")[:1]
    sellers = User.objects.filter(id__in=seller_ids).annotate(
        latest_trust_score=Subquery(latest_trust)
    ).only("id", "email", "first_name", "last_name")
    seller_rows = {seller.id: seller for seller in sellers}
    seller_order = list(seller_rows)

    categories_by_seller = {}
    category_rows = Category.objects.filter(
        buyer_requests__offers__seller_id__in=seller_ids
    ).values_list(
        "buyer_requests__offers__seller_id", "id", "name"
    ).distinct()
    for seller_id, _category_id, name in category_rows:
        categories_by_seller.setdefault(seller_id, []).append(name)

    profiles = SellerProfile.objects.filter(
        user_id__in=seller_ids
    ).prefetch_related("specializations", "secondary_categories")
    profile_by_seller = {profile.user_id: profile for profile in profiles}

    order_stats = Order.objects.filter(seller_id__in=seller_ids).exclude(
        status=OrderStatus.PENDING_PAYMENT
    ).values("seller_id").annotate(
        total=Count("id"),
        completed=Count("id", filter=Q(status=OrderStatus.COMPLETED)),
        disputes=Count("id", filter=Q(status=OrderStatus.DISPUTED)),
        active=Count("id", filter=Q(status__in=ACTIVE_WORKLOAD_STATUSES)),
    )
    if hasattr(Order, "expected_delivery_date"):
        order_stats = order_stats.annotate(
            on_time=Count(
                "id",
                filter=Q(
                    status=OrderStatus.COMPLETED,
                    delivered_at__lte=F("expected_delivery_date"),
                ),
            )
        )
    order_counts = {
        row["seller_id"]: row
        for row in order_stats
    }
    for stats in order_counts.values():
        stats.setdefault("on_time", 0)

    response_totals = {}
    for seller_id, created_at, order_created_at in (
        Offer.objects.filter(seller_id__in=seller_ids, order__isnull=False)
        .values_list("seller_id", "created_at", "order__created_at")
        .iterator(chunk_size=2000)
    ):
        if order_created_at and created_at:
            seconds = (order_created_at - created_at).total_seconds()
            if seconds > 0:
                total, count = response_totals.get(seller_id, (0.0, 0))
                response_totals[seller_id] = (total + seconds, count + 1)

    ratings = {
        row["seller_id"]: row["avg_rating"]
        for row in SellerReview.objects.filter(seller_id__in=seller_ids)
        .values("seller_id")
        .annotate(avg_rating=Avg("rating"))
    }
    conversations = {
        row["seller_id"]: row
        for row in Conversation.objects.filter(seller_id__in=seller_ids)
        .values("seller_id")
        .annotate(
            total=Count("id", distinct=True),
            responded=Count(
                "id",
                filter=Q(messages__isnull=False),
                distinct=True,
            ),
        )
    }
    subscriptions = {}
    for subscription in SellerSubscription.objects.filter(
        seller_id__in=seller_ids,
        status=SellerSubscription.Status.ACTIVE,
    ).select_related("plan").order_by("seller_id", "-start_date"):
        subscriptions.setdefault(subscription.seller_id, subscription.plan.name)

    pricing_offers = Offer.objects.filter(
        seller_id__in=seller_ids,
        order__status=OrderStatus.COMPLETED,
    ).select_related("buyer_request").order_by("-created_at")
    if category_id:
        pricing_offers = pricing_offers.filter(
            buyer_request__category_id=category_id
        )
    pricing_offers = pricing_offers.order_by("seller_id", "-created_at").only(
        "seller_id", "offered_price", "created_at", "buyer_request__quantity"
    ).iterator(chunk_size=2000)
    historical_pricing = {
        seller_id: _historical_pricing_from_offers(list(offers))
        for seller_id, offers in groupby(
            pricing_offers, key=lambda offer: offer.seller_id
        )
    }

    result = []
    for seller_id in seller_order:
        seller = seller_rows.get(seller_id)
        if seller is None:
            continue
        orders = order_counts.get(seller_id, {})
        total_completed = orders.get("completed", 0)
        total_orders = orders.get("total", 0)
        response_total, response_count = response_totals.get(
            seller_id, (0.0, 0)
        )
        conversation_stats = conversations.get(seller_id, {})
        subscription_name = subscriptions.get(seller_id)
        seller_dict = {
            "id": seller.id,
            "name": seller.get_full_name() or seller.email,
            "email": seller.email,
            "categories": categories_by_seller.get(seller.id, []),
            "completed_orders": total_completed,
            "dispute_count": orders.get("disputes", 0),
            "on_time_delivery_rate": round(
                orders.get("on_time", 0) / total_completed * 100, 2
            ) if total_completed else None,
            "avg_response_time_hours": round(
                response_total / response_count / 3600, 2
            ) if response_count else None,
            "trust_score": float(seller.latest_trust_score)
            if seller.latest_trust_score is not None else 50.0,
            "rating": round((ratings.get(seller.id) or 0) / 5 * 100, 1),
            "response_rate": round(
                conversation_stats.get("responded", 0)
                / conversation_stats.get("total", 1) * 100,
                1,
            ) if conversation_stats.get("total", 0) else 0.0,
            "subscription_score": PLAN_TIER_SCORES.get(
                subscription_name, 50
            ) if seller.id in subscriptions else 0,
        }
        total = orders.get("total", 0)
        disputes = orders.get("disputes", 0)
        seller_dict["dispute_rate"] = (
            round(disputes / total * 100, 2) if total else None
        )
        # ── Scoring v2 factor inputs (supplier recommendation) ──────────
        # Additive keys consumed by Matcher._compute_final_score. Legacy
        # keys above are untouched so scoring v2 stays opt-in via weights.
        seller_dict.update(
            _seller_capabilities_from_profile(profile_by_seller.get(seller.id))
        )
        seller_dict.update({
            "active_workload": orders.get("active", 0),
            "completion_rate": round(
                total_completed / total * 100, 2
            ) if total else None,
            "historical_pricing": historical_pricing.get(
                seller.id, _historical_pricing_from_offers([])
            ),
        })
        result.append(seller_dict)
    return result


def _get_seller_categories(seller_id):
    """Return category names this seller has worked in."""
    from marketplace.models import Category
    return list(
        Category.objects.filter(
            buyer_requests__offers__seller_id=seller_id
        ).distinct().values_list("name", flat=True)
    )


def _get_latest_trust_data(seller_id):
    """Fetch the latest trust snapshot from our own model."""
    from .models import TrustSnapshot
    snap = TrustSnapshot.objects.filter(seller_id=seller_id).order_by("-computed_at").first()
    if snap:
        return {"score": float(snap.total_score)}
    return {"score": 50.0}


# Orders that consume the seller's fulfilment capacity (not yet closed).
ACTIVE_WORKLOAD_STATUSES = [
    "escrow_funded",
    "processing",
    "ready_for_delivery",
    "shipped",
    "delivered",
    "awaiting_buyer_confirmation",
]


def _get_basic_order_stats(seller_id):
    """Return basic order stats for a seller."""
    from marketplace.models import Order, OrderStatus
    completed = Order.objects.filter(seller_id=seller_id, status=OrderStatus.COMPLETED)
    total_completed = completed.count()

    on_time = completed.filter(
        delivered_at__lte=F("expected_delivery_date")
    ).count() if hasattr(Order, "expected_delivery_date") else 0

    all_orders = Order.objects.filter(seller_id=seller_id).exclude(
        status=OrderStatus.PENDING_PAYMENT
    )
    total_all = all_orders.count()
    disputes = all_orders.filter(status=OrderStatus.DISPUTED).count()

    on_time_rate = round((on_time / total_completed * 100), 2) if total_completed > 0 else None
    dispute_rate = round((disputes / total_all * 100), 2) if total_all > 0 else None

    # Fulfilment capacity: orders currently occupying seller capacity.
    active = all_orders.filter(
        status__in=ACTIVE_WORKLOAD_STATUSES
    ).count()

    # Successful order completion rate (0–100), None when no history.
    completion_rate = round((total_completed / total_all * 100), 2) if total_all > 0 else None

    avg_response = _calc_avg_response(seller_id)

    return {
        "completed": total_completed,
        "disputes": disputes,
        "on_time_rate": on_time_rate,
        "dispute_rate": dispute_rate,
        "avg_response": avg_response,
        "active": active,
        "completion_rate": completion_rate,
        "total_orders": total_all,
    }


# ── Seller Profile Capabilities (scoring v2 inputs) ────────────────────

def _split_csv(value):
    """Split a comma-separated profile field into cleaned lowercase parts."""
    return [
        part.strip().lower()
        for part in (value or "").split(",")
        if part.strip()
    ]


def _get_seller_capabilities(seller_id):
    """Fetch SellerProfile matching-capability data for one seller.

    Returns a plain dict. All defaults are permissive, so sellers without
    a profile still take part in matching exactly as they did before:
      - location / coverage data: empty (no geographic contribution)
      - specialization / secondary / capacity info: empty lists
      - max_concurrent_orders: None (unlimited)
      - is_accepting_orders: True, availability: available
    """
    from accounts.models import SellerProfile
    profile = SellerProfile.objects.filter(user_id=seller_id).first()
    return _seller_capabilities_from_profile(profile)


def _seller_capabilities_from_profile(profile):
    from accounts.models import SellerProfile

    if profile is None:
        return {
            "location": "",
            "delivery_coverage_areas": [],
            "specialization_ids": [],
            "specialization_names": [],
            "max_concurrent_orders": None,
            "is_accepting_orders": True,
            # Phase 2 supplier-intelligence defaults
            "secondary_category_ids": [],
            "secondary_category_names": [],
            "product_specializations": [],
            "service_specializations": [],
            "customisation_options": [],
            "brands_supplied": [],
            "operating_state": "",
            "operating_city": "",
            "service_area": "",
            "states_served": [],
            "cities_served": [],
            "supports_nationwide": False,
            "availability": SellerProfile.Availability.AVAILABLE,
        }

    specs = list(profile.specializations.all())
    secondary = list(profile.secondary_categories.all())
    availability = profile.availability or SellerProfile.Availability.AVAILABLE
    coverage = _split_csv(profile.delivery_coverage)
    if profile.supports_nationwide and "nationwide" not in coverage:
        coverage.append("nationwide")
    return {
        "location": (profile.location or "").strip(),
        "delivery_coverage_areas": coverage,
        "specialization_ids": [s.id for s in specs],
        "specialization_names": [s.name for s in specs],
        "max_concurrent_orders": profile.max_concurrent_orders,
        "is_accepting_orders": profile.is_accepting_orders,
        # Phase 2 supplier intelligence
        "secondary_category_ids": [s.id for s in secondary],
        "secondary_category_names": [s.name for s in secondary],
        "product_specializations": _split_csv(profile.product_specializations),
        "service_specializations": _split_csv(profile.service_specializations),
        "customisation_options": _split_csv(profile.customisation_options),
        "brands_supplied": _split_csv(profile.brands_supplied),
        "operating_state": (profile.operating_state or "").strip(),
        "operating_city": (profile.operating_city or "").strip(),
        "service_area": (profile.service_area or "").strip(),
        "states_served": _split_csv(profile.states_served),
        "cities_served": _split_csv(profile.cities_served),
        "supports_nationwide": profile.supports_nationwide,
        "availability": availability,
    }


# ── Historical Pricing (scoring v2 input) ──────────────────────────────

def get_seller_historical_pricing(seller_id, category_id=None):
    """Historical pricing derived from COMPLETED transactions only.

    A completed transaction is an offer linked to an order whose status
    is COMPLETED (escrow released and delivery confirmed). Rejected,
    expired and withdrawn offers are quotes the market turned down —
    they are never used as evidence of real selling prices.

    Returns (floats; all keys None/empty when no sample data exists):
      median_price      — median completed selling price in the category
      avg_price         — mean of the same sample (legacy-compatible key)
      min_price/max_price — completed price range
      recent_prices     — the 5 most recent completed prices, newest first
      median_unit_price — median of price ÷ demand quantity (unit pricing)
      quantity_prices   — median price by demand quantity, only for
                          quantities seen at least twice (sufficient data)
      sample_size       — number of completed transactions in the sample
    """
    from marketplace.models import Offer, OrderStatus
    offers = (
        Offer.objects.filter(seller_id=seller_id, order__status=OrderStatus.COMPLETED)
        .select_related("buyer_request")
        .order_by("seller_id", "-created_at")
    )
    if category_id:
        offers = offers.filter(buyer_request__category_id=category_id)

    completed = offers.only(
        "offered_price", "created_at", "buyer_request__quantity"
    )
    return _historical_pricing_from_offers(completed)


def _historical_pricing_from_offers(completed):
    completed = list(completed)
    n = len(completed)
    if n == 0:
        return {
            "median_price": None, "avg_price": None,
            "min_price": None, "max_price": None,
            "recent_prices": [], "median_unit_price": None,
            "quantity_prices": [], "sample_size": 0,
        }

    prices = sorted(Decimal(str(o.offered_price)) for o in completed)
    mid = n // 2
    median_price = prices[mid] if n % 2 else (prices[mid - 1] + prices[mid]) / 2
    avg_price = sum(prices) / n

    unit_prices = []
    for o in completed:
        qty = o.buyer_request.quantity if o.buyer_request_id else 1
        if not qty or qty <= 0:
            qty = 1
        unit_prices.append((Decimal(str(o.offered_price)) / qty, qty))

    unit_sorted = sorted(u for u, _ in unit_prices)
    unit_mid = len(unit_sorted) // 2
    median_unit_price = (
        unit_sorted[unit_mid] if len(unit_sorted) % 2
        else (unit_sorted[unit_mid - 1] + unit_sorted[unit_mid]) / 2
    )

    by_qty = {}
    for price, qty in unit_prices:
        by_qty.setdefault(qty, []).append(price)
    quantity_prices = sorted(
        ({"quantity": qty, "median_unit_price": float(sum(v) / len(v)),
          "sample_size": len(v)}
         for qty, v in by_qty.items() if len(v) >= 2),
        key=lambda r: r["quantity"],
    )

    return {
        "median_price": float(median_price),
        "avg_price": float(avg_price),
        "min_price": float(prices[0]),
        "max_price": float(prices[-1]),
        "recent_prices": [float(Decimal(str(o.offered_price))) for o in completed[:5]],
        "median_unit_price": float(median_unit_price),
        "quantity_prices": quantity_prices,
        "sample_size": n,
    }


def _calc_avg_response(seller_id):
    """Average hours between offer creation and order creation."""
    from marketplace.models import Offer
    offers = Offer.objects.filter(seller_id=seller_id, order__isnull=False).select_related("order")
    total = 0
    count = 0
    for offer in offers:
        if offer.order and hasattr(offer.order, "created_at") and offer.order.created_at:
            delta = (offer.order.created_at - offer.created_at).total_seconds()
            if delta > 0:
                total += delta
                count += 1
    if count == 0:
        return None
    return round(total / count / 3600, 2)


# ── Seller Trust Inputs (deterministic scoring) ────────────────────────

def get_seller_trust_inputs(seller_id):
    """Fetch ALL raw data for trust score computation.

    Returns dict: positive_reviews, negative_reviews, fraud_flags,
    completed_orders, dispute_count, cancellation_rate, is_verified.
    """
    from marketplace.models import Order, OrderStatus, SellerReport, SellerReview

    reviews = SellerReview.objects.filter(seller_id=seller_id)
    positive_reviews = reviews.filter(rating__gte=4).count()
    negative_reviews = reviews.filter(rating__lte=2).count()

    fraud_flags = SellerReport.objects.filter(
        seller_id=seller_id, resolved=False
    ).count()

    all_orders = Order.objects.filter(seller_id=seller_id).exclude(
        status=OrderStatus.PENDING_PAYMENT
    )
    total = all_orders.count()
    completed_orders = all_orders.filter(status=OrderStatus.COMPLETED).count()
    dispute_count = all_orders.filter(status=OrderStatus.DISPUTED).count()
    cancelled_count = all_orders.filter(status=OrderStatus.CANCELLED).count()
    cancellation_rate = round((cancelled_count / total * 100), 2) if total > 0 else 0.0

    is_verified = User.objects.filter(id=seller_id, is_verified=True).exists()

    return {
        "positive_reviews": positive_reviews,
        "negative_reviews": negative_reviews,
        "fraud_flags": fraud_flags,
        "completed_orders": completed_orders,
        "dispute_count": dispute_count,
        "cancellation_rate": cancellation_rate,
        "is_verified": is_verified,
    }


# ── Seller Orders (detailed, for trust engine) ─────────────────────────

def get_seller_orders_data(seller_id):
    """Full order data for trust computation."""
    stats = _get_basic_order_stats(seller_id)
    return {
        "completed_orders": stats["completed"],
        "dispute_count": stats["disputes"],
        "on_time_delivery_rate": stats["on_time_rate"],
        "avg_response_time_hours": stats["avg_response"],
        "dispute_rate": stats["dispute_rate"],
    }


# ── Notifications ──────────────────────────────────────────────────────

def create_notification(seller_id, title, message, reference_id=None):
    """Create a notification in the marketplace app. Returns notification ID."""
    from marketplace.models import Notification
    try:
        notification = Notification.objects.create(
            recipient_id=seller_id,
            type=Notification.Type.MATCH_FOUND,
            title=title,
            message=message,
            reference_id=reference_id,
        )
        return notification.id
    except Exception as e:
        logger.error(f"Failed to create notification for seller#{seller_id}: {e}")
        return None


# ── Rating ──────────────────────────────────────────────────────────────

def get_seller_rating(seller_id):
    """Average review rating for a seller, normalized to 0–100."""
    from marketplace.models import SellerReview
    avg = SellerReview.objects.filter(seller_id=seller_id).aggregate(
        avg_rating=Avg("rating")
    )["avg_rating"]
    return round((avg or 0) / 5 * 100, 1)


# ── Response Rate ───────────────────────────────────────────────────────

def get_seller_response_rate(seller_id):
    """Percentage of conversations where the seller has replied. 0–100."""
    from messaging.models import Conversation
    total = Conversation.objects.filter(seller_id=seller_id).count()
    if total == 0:
        return 0.0
    responded = Conversation.objects.filter(
        seller_id=seller_id, messages__isnull=False
    ).distinct().count()
    return round(responded / total * 100, 1)


# ── Subscription Tier ───────────────────────────────────────────────────

PLAN_TIER_SCORES = {
    "Basic": 25,
    "Pro": 50,
    "Premium": 75,
    "Enterprise": 100,
}


def get_seller_subscription_score(seller_id):
    """Return 0–100 score based on the seller's active subscription plan."""
    from subscriptions.models import SellerSubscription
    sub = SellerSubscription.objects.filter(
        seller_id=seller_id,
        status=SellerSubscription.Status.ACTIVE,
    ).select_related("plan").first()
    if not sub:
        return 0
    return PLAN_TIER_SCORES.get(sub.plan.name, 50)


# ── Config defaults ────────────────────────────────────────────────────

def get_matching_config():
    """Get config as a dict, creating defaults if none exists."""
    from .models import MatchingConfig
    config, _ = MatchingConfig.objects.get_or_create(pk=1)
    return {
        "enable_ai_matching": config.enable_ai_matching,
        "enable_wave_notifications": config.enable_wave_notifications,
        "auto_match_enabled": config.auto_match_enabled,
        "auto_match_min_score": float(config.auto_match_min_score),
        "max_waves_per_demand": config.max_waves_per_demand,
        "wave_interval_minutes": config.wave_interval_minutes,
        "sellers_per_wave": config.sellers_per_wave,
        "trust_score_decay_days": config.trust_score_decay_days,
        # New matching controls
        "matching_enabled": config.matching_enabled,
        "matching_paused": config.matching_paused,
        "threshold_default": float(config.threshold_default),
        "threshold_min": float(config.threshold_min),
        "wave_interval_hours": config.wave_interval_hours,
        # Trust weights
        "review_impact_weight": float(config.review_impact_weight),
        "dispute_penalty_weight": float(config.dispute_penalty_weight),
        "fraud_penalty_weight": float(config.fraud_penalty_weight),
        # Scoring v2 weights (supplier recommendation factors).
        # Defaults reproduce the legacy formula; see MatchingConfig docstring.
        "weight_trust": float(config.weight_trust),
        "weight_feedback": float(config.weight_feedback),
        "weight_delivery": float(config.weight_delivery),
        "weight_response": float(config.weight_response),
        "weight_subscription": float(config.weight_subscription),
        "weight_category_fit": float(config.weight_category_fit),
        "weight_location": float(config.weight_location),
        "weight_budget": float(config.weight_budget),
        "weight_completion": float(config.weight_completion),
        "weight_workload": float(config.weight_workload),
        # Phase 4 eligibility controls
        "budget_tolerance_percent": float(config.budget_tolerance_percent),
        "require_active_subscription": config.require_active_subscription,
        # Phase 10 admin control centre
        "threshold_reduction": float(config.threshold_reduction),
        "reminder_policy": config.reminder_policy,
        "min_threshold_policy": config.min_threshold_policy,
        "capacity_evaluation_enabled": config.capacity_evaluation_enabled,
        "geographic_evaluation_enabled": config.geographic_evaluation_enabled,
        "reputation_ranking_enabled": config.reputation_ranking_enabled,
        "min_trust_score": float(config.min_trust_score),
        "require_identity_verified": config.require_identity_verified,
        "restricted_regions": config.restricted_regions,
        "require_capacity_data": config.require_capacity_data,
        "partial_fulfilment_default": config.partial_fulfilment_default,
        "weight_availability": float(config.weight_availability),
        # AI controls
        "embedding_model": config.embedding_model,
        "similarity_weight": float(config.similarity_weight),
        "semantic_matching_enabled": config.semantic_matching_enabled,
        # Notification controls
        "notif_push_enabled": config.notif_push_enabled,
        "notif_email_enabled": config.notif_email_enabled,
        "notif_rate_limit_per_hour": config.notif_rate_limit_per_hour,
        "notif_spam_mode": config.notif_spam_mode,
    }


# ── Notification Prefs ─────────────────────────────────────────────────

def get_notification_preferences(user_id):
    """Return NotificationPreference dict, creating defaults if none exist."""
    from marketplace.models import NotificationPreference
    prefs, _ = NotificationPreference.objects.get_or_create(user_id=user_id)
    return {
        "channels": prefs.channels,
        "email_enabled": prefs.email_enabled,
        "push_enabled": prefs.push_enabled,
    }


def get_push_subscriptions(user_id):
    """Return list of push subscription dicts for a user."""
    from marketplace.models import PushSubscription
    return list(
        PushSubscription.objects.filter(user_id=user_id).values(
            "id", "endpoint", "p256dh_key", "auth_key"
        )
    )


def get_user_email(user_id):
    """Return email address for a user ID."""
    return User.objects.filter(id=user_id).values_list("email", flat=True).first()


# ── State Machine Transitions ──────────────────────────────────────────

def transition_demand_state(demand_id, new_status, reason=None):
    """Bridge: apply a state machine transition to a demand.

    Returns (state, None) on success, (None, error_msg) on failure.
    """
    from .models import DemandMatchState
    try:
        state = DemandMatchState.objects.get(demand_id=demand_id)
        state.transition_to(new_status, reason=reason)
        return state, None
    except DemandMatchState.DoesNotExist:
        return None, f"DemandMatchState#{demand_id} not found"
    except ValueError as e:
        return None, str(e)
