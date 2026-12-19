"""User-type-aware discovery ranking (Section 10).

Buyers and sellers use discovery for different jobs:

- Buyers discover public, active demands using their interests, followed
  buyers, nearby activity and other discovery signals.
- Sellers discover opportunities that fit their declared business: categories,
  service areas, delivery coverage, price expectations, specialisations and
  current availability.

This module only *orders* demands that are already publicly discoverable.
It never decides, grants or bypasses offer eligibility - the matching engine
and the existing offer permissions stay authoritative, and a recommendation
can never let a seller submit an offer they would otherwise be denied.
"""

import hashlib
from collections import defaultdict
from decimal import Decimal

from django.core.cache import cache
from django.db.models import Count, Q
from django.utils import timezone

from accounts.models import Follow, SellerProfile
from marketplace.models import BuyerRequest, Offer, Order, OrderStatus

from . import scoring
from .config import (
    DEFAULT_FEED_ANONYMOUS_WEIGHTS as ANONYMOUS_WEIGHTS,
    DEFAULT_FEED_BUYER_COLD_WEIGHTS as BUYER_COLD_WEIGHTS,
    DEFAULT_FEED_BUYER_WEIGHTS as BUYER_WEIGHTS,
    DEFAULT_FEED_SELLER_WEIGHTS as SELLER_WEIGHTS,
    effective_weights,
    weighted_sum,
)
from .models import DiscoveryConfig

FEED_CACHE_SECONDS = 120
FEED_CACHE_VERSION_KEY = "discovery:feed:version"
CANDIDATE_POOL = 300

# Stable salt so a viewer's rollout bucket does not reshuffle when an
# administrator saves unrelated configuration.
RANKING_ROLLOUT_SALT = "discovery:feed-ranking:v1"

# Fewer active offers means a less crowded opportunity, which is useful for
# both roles but matters more to sellers choosing where to compete.
COMPETITION_WEIGHT_BUYER = 0.4
COMPETITION_WEIGHT_SELLER = 0.3

DIVERSITY_PENALTY = 4.0
DIVERSITY_SOFT_CAP = 2


def invalidate_feed_cache():
    cache.add(FEED_CACHE_VERSION_KEY, 0, timeout=None)
    cache.incr(FEED_CACHE_VERSION_KEY)

BUDGET_BANDS = {
    "low": (None, Decimal("500")),
    "mid": (Decimal("500"), Decimal("2000")),
    "high": (Decimal("2000"), None),
}
FEED_TABS = ("for-you", "following", "nearby", "latest")

ACTIVE_ORDER_STATUSES = [
    OrderStatus.ESCROW_FUNDED,
    OrderStatus.PROCESSING,
    OrderStatus.READY_FOR_DELIVERY,
    OrderStatus.SHIPPED,
    OrderStatus.DELIVERED,
    OrderStatus.AWAITING_BUYER_CONFIRMATION,
]

# Words that carry no product or location signal and would create false fits.
STOPWORDS = {
    "the", "and", "for", "with", "from", "that", "this", "your", "our",
    "buyer", "seller", "demand", "request", "looking", "need", "needs",
    "product", "products", "service", "services", "supply", "supplies",
}


# ── Shared helpers ───────────────────────────────────────────────────────────


def viewer_role(user):
    """The discovery experience this viewer should receive."""
    if user is None or not getattr(user, "is_authenticated", False):
        return "anonymous"
    if getattr(user, "is_seller", False):
        return "seller"
    if getattr(user, "is_buyer", False):
        return "buyer"
    # Staff and unroled accounts browse the public, non-personalised feed.
    return "anonymous"


def _tokens(*values):
    tokens = set()
    for value in values:
        if not value:
            continue
        if isinstance(value, (list, tuple, set)):
            values_iter = value
        else:
            values_iter = str(value).replace(";", ",").replace("/", ",").split(",")
        for chunk in values_iter:
            for word in str(chunk).lower().split():
                cleaned = "".join(ch for ch in word if ch.isalnum())
                if len(cleaned) >= 3 and cleaned not in STOPWORDS:
                    tokens.add(cleaned)
    return tokens


def _demand_tokens(demand):
    return _tokens(
        demand.title,
        demand.description,
        demand.tags,
        demand.product_specifications,
        demand.brand_preferences,
        demand.customisation_requirements,
        demand.category.name if demand.category_id else "",
    )


def _overlap_score(demand_tokens, reference_tokens, *, base=40.0, per_hit=18.0):
    if not reference_tokens:
        return base + 10.0
    hits = len(demand_tokens & reference_tokens)
    if not hits:
        return base - 10.0
    return min(100.0, base + per_hit * hits)


def _median(values):
    ordered = sorted(values)
    if not ordered:
        return None
    middle = len(ordered) // 2
    if len(ordered) % 2:
        return ordered[middle]
    return (ordered[middle - 1] + ordered[middle]) / 2


def _competition_score(offer_count):
    return max(0.0, 1.0 - min(offer_count or 0, 8) / 8.0) * 100.0


def _weighted(components, weights):
    # ``weighted_sum`` normalises by the configured total, so an admin group
    # that does not add up to exactly 1.0 still produces a 0-100 score.
    return weighted_sum(components, weights)


def ranking_bucket(user):
    """Deterministic 0-99 bucket for a viewer, stable across config edits."""
    identity = f"u{user.pk}" if getattr(user, "is_authenticated", False) else "anon"
    digest = hashlib.sha256(
        f"{RANKING_ROLLOUT_SALT}:{identity}".encode("utf-8")
    ).hexdigest()
    return int(digest[:8], 16) % 100


def ranking_enabled_for(user, config=None):
    """Whether this viewer receives the new ranking on this request.

    ``ranking_enabled`` is the master switch; during a controlled rollout
    ``ranking_rollout_percent`` decides a stable share of viewers. Everyone
    else receives the original newest-first order, so the old behaviour stays
    recoverable without changing data or endpoints.
    """
    config = config or DiscoveryConfig.load()
    if not getattr(config, "ranking_enabled", True):
        return False
    try:
        percent = int(getattr(config, "ranking_rollout_percent", 100) or 0)
    except (TypeError, ValueError):
        percent = 100
    if percent >= 100:
        return True
    if percent <= 0:
        return False
    return ranking_bucket(user) < percent


def feed_mode(user, config=None):
    return "ranked" if ranking_enabled_for(user, config) else "chronological"


def _followed_buyer_ids(user):
    if viewer_role(user) == "anonymous":
        return set()
    return set(
        Follow.objects.filter(follower=user).values_list("following_id", flat=True)
    )


def _buyer_location(user):
    """A buyer has no location field; their own demands reveal their area."""
    if viewer_role(user) != "buyer":
        return ""
    row = (
        BuyerRequest.objects.filter(buyer=user)
        .exclude(location="")
        .values("location")
        .annotate(total=Count("id"))
        .order_by("-total")
        .first()
    )
    return (row["location"] if row else "").strip()


def _buyer_context(user):
    affinity = dict(scoring.category_affinity(user))
    return {
        "role": "buyer",
        "affinity": affinity,
        "affinity_max": max(affinity.values()) if affinity else 0.0,
        "followed": _followed_buyer_ids(user),
        "location_tokens": _tokens(_buyer_location(user)),
    }


def _seller_context(user):
    profile = (
        SellerProfile.objects.filter(user=user)
        .prefetch_related(
            "specializations", "secondary_categories", "category_capacities",
        )
        .first()
    )
    if profile is None:
        return {
            "role": "seller",
            "profile": None,
            "primary": set(),
            "secondary": set(),
            "capacity": {},
            "location_tokens": set(),
            "area_tokens": set(),
            "nationwide": False,
            "specialism_tokens": set(),
            "prices": {},
            "history_categories": set(),
            "accepting": True,
            "availability": SellerProfile.Availability.AVAILABLE,
            "max_concurrent": None,
            "active_orders": 0,
            "followed": _followed_buyer_ids(user),
        }

    primary = {category.id for category in profile.specializations.all()}
    secondary = {category.id for category in profile.secondary_categories.all()}
    capacity = {row.category_id: row for row in profile.category_capacities.all()}

    prices, history_categories = _seller_price_history(user)
    active_orders = Order.objects.filter(
        seller=user, status__in=ACTIVE_ORDER_STATUSES,
    ).count()

    return {
        "role": "seller",
        "profile": profile,
        "primary": primary,
        "secondary": secondary,
        "capacity": capacity,
        "location_tokens": _tokens(
            profile.location, profile.operating_city, profile.operating_state,
            profile.service_area, profile.cities_served, profile.states_served,
        ),
        "area_tokens": _tokens(
            profile.delivery_coverage, profile.cities_served,
            profile.states_served, profile.service_area, profile.location,
        ),
        "nationwide": bool(profile.supports_nationwide),
        "specialism_tokens": _tokens(
            profile.product_specializations, profile.service_specializations,
            profile.brands_supplied, profile.customisation_options,
            profile.business_description, profile.business_name,
            *(category.name for category in profile.specializations.all()),
            *(category.name for category in profile.secondary_categories.all()),
        ),
        "prices": prices,
        "history_categories": history_categories,
        "accepting": profile.is_accepting_orders,
        "availability": profile.availability,
        "max_concurrent": profile.max_concurrent_orders,
        "active_orders": active_orders,
        "followed": _followed_buyer_ids(user),
    }


def _seller_price_history(user):
    """One query: the seller's own quoted prices per category.

    Quotes are the seller's declared market position and are much cheaper to
    read than completed-transaction pricing; they are used only for a ranking
    hint, never for offer validation.
    """
    rows = (
        Offer.objects.filter(seller=user)
        .exclude(status=Offer.Status.WITHDRAWN)
        .order_by("-created_at")
        .values_list("buyer_request__category_id", "offered_price")[:500]
    )
    grouped = defaultdict(list)
    categories = set()
    for category_id, price in rows:
        if not category_id or price is None:
            continue
        categories.add(category_id)
        grouped[category_id].append(float(price))
    return {category_id: _median(values) for category_id, values in grouped.items()}, categories


# ── Component scores ─────────────────────────────────────────────────────────


def _freshness(demand, now):
    return scoring._freshness_score(demand.created_at, 24 * 30, now)


def _engagement(demand, trending, competition_weight):
    trend = trending.get(demand.id, 0.0)
    competition = _competition_score(getattr(demand, "offer_count", 0))
    return trend * (1.0 - competition_weight) + competition * competition_weight


def _location_fit(location_tokens, demand):
    if not location_tokens:
        return 50.0
    demand_tokens = _tokens(demand.location, demand.delivery_destination)
    return 100.0 if demand_tokens & location_tokens else 25.0


def _budget_fit(demand, typical_price):
    if not typical_price:
        return 55.0
    budget = float(demand.budget or 0)
    ratio = budget / typical_price
    if ratio >= 1.0:
        return 100.0
    if ratio >= 0.8:
        return 82.0
    if ratio >= 0.5:
        return 52.0
    return 20.0


def _category_fit(demand, context):
    if demand.category_id in context["primary"]:
        return 100.0
    if demand.category_id in context["capacity"]:
        return 90.0
    if demand.category_id in context["secondary"]:
        return 85.0
    if demand.category_id in context["history_categories"]:
        return 70.0
    return 40.0


def _availability_fit(context):
    if not context["accepting"]:
        return 35.0
    if context["availability"] in (
        SellerProfile.Availability.BUSY,
        SellerProfile.Availability.UNAVAILABLE,
    ):
        return 40.0
    if (
        context["max_concurrent"] is not None
        and context["active_orders"] >= context["max_concurrent"]
    ):
        return 45.0
    if context["availability"] == SellerProfile.Availability.LIMITED_CAPACITY:
        return 85.0
    return 100.0


def _quantity_fit(demand, context):
    row = context["capacity"].get(demand.category_id)
    if row is None:
        return None
    quantity = demand.quantity or 1
    if row.min_order_qty and quantity < row.min_order_qty:
        return 30.0
    if row.max_supply_qty and quantity > row.max_supply_qty and not row.supports_partial_fulfilment:
        return 35.0
    if row.available_qty and quantity > row.available_qty and not row.supports_partial_fulfilment:
        return 40.0
    return 100.0


def _buyer_components(demand, context, now, trending, warm_weights, cold_weights):
    balance = _competition_score(getattr(demand, "offer_count", 0))
    components = {
        "freshness": _freshness(demand, now),
        "engagement": _engagement(demand, trending, COMPETITION_WEIGHT_BUYER),
        "location": _location_fit(context["location_tokens"], demand),
        "balance": balance,
        "relationship": 100.0 if demand.buyer_id in context["followed"] else 0.0,
        "interest": 0.0,
    }
    if context["affinity_max"]:
        components["interest"] = (
            context["affinity"].get(demand.category_id, 0.0)
            / context["affinity_max"]
            * 100.0
        )
    weights = warm_weights if context["affinity_max"] else cold_weights
    return components, weights


def _seller_components(demand, context, now, trending, weights):
    quantity = _quantity_fit(demand, context)
    availability = _availability_fit(context)
    if quantity is not None:
        availability = availability * 0.7 + quantity * 0.3

    components = {
        "category": _category_fit(demand, context),
        "location": _location_fit(context["location_tokens"], demand),
        "delivery": _delivery_fit(context, demand),
        "budget": _budget_fit(demand, context["prices"].get(demand.category_id)),
        "specialisation": _overlap_score(
            _demand_tokens(demand), context["specialism_tokens"],
        ),
        "availability": availability,
        "freshness": _freshness(demand, now),
        "engagement": _engagement(demand, trending, COMPETITION_WEIGHT_SELLER),
        "relationship": 100.0 if demand.buyer_id in context["followed"] else 0.0,
    }
    return components, weights


def _delivery_fit(context, demand):
    destination = _tokens(demand.delivery_destination, demand.location)
    if not destination:
        return 55.0
    if destination & context["area_tokens"]:
        return 100.0
    if context["nationwide"]:
        return 90.0
    return 45.0


def _anonymous_components(demand, now, trending, location_tokens, weights):
    return {
        "freshness": _freshness(demand, now),
        "engagement": _engagement(demand, trending, COMPETITION_WEIGHT_BUYER),
        "location": _location_fit(location_tokens, demand),
        "balance": _competition_score(getattr(demand, "offer_count", 0)),
    }, weights


def _apply_diversity(scored, config=None):
    """Deterministically spread the first page across categories.

    The adjustment is small and applied after scoring, so relevance still
    wins; it only stops one busy category from filling the whole first page.
    Administrators can disable it or tune the cap/penalty in
    ``DiscoveryConfig`` without touching ranking weights.
    """
    config = config or DiscoveryConfig.load()
    ordered = sorted(scored, key=lambda row: (row[0], row[1].created_at), reverse=True)
    if not getattr(config, "diversity_enabled", True):
        return [demand for _, demand in ordered]

    soft_cap = max(1, int(getattr(config, "diversity_soft_cap", DIVERSITY_SOFT_CAP)))
    penalty = max(0.0, float(getattr(config, "diversity_penalty", DIVERSITY_PENALTY)))
    counts = defaultdict(int)
    adjusted = []
    for score, demand in ordered:
        counts[demand.category_id] += 1
        excess = max(0, counts[demand.category_id] - soft_cap)
        adjusted.append((score - penalty * excess, demand))
    adjusted.sort(key=lambda row: (row[0], row[1].created_at), reverse=True)
    return [demand for _, demand in adjusted]


# ── Feed query ───────────────────────────────────────────────────────────────


def _exclude_viewer_noise(queryset, user):
    role = viewer_role(user)
    if role == "anonymous":
        return queryset
    if role == "buyer":
        queryset = queryset.exclude(buyer=user)
    # Prior offers stay discoverable; offer eligibility is enforced on submission.
    # A buyer who blocked the viewer (or vice versa) must not reappear through
    # discovery, even though the demand itself is public.
    return queryset.exclude(
        Q(buyer__blocks_initiated__blocked=user)
        | Q(buyer__blocked_by__blocker=user)
    )


def _apply_budget(queryset, band):
    if band not in BUDGET_BANDS:
        return queryset
    low, high = BUDGET_BANDS[band]
    if low is not None:
        queryset = queryset.filter(budget__gte=low)
    if high is not None:
        queryset = queryset.filter(budget__lte=high)
    return queryset


def _apply_ordering(queryset, ordering):
    if ordering == "created_at":
        return queryset.order_by("created_at")
    if ordering == "-offer_count":
        return queryset.order_by("-offer_count", "-created_at")
    return queryset.order_by("-created_at")


def _cache_key(
    user, tab, category_id, location, budget, search, ordering, config, mode,
    shuffle_seed="",
):
    stamp = getattr(config, "updated_at", None)
    identity = (
        viewer_role(user),
        getattr(user, "pk", None) if viewer_role(user) != "anonymous" else None,
    )
    raw = "|".join(
        str(part) for part in (
            identity, tab, category_id, location.lower(), budget,
            search.lower(), ordering, mode, shuffle_seed,
            stamp.isoformat() if stamp else "default",
            cache.get(FEED_CACHE_VERSION_KEY, 0),
        )
    )
    digest = hashlib.sha256(raw.encode("utf-8")).hexdigest()[:32]
    return f"discovery:feed:{digest}"


def _rank_candidates(candidates, user, tab, location, config):
    now = timezone.now()
    trending = (
        {row["id"]: row["score"] for row in scoring.get_trending(config)}
        if getattr(config, "trending_demands_enabled", True) else {}
    )
    role = viewer_role(user)

    if tab == "latest":
        return candidates

    if role == "seller":
        context = _seller_context(user)
        weights = effective_weights(config.feed_seller_weights, SELLER_WEIGHTS)
        score_fn = lambda demand: _seller_components(
            demand, context, now, trending, weights,
        )
    elif role == "buyer":
        context = _buyer_context(user)
        warm = effective_weights(config.feed_buyer_weights, BUYER_WEIGHTS)
        cold = effective_weights(config.feed_buyer_cold_weights, BUYER_COLD_WEIGHTS)
        score_fn = lambda demand: _buyer_components(
            demand, context, now, trending, warm, cold,
        )
    else:
        location_tokens = _tokens(location)
        weights = effective_weights(
            config.feed_anonymous_weights, ANONYMOUS_WEIGHTS,
        )
        score_fn = lambda demand: _anonymous_components(
            demand, now, trending, location_tokens, weights,
        )

    scored = []
    for demand in candidates:
        components, component_weights = score_fn(demand)
        scored.append((_weighted(components, component_weights), demand))

    if tab == "for-you":
        return _apply_diversity(scored, config)
    scored.sort(key=lambda row: (row[0], row[1].created_at), reverse=True)
    return [demand for _, demand in scored]


def _feed_queryset(
    user, *, tab, category_id=None, location="", budget="", search="",
):
    queryset = _exclude_viewer_noise(scoring.card_queryset(), user)
    if category_id:
        queryset = queryset.filter(category_id=category_id)
    queryset = _apply_budget(queryset, budget)
    if search:
        queryset = queryset.filter(
            Q(title__icontains=search)
            | Q(description__icontains=search)
            | Q(tags__icontains=search)
        )
    if tab == "following":
        followed = _followed_buyer_ids(user)
        if not followed:
            return None
        queryset = queryset.filter(buyer_id__in=followed)
    if tab == "nearby" and not _tokens(location):
        return None
    return queryset


def _candidates(
    user, *, tab, category_id=None, location="", budget="", search="", ordering="",
):
    """The live eligible rows one feed tab may order, newest-first."""
    queryset = _feed_queryset(
        user, tab=tab, category_id=category_id, location=location,
        budget=budget, search=search,
    )
    if queryset is None:
        return None

    if tab == "latest":
        candidates = list(_apply_ordering(queryset, ordering)[:CANDIDATE_POOL])
    else:
        candidates = list(queryset.order_by("-created_at")[:CANDIDATE_POOL])

    if tab == "nearby":
        candidates = [
            demand for demand in candidates
            if _tokens(demand.location, demand.delivery_destination) & _tokens(location)
        ]
    return candidates


def _ordered_feed(
    user,
    *,
    ranked,
    config,
    tab,
    category_id,
    location,
    budget,
    search,
    ordering,
    limit=None,
    use_cache=True,
):
    mode = "ranked" if ranked else "chronological"
    cache_key = _cache_key(
        user, tab, category_id, location, budget, search, ordering, config, mode,
    )
    if use_cache:
        cached_ids = cache.get(cache_key)
        if cached_ids is not None:
            ids = cached_ids[:limit] if limit is not None else cached_ids
            # Re-apply the same live filters the order was built with: a demand
            # fulfilled, blocked or hidden since ranking must drop out without
            # waiting for the cache to expire.
            demands = _exclude_viewer_noise(
                scoring.card_queryset(), user,
            ).filter(id__in=ids)
            by_id = {demand.id: demand for demand in demands}
            return [by_id[demand_id] for demand_id in ids if demand_id in by_id]

    candidates = _candidates(
        user, tab=tab, category_id=category_id, location=location,
        budget=budget, search=search, ordering=ordering,
    )
    if candidates is None:
        return []

    if ranked and tab != "latest":
        ordered = _rank_candidates(candidates, user, tab, location, config)
    elif tab == "latest":
        # ``_candidates`` already applied the requested Latest sort (newest,
        # oldest or most offers); keep it instead of re-sorting by date.
        ordered = list(candidates)
    else:
        # The original feed order: newest first. No diversity adjustment and
        # no learned signals, so the pre-ranking behaviour stays recoverable.
        ordered = sorted(candidates, key=lambda demand: demand.created_at, reverse=True)

    # An empty order is never cached: it cannot be re-hydrated into anything,
    # so a newly approved or unblocked demand would stay invisible for the TTL.
    if use_cache and ordered:
        cache.set(cache_key, [demand.id for demand in ordered], FEED_CACHE_SECONDS)
    return ordered[:limit] if limit is not None else ordered


def _shuffle_ids(ids, seed):
    return sorted(
        ids,
        key=lambda demand_id: (
            hashlib.sha256(f"{seed}:{demand_id}".encode("utf-8")).digest(),
            demand_id,
        ),
    )


def shuffled_feed_ids(
    user,
    *,
    shuffle_seed,
    tab="for-you",
    category_id=None,
    location="",
    budget="",
    search="",
    ordering="",
):
    """Return a stable random order across every live eligible demand id."""
    if (
        not shuffle_seed
        or getattr(user, "is_authenticated", False)
        or tab not in ("for-you", "nearby")
    ):
        raise ValueError("Shuffle requires an anonymous For You or Nearby feed request.")
    if tab not in FEED_TABS:
        raise ValueError(f"Unknown feed tab: {tab}")

    config = DiscoveryConfig.load()
    cache_key = _cache_key(
        user, tab, category_id, location, budget, search, ordering, config,
        "shuffled", shuffle_seed,
    )
    ordered_ids = cache.get(cache_key)
    if ordered_ids is None:
        queryset = _feed_queryset(
            user, tab=tab, category_id=category_id, location=location,
            budget=budget, search=search,
        )
        if queryset is None:
            return []
        if tab == "nearby":
            location_tokens = _tokens(location)
            ids = [
                demand_id
                for demand_id, demand_location, destination in queryset.values_list(
                    "id", "location", "delivery_destination",
                )
                if location_tokens & _tokens(demand_location, destination)
            ]
        else:
            ids = list(queryset.values_list("id", flat=True))
        ordered_ids = _shuffle_ids(ids, shuffle_seed)
        if ordered_ids:
            cache.set(cache_key, ordered_ids, FEED_CACHE_SECONDS)

    queryset = _feed_queryset(
        user, tab=tab, category_id=category_id, location=location,
        budget=budget, search=search,
    )
    if queryset is None:
        return []
    if tab == "nearby":
        location_tokens = _tokens(location)
        live_ids = {
            demand_id
            for demand_id, demand_location, destination in queryset.values_list(
                "id", "location", "delivery_destination",
            )
            if location_tokens & _tokens(demand_location, destination)
        }
    else:
        live_ids = set(queryset.values_list("id", flat=True))
    return [demand_id for demand_id in ordered_ids if demand_id in live_ids]


def hydrate_feed_ids(ids, user):
    """Load only the requested page of already ordered, eligible ids."""
    if not ids:
        return []
    demands = _exclude_viewer_noise(
        scoring.card_queryset(), user,
    ).filter(id__in=ids)
    by_id = {demand.id: demand for demand in demands}
    return [by_id[demand_id] for demand_id in ids if demand_id in by_id]


def feed_demands(
    user,
    *,
    tab="for-you",
    category_id=None,
    location="",
    budget="",
    search="",
    ordering="",
    limit=None,
):
    """Ordered demands for one role-aware feed tab.

    ``tab`` is one of ``for-you``, ``following``, ``nearby`` or ``latest``.
    When the ranking flag is off (or the viewer is outside the rollout share),
    the tab keeps its filters but returns the original newest-first order.
    A ranked tab returns a cached id order for a couple of minutes so that
    page-number pagination stays stable while the underlying data moves.
    Cached IDs are always re-hydrated through the live eligibility query, so
    a fulfilled or hidden demand disappears even while its ID is still cached.
    """
    if tab not in FEED_TABS:
        raise ValueError(f"Unknown feed tab: {tab}")
    config = DiscoveryConfig.load()
    return _ordered_feed(
        user,
        ranked=ranking_enabled_for(user, config),
        config=config,
        tab=tab,
        category_id=category_id,
        location=location,
        budget=budget,
        search=search,
        ordering=ordering,
        limit=limit,
    )


def comparison_orders(
    user,
    *,
    tab="for-you",
    category_id=None,
    location="",
    budget="",
    search="",
    ordering="",
    limit=25,
):
    """Staff comparison: the same candidates in legacy and ranked order.

    Read-only and uncached, so an administrator can review how the new ranking
    reorders the feed before raising the rollout share. Both orders apply the
    caller's filters and the same live eligibility rules as the real feed.
    """
    if tab not in FEED_TABS:
        raise ValueError(f"Unknown feed tab: {tab}")
    config = DiscoveryConfig.load()
    common = {
        "config": config,
        "tab": tab,
        "category_id": category_id,
        "location": location,
        "budget": budget,
        "search": search,
        "ordering": ordering,
        "limit": limit,
        "use_cache": False,
    }
    legacy = _ordered_feed(user, ranked=False, **common)
    ranked = _ordered_feed(user, ranked=True, **common)
    return config, legacy, ranked


def recommended_demands(user, category_id=None, limit=None):
    """Role-aware "For You" list used by the Explore recommended section."""
    return feed_demands(
        user, tab="for-you", category_id=category_id, limit=limit,
    )
