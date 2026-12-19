"""Discovery ranking: what a user sees, never whether a seller may act.

The matching engine (``apps.matching_engine``) stays authoritative for
eligibility. Everything here only orders and selects demands for the Explore
surface, and only from demands that are already publicly open.
"""

import hashlib
from collections import defaultdict
from datetime import timedelta

from django.conf import settings
from django.core.cache import cache
from django.core.exceptions import ObjectDoesNotExist
from django.db import IntegrityError, transaction
from django.db.models import Case, Count, FloatField, Q, Sum, Value, When
from django.utils import timezone

from marketplace.models import BuyerRequest, Category, Offer

from .config import (
    DEFAULT_EXPLORE_WEIGHTS as DIVERSE_RELEVANCE_WEIGHTS,
    effective_weights,
    weighted_sum,
)
from .models import (
    DemandInteraction,
    DiscoveryConfig,
    DiscoveryEvent,
    RecommendationPreference,
)

TRENDING_CACHE_SECONDS = 300
DIVERSE_CACHE_SECONDS = 120
EXPLORE_SECTION_LIMIT = 500

# Weight of each interaction kind inside RecentEngagement. Offer submissions
# are read from the Offer table (not this map) so pre-existing offers count.
ENGAGEMENT_WEIGHTS = {
    DemandInteraction.Kind.DETAIL_VIEW: 1.0,
    DemandInteraction.Kind.SAVE: 3.0,
    DemandInteraction.Kind.SHARE: 2.0,
    DemandInteraction.Kind.ENQUIRY: 3.0,
}
OFFER_ENGAGEMENT_WEIGHT = 5.0
MAX_OFFER_ENGAGEMENT = 20.0

# Preference learning: a 30-day window where each signal is halved every
# two weeks, so recent behaviour outweighs old behaviour without ever
# permanently classifying a user from a single action.
PREFERENCE_WINDOW_DAYS = 30
PREFERENCE_HALF_LIFE_DAYS = 14.0

# Category affinity contributed by DiscoveryEvent kinds. Impressions are weak
# evidence; an explicit category pick or a finished Story says much more.
EVENT_WEIGHTS = {
    DiscoveryEvent.Type.DEMAND_IMPRESSION: 0.2,
    DiscoveryEvent.Type.CATEGORY_SELECTION: 2.0,
    DiscoveryEvent.Type.SEARCH: 1.5,
    DiscoveryEvent.Type.STORY_IMPRESSION: 0.2,
    DiscoveryEvent.Type.STORY_COMPLETION: 1.5,
    DiscoveryEvent.Type.REEL_IMPRESSION: 0.3,
    DiscoveryEvent.Type.REEL_REPLAY: 1.0,
}


# ── Shared eligibility ───────────────────────────────────────────────────────


def visibility_filters(config):
    """Admin-set visibility rules as ORM kwargs, safe with missing values."""
    filters = {}
    try:
        min_budget = config.visibility_min_budget
    except Exception:
        min_budget = 0
    if min_budget and min_budget > 0:
        filters["budget__gte"] = min_budget
    try:
        max_age_days = int(config.visibility_max_demand_age_days or 0)
    except (TypeError, ValueError):
        max_age_days = 0
    if max_age_days > 0:
        filters["created_at__gte"] = timezone.now() - timedelta(days=max_age_days)
    return filters


def eligible_demands():
    """Demands that can appear anywhere in discovery as an active opportunity."""
    return BuyerRequest.objects.filter(
        status=BuyerRequest.Status.OPEN,
        is_public=True,
        moderation_status=BuyerRequest.ModerationStatus.APPROVED,
        **visibility_filters(DiscoveryConfig.load()),
    )


def linked_demand_payload(demand):
    """Compact demand summary embedded in Stories and Reels.

    A closed or non-public demand must never look like an active opportunity,
    so availability is decided here rather than by each surface.
    """
    is_open = demand.status == demand.Status.OPEN
    labels = {
        demand.Status.OPEN: "View demand",
        demand.Status.MATCHED: "Demand matched",
        demand.Status.ACCEPTED: "Demand accepted",
        demand.Status.COMPLETED: "Demand fulfilled",
        demand.Status.CANCELLED: "Demand withdrawn",
    }
    return {
        "id": demand.id,
        "title": demand.title,
        "status": demand.status,
        "status_display": demand.get_status_display(),
        "is_open": is_open,
        "is_available_for_offers": bool(
            is_open and demand.is_public
            and demand.moderation_status == demand.ModerationStatus.APPROVED
        ),
        "action_label": labels.get(demand.status, "View demand"),
        "location": demand.location,
        "category_name": demand.category.name if demand.category_id else None,
    }


def card_queryset():
    """Eligible demands with everything the demand card needs, one query."""
    return (
        eligible_demands()
        .select_related("buyer", "category")
        .prefetch_related("images")
        .annotate(
            offer_count=Count(
                "offers",
                filter=Q(
                    offers__status__in=(Offer.Status.PENDING, Offer.Status.ACCEPTED)
                ),
            )
        )
    )


# ── Interaction ingest ───────────────────────────────────────────────────────


def _client_ip(request):
    """Forwarded headers are only trusted when the deployment opts in."""
    if getattr(settings, "TRUST_X_FORWARDED_FOR", False):
        forwarded = request.META.get("HTTP_X_FORWARDED_FOR", "")
        ip = forwarded.split(",")[0].strip()
        if ip:
            return ip
    return request.META.get("REMOTE_ADDR", "")


def actor_key(request):
    user = getattr(request, "user", None)
    if user is not None and user.is_authenticated:
        return f"u{user.pk}"
    ip = _client_ip(request)
    user_agent = request.META.get("HTTP_USER_AGENT", "")
    digest = hashlib.sha256(f"{ip}|{user_agent}".encode("utf-8")).hexdigest()[:40]
    return f"g{digest}"


def record_interaction(demand, kind, request=None, user=None):
    """Record at most one interaction per actor/kind/demand/day.

    Returns True when a new row was created. The demand owner is ignored:
    browsing or acting on your own demand is not demand from the market.
    """
    if user is None and request is not None:
        user = getattr(request, "user", None)
    if user is not None and not user.is_authenticated:
        user = None
    if user is not None and demand.buyer_id == user.pk:
        return False

    key = actor_key(request) if request is not None else (f"u{user.pk}" if user else "system")
    try:
        _, created = DemandInteraction.objects.get_or_create(
            demand=demand,
            actor_key=key,
            kind=kind,
            day_bucket=timezone.localdate(),
            defaults={"user": user},
        )
    except IntegrityError:
        return False
    return created


def record_event(
    event_type, object_type, object_id=0, request=None, user=None,
    metadata=None, dedupe="",
):
    """Record a discovery event at most once per actor/day.

    ``dedupe`` extends the daily key (for example a normalised search term),
    so two different searches on one day are both kept while repeating the
    same one is not. This is the only place discovery writes the new event
    rows; existing behaviour must keep using its own authoritative records.
    """
    if user is None and request is not None:
        user = getattr(request, "user", None)
    if user is not None and not user.is_authenticated:
        user = None

    key = actor_key(request) if request is not None else (f"u{user.pk}" if user else "system")
    digest = hashlib.sha256(
        f"{event_type}|{object_type}|{object_id}|{dedupe}|{key}|{timezone.localdate()}".encode(
            "utf-8"
        )
    ).hexdigest()
    # get_or_create contains its IntegrityError in a savepoint, so a duplicate
    # is an ordinary "already recorded" result even inside an outer atomic
    # block (offers, moderation approvals) rather than a broken transaction.
    _, created = DiscoveryEvent.objects.get_or_create(
        dedupe_key=digest,
        defaults={
            "user": user,
            "actor_key": key,
            "event_type": event_type,
            "object_type": object_type,
            "object_id": object_id,
            "metadata": metadata or {},
        },
    )
    return created


MAX_SEARCH_QUERY = 120


def record_search(request, query, category_id=None):
    """Keep a truncated, normalised search for signed-in learners only.

    Search text is personal by nature, so it is never stored for anonymous
    visitors. Only the first identical search per day is kept.
    """
    user = getattr(request, "user", None)
    if user is None or not user.is_authenticated:
        return False
    text = " ".join((query or "").split())[:MAX_SEARCH_QUERY]
    if len(text) < 2:
        return False

    matched = category_id
    if not matched:
        needle = text.lower()
        for category in Category.objects.filter(is_active=True).only("id", "name"):
            if category.name.lower() in needle:
                matched = category.id

    return record_event(
        DiscoveryEvent.Type.SEARCH,
        DiscoveryEvent.ObjectType.QUERY,
        object_id=matched or 0,
        request=request,
        metadata={"q": text, "category": matched},
        dedupe=text.lower(),
    )


# ── Preference learning ──────────────────────────────────────────────────────


def _decay(moment, now):
    age_days = max(0.0, (now - moment).total_seconds() / 86400.0)
    return 0.5 ** (age_days / PREFERENCE_HALF_LIFE_DAYS)


def preference_for(user):
    if user is None or not user.is_authenticated:
        return None
    return RecommendationPreference.objects.filter(user=user).first()


def personalisation_enabled(user):
    pref = preference_for(user)
    return pref is None or pref.personalisation_enabled


def preference_window_start(user, now=None):
    """Earliest signal that may influence this user's ranking."""
    now = now or timezone.now()
    start = now - timedelta(days=PREFERENCE_WINDOW_DAYS)
    pref = preference_for(user)
    if pref is not None and pref.reset_at is not None and pref.reset_at > start:
        start = pref.reset_at
    return start


def set_personalisation(user, enabled):
    pref, _ = RecommendationPreference.objects.get_or_create(user=user)
    pref.personalisation_enabled = bool(enabled)
    pref.save(update_fields=["personalisation_enabled", "updated_at"])
    return pref


def reset_preferences(user):
    """Erase this user's behavioural signals and start learning afresh.

    Only discovery tracking is removed. Marketplace facts (demands, offers,
    orders) and social relationships (follows) are not preferences and are
    left untouched; ``reset_at`` guarantees none of their old activity is
    read back into ranking.
    """
    with transaction.atomic():
        DemandInteraction.objects.filter(user=user).delete()
        DiscoveryEvent.objects.filter(user=user).delete()
        pref, _ = RecommendationPreference.objects.get_or_create(user=user)
        pref.reset_at = timezone.now()
        pref.save(update_fields=["reset_at", "updated_at"])
    return pref


def preference_summary(user):
    """What the learner currently believes, for the preferences screen."""
    pref = preference_for(user)
    now = timezone.now()
    start = preference_window_start(user, now)

    affinity = category_affinity(user)
    ranked = sorted(affinity.items(), key=lambda item: item[1], reverse=True)[:5]
    categories = Category.objects.in_bulk([category_id for category_id, _ in ranked])
    interests = [
        {
            "category_id": category_id,
            "name": categories[category_id].name if category_id in categories else "Category",
            "score": round(score, 2),
        }
        for category_id, score in ranked
    ]

    interactions = DemandInteraction.objects.filter(user=user, created_at__gte=start)
    events = DiscoveryEvent.objects.filter(user=user, created_at__gte=start)
    config = DiscoveryConfig.load()
    return {
        "personalisation_enabled": pref.personalisation_enabled if pref else True,
        "personalisation_globally_enabled": bool(
            getattr(config, "behavioural_personalisation_enabled", True)
        ),
        "reset_at": pref.reset_at if pref else None,
        "window_days": PREFERENCE_WINDOW_DAYS,
        "half_life_days": PREFERENCE_HALF_LIFE_DAYS,
        "interests": interests,
        "signals": {
            "detail_views": interactions.filter(kind=DemandInteraction.Kind.DETAIL_VIEW).count(),
            "saves": interactions.filter(kind=DemandInteraction.Kind.SAVE).count(),
            "offers": Offer.objects.filter(seller=user, created_at__gte=start).count(),
            "category_selections": events.filter(
                event_type=DiscoveryEvent.Type.CATEGORY_SELECTION
            ).count(),
            "searches": events.filter(event_type=DiscoveryEvent.Type.SEARCH).count(),
        },
    }


# ── Trending ─────────────────────────────────────────────────────────────────


def _weighted_engagement_expression():
    return Sum(
        Case(
            *[
                When(kind=kind, then=Value(weight))
                for kind, weight in ENGAGEMENT_WEIGHTS.items()
            ],
            default=Value(0.0),
            output_field=FloatField(),
        )
    )


def _interaction_window(demand_ids, start, end):
    rows = (
        DemandInteraction.objects.filter(
            demand_id__in=demand_ids, created_at__gte=start, created_at__lt=end
        )
        .values("demand_id")
        .annotate(
            engagement=_weighted_engagement_expression(),
            unique_actors=Count("actor_key", distinct=True),
        )
    )
    return {
        row["demand_id"]: {
            "engagement": float(row["engagement"] or 0.0),
            "unique_actors": row["unique_actors"] or 0,
        }
        for row in rows
    }


def _offer_window(demand_ids, start, end):
    rows = (
        Offer.objects.filter(
            buyer_request_id__in=demand_ids, created_at__gte=start, created_at__lt=end
        )
        .exclude(status=Offer.Status.WITHDRAWN)
        .values("buyer_request_id")
        .annotate(sellers=Count("seller_id", distinct=True), offers=Count("id"))
    )
    return {
        row["buyer_request_id"]: {
            "sellers": row["sellers"] or 0,
            "offers": row["offers"] or 0,
        }
        for row in rows
    }


def _freshness_score(created_at, half_life_hours, now):
    age_hours = max(0.0, (now - created_at).total_seconds() / 3600.0)
    half_life = max(1.0, float(half_life_hours))
    return 100.0 * (0.5 ** (age_hours / half_life))


def _trending_weights(config):
    pairs = [
        (config.trending_engagement_weight, "engagement"),
        (config.trending_unique_weight, "unique"),
        (config.trending_offer_weight, "offer"),
        (config.trending_growth_weight, "growth"),
        (config.trending_freshness_weight, "freshness"),
    ]
    total = sum(max(0.0, weight) for weight, _ in pairs)
    if total <= 0:
        total = 1.0
    return [(name, max(0.0, weight) / total) for weight, name in pairs]


def _compute_trending(config):
    now = timezone.now()
    recent_start = now - timedelta(hours=config.recent_window_hours)
    prior_start = recent_start - timedelta(hours=config.growth_window_hours)

    # Only recently published or recently active demands are candidates;
    # lifetime totals alone can never keep an old demand trending.
    candidate_ids = list(
        eligible_demands()
        .filter(
            Q(created_at__gte=recent_start)
            | Q(discovery_interactions__created_at__gte=recent_start)
            | Q(offers__created_at__gte=recent_start)
        )
        .distinct()
        .order_by("-created_at")
        .values_list("id", flat=True)[: config.max_trending_candidates]
    )
    if not candidate_ids:
        return []

    demands = {
        demand.id: demand
        for demand in eligible_demands().filter(id__in=candidate_ids)
    }
    recent = _interaction_window(candidate_ids, recent_start, now)
    prior = _interaction_window(candidate_ids, prior_start, recent_start)
    recent_offers = _offer_window(candidate_ids, recent_start, now)
    prior_offers = _offer_window(candidate_ids, prior_start, recent_start)

    stats = {}
    try:
        min_actors = max(1, int(config.min_trending_engagement or 1))
    except (TypeError, ValueError):
        min_actors = 1
    for demand_id in candidate_ids:
        if demand_id not in demands:
            continue
        r = recent.get(demand_id, {"engagement": 0.0, "unique_actors": 0})
        p = prior.get(demand_id, {"engagement": 0.0, "unique_actors": 0})
        ro = recent_offers.get(demand_id, {"sellers": 0, "offers": 0})
        po = prior_offers.get(demand_id, {"sellers": 0, "offers": 0})

        offer_engagement = min(ro["offers"] * OFFER_ENGAGEMENT_WEIGHT, MAX_OFFER_ENGAGEMENT)
        prior_offer_engagement = min(po["offers"] * OFFER_ENGAGEMENT_WEIGHT, MAX_OFFER_ENGAGEMENT)
        recent_total = r["engagement"] + offer_engagement
        prior_total = p["engagement"] + prior_offer_engagement

        # Trending needs current activity. A brand-new demand with no
        # engagement yet belongs in "Recently published", not "Trending".
        if recent_total <= 0:
            continue

        # Administrators can raise the floor so a single view cannot make a
        # demand trend. Distinct actors include offer senders, so an
        # offer-only demand still qualifies under the default of 1.
        if max(r["unique_actors"], ro["sellers"]) < min_actors:
            continue

        growth_ratio = (recent_total - prior_total) / max(prior_total, 10.0)
        stats[demand_id] = {
            "engagement": r["engagement"] + offer_engagement,
            "unique": float(r["unique_actors"]),
            "sellers": float(ro["sellers"]),
            "growth": min(max(growth_ratio, 0.0), 2.0) / 2.0 * 100.0,
            "freshness": _freshness_score(
                demands[demand_id].created_at, config.freshness_half_life_hours, now
            ),
        }

    if not stats:
        return []

    maximums = {
        key: max(values[key] for values in stats.values()) or 1.0
        for key in ("engagement", "unique", "sellers")
    }
    weights = _trending_weights(config)

    scored = []
    for demand_id, values in stats.items():
        components = {
            "engagement": values["engagement"] / maximums["engagement"] * 100.0,
            "unique": values["unique"] / maximums["unique"] * 100.0,
            "offer": values["sellers"] / maximums["sellers"] * 100.0,
            "growth": values["growth"],
            "freshness": values["freshness"],
        }
        score = sum(components[name] * weight for name, weight in weights)
        scored.append(
            {
                "id": demand_id,
                "score": round(score, 2),
                "created_at": demands[demand_id].created_at,
            }
        )

    scored.sort(key=lambda row: (row["score"], row["created_at"]), reverse=True)
    return scored


def get_trending(config=None):
    """Ordered [{"id", "score", ...}] list, cached for a few minutes."""
    config = config or DiscoveryConfig.load()
    if not getattr(config, "trending_demands_enabled", True):
        # Nothing is deleted: switching trending back on restores it from the
        # same interaction history on the next request.
        return []
    stamp = getattr(config, "updated_at", None)
    cache_key = f"discovery:trending:{stamp.isoformat() if stamp else 'default'}"
    data = cache.get(cache_key)
    if data is None:
        data = _compute_trending(config)
        cache.set(cache_key, data, TRENDING_CACHE_SECONDS)
    return data


# ── Explore sections ─────────────────────────────────────────────────────────


def profile_location(user):
    """The viewer's own area, from whichever role profile records one.

    Sellers declare a business location. Buyers have no location field, so
    their most recent own demand is the only honest hint available.
    """
    if user is None or not user.is_authenticated:
        return ""
    try:
        profile = user.seller_profile
    except ObjectDoesNotExist:
        profile = None
    if profile is not None:
        location = (profile.location or "").split(",")[0].strip()
        if location:
            return location
        return (profile.operating_city or "").strip()

    own_demand = (
        BuyerRequest.objects.filter(buyer=user)
        .exclude(location="")
        .only("location")
        .order_by("-created_at")
        .first()
    )
    if own_demand is None:
        return ""
    return (own_demand.location or "").split(",")[0].strip()


def trending_demands(category_id=None, limit=None):
    rows = get_trending()
    if not rows:
        return []
    ids = [row["id"] for row in rows]
    if limit is not None:
        ids = ids[:limit]
    demands = card_queryset().filter(id__in=ids)
    if category_id:
        demands = demands.filter(category_id=category_id)
    by_id = {demand.id: demand for demand in demands}
    return [by_id[demand_id] for demand_id in ids if demand_id in by_id]


def recent_demands(category_id=None, limit=None):
    """Newest eligible demands; a queryset so callers can page in SQL."""
    qs = card_queryset().order_by("-created_at")
    if category_id:
        qs = qs.filter(category_id=category_id)
    return qs[: limit or EXPLORE_SECTION_LIMIT]


def near_you_demands(location, category_id=None, limit=None):
    location = (location or "").strip()
    if not location:
        return []
    qs = (
        card_queryset()
        .exclude(location="")
        .filter(location__icontains=location)
        .order_by("-created_at")
    )
    if category_id:
        qs = qs.filter(category_id=category_id)
    return qs[: limit or EXPLORE_SECTION_LIMIT]


def _interaction_affinity(user, start, now):
    """Time-decayed category weights from recent demand interactions."""
    rows = (
        DemandInteraction.objects.filter(user=user, created_at__gte=start)
        .values("demand__category_id", "kind", "created_at")
    )
    affinity = defaultdict(float)
    for row in rows:
        category_id = row["demand__category_id"]
        if not category_id:
            continue
        weight = ENGAGEMENT_WEIGHTS.get(row["kind"], 1.0)
        affinity[category_id] += weight * _decay(row["created_at"], now)
    return affinity


def _event_affinity(user, start, now):
    """Category weights from impressions, searches, category picks and media."""
    rows = list(
        DiscoveryEvent.objects.filter(user=user, created_at__gte=start).values(
            "event_type", "object_type", "object_id", "metadata", "created_at"
        )
    )
    if not rows:
        return defaultdict(float)

    demand_ids = {
        row["object_id"]
        for row in rows
        if row["object_type"] == DiscoveryEvent.ObjectType.DEMAND
    }
    story_ids = {
        row["object_id"]
        for row in rows
        if row["object_type"] == DiscoveryEvent.ObjectType.STORY
    }
    reel_ids = {
        row["object_id"]
        for row in rows
        if row["object_type"] == DiscoveryEvent.ObjectType.REEL
    }

    demand_categories = dict(
        BuyerRequest.objects.filter(id__in=demand_ids).values_list("id", "category_id")
    )
    story_categories = {}
    if story_ids:
        from stories.models import Story

        story_categories = dict(
            Story.objects.filter(id__in=story_ids).values_list("id", "demand__category_id")
        )
    reel_categories = {}
    if reel_ids:
        from reels.models import Reel

        reel_categories = dict(
            Reel.objects.filter(id__in=reel_ids).values_list("id", "demand__category_id")
        )

    object_maps = {
        DiscoveryEvent.ObjectType.DEMAND: demand_categories,
        DiscoveryEvent.ObjectType.STORY: story_categories,
        DiscoveryEvent.ObjectType.REEL: reel_categories,
    }

    affinity = defaultdict(float)
    for row in rows:
        weight = EVENT_WEIGHTS.get(row["event_type"], 0.0)
        if weight <= 0:
            continue
        if row["object_type"] == DiscoveryEvent.ObjectType.CATEGORY:
            category_id = row["object_id"]
        elif row["object_type"] == DiscoveryEvent.ObjectType.QUERY:
            meta = row["metadata"] if isinstance(row["metadata"], dict) else {}
            category_id = meta.get("category")
        else:
            category_id = object_maps.get(row["object_type"], {}).get(row["object_id"])
        if category_id:
            affinity[category_id] += weight * _decay(row["created_at"], now)
    return affinity


def category_affinity(user):
    """Blend of what the user posts about, engages with and has offered on.

    All sources are decayed inside a 30-day window and ignored entirely when
    the user has switched personalisation off, reset their preferences, or an
    administrator has disabled behavioural personalisation platform-wide. The
    stored signals are kept in every case.
    """
    affinity = defaultdict(float)
    if user is None or not user.is_authenticated:
        return affinity
    if not personalisation_enabled(user):
        return affinity
    if not getattr(DiscoveryConfig.load(), "behavioural_personalisation_enabled", True):
        return affinity

    now = timezone.now()
    start = preference_window_start(user, now)

    for created_at, category_id in (
        BuyerRequest.objects.filter(buyer=user, created_at__gte=start)
        .values_list("created_at", "category_id")
    ):
        if category_id:
            affinity[category_id] += 2.0 * _decay(created_at, now)

    for category_id, weight in _interaction_affinity(user, start, now).items():
        affinity[category_id] += weight

    for created_at, category_id in (
        Offer.objects.filter(seller=user, created_at__gte=start)
        .values_list("created_at", "buyer_request__category_id")
    ):
        if category_id:
            affinity[category_id] += 3.0 * _decay(created_at, now)

    for category_id, weight in _event_affinity(user, start, now).items():
        affinity[category_id] += weight

    return affinity


def recommended_demands(user, category_id=None, limit=None):
    """Role-aware "For You" demands (see ``discovery.ranking``).

    Kept here so existing imports keep working; the buyer and seller scoring
    paths live in one place instead of diverging.
    """
    from . import ranking

    return ranking.recommended_demands(user, category_id, limit=limit)


def _explored_category_ids(user):
    if user is None or not user.is_authenticated or not personalisation_enabled(user):
        return set()
    if not getattr(DiscoveryConfig.load(), "behavioural_personalisation_enabled", True):
        return set()
    start = preference_window_start(user)
    return set(
        DemandInteraction.objects.filter(user=user, created_at__gte=start).values_list(
            "demand__category_id", flat=True
        )
    )


# Diversity balance (Section 11). Relevance slots use learned interest,
# trending activity, freshness and location; exploration slots come from
# categories absent from the viewer's preference window. Nothing is random.
DIVERSE_RELEVANCE_WEIGHTS = {
    "interest": 0.30,
    "trending": 0.25,
    "freshness": 0.20,
    "location": 0.25,
}
DIVERSE_CANDIDATE_LIMIT = 500


def _location_matches(location, demand):
    hint = (location or "").strip().lower()
    if not hint:
        return False
    haystack = " ".join(
        part for part in (demand.location, demand.delivery_destination) if part
    ).lower()
    return hint in haystack


def _diverse_relevance(demand, *, now, config, affinity, trending, location):
    components = {
        "interest": min(100.0, affinity.get(demand.category_id, 0.0) * 10.0),
        "trending": float(trending.get(demand.id, 0.0)),
        "freshness": _freshness_score(
            demand.created_at, config.freshness_half_life_hours, now,
        ),
        "location": 100.0 if _location_matches(location, demand) else 0.0,
    }
    weights = effective_weights(
        getattr(config, "explore_weights", None), DIVERSE_RELEVANCE_WEIGHTS,
    )
    return weighted_sum(components, weights)


def _category_rows(scored):
    """Bucket scored demands by category, both ordered by relevance."""
    buckets = defaultdict(list)
    for score, demand in scored:
        buckets[demand.category_id].append((score, demand))
    for bucket in buckets.values():
        bucket.sort(key=lambda row: (row[0], row[1].created_at), reverse=True)
    order = sorted(
        buckets,
        key=lambda cid: (buckets[cid][0][0], buckets[cid][0][1].created_at),
        reverse=True,
    )
    return buckets, order


def _round_robin(buckets, order):
    """Interleave categories so one busy category cannot fill the group."""
    rows = []
    index = 0
    while True:
        progressed = False
        for cid in order:
            bucket = buckets[cid]
            if index < len(bucket):
                rows.append(bucket[index][1])
                progressed = True
        if not progressed:
            return rows
        index += 1


def _merge_exploration(fresh, familiar, ratio):
    """Deterministically reserve ``ratio`` of slots for fresh categories."""
    ratio = min(1.0, max(0.0, float(ratio)))
    merged = []
    fresh_taken = 0
    fresh_index = 0
    familiar_index = 0
    while fresh_index < len(fresh) or familiar_index < len(familiar):
        target = (len(merged) + 1) * ratio
        take_fresh = fresh_index < len(fresh) and (
            familiar_index >= len(familiar) or fresh_taken < target
        )
        if take_fresh:
            merged.append(fresh[fresh_index])
            fresh_index += 1
            fresh_taken += 1
        else:
            merged.append(familiar[familiar_index])
            familiar_index += 1
    return merged


def _diverse_candidates(user, category_id=None, *, lightweight=False):
    qs = (
        eligible_demands().only(
            "id", "category_id", "created_at", "location", "delivery_destination",
        )
        if lightweight else card_queryset()
    )
    if user is not None and user.is_authenticated:
        qs = qs.exclude(buyer=user)
    if category_id:
        qs = qs.filter(category_id=category_id)
    return qs.order_by("-created_at")


def _diverse_cache_key(user, category_id, config):
    stamp = getattr(config, "updated_at", None)
    viewer = f"u{user.pk}" if user is not None and user.is_authenticated else "anon"
    return (
        f"discovery:diverse:{viewer}:{category_id or 0}:"
        f"{stamp.isoformat() if stamp else 'default'}"
    )


def _compute_diverse_ids(user, category_id, config):
    rows = list(
        _diverse_candidates(user, category_id, lightweight=True)[
            :DIVERSE_CANDIDATE_LIMIT
        ]
    )
    if not rows:
        return []

    now = timezone.now()
    explored = _explored_category_ids(user)
    affinity = category_affinity(user)
    trending = {row["id"]: row["score"] for row in get_trending(config)}
    location = profile_location(user)
    scored = [
        (
            _diverse_relevance(
                demand,
                now=now,
                config=config,
                affinity=affinity,
                trending=trending,
                location=location,
            ),
            demand,
        )
        for demand in rows
    ]

    buckets, order = _category_rows(scored)
    fresh_order = [cid for cid in order if cid not in explored]
    familiar_order = [cid for cid in order if cid in explored]
    fresh = _round_robin(buckets, fresh_order)
    familiar = _round_robin(buckets, familiar_order)
    merged = _merge_exploration(
        fresh,
        familiar,
        getattr(config, "diversity_exploration_ratio", 0.5),
    )
    return [demand.id for demand in merged]


def diverse_demands(user, category_id=None, limit=None):
    """Explore's controlled-diversity section.

    Ranking works on a lightweight, capped candidate pool. Only the returned
    IDs are expanded into full cards, and the ordered IDs are cached briefly.
    A demand that stops being eligible (fulfilled, hidden, withdrawn) is
    filtered out when the cached order is hydrated, never served from stale
    object state.
    """
    config = DiscoveryConfig.load()
    if not getattr(config, "diversity_enabled", True):
        qs = _diverse_candidates(user, category_id)
        return list(qs[: limit or DIVERSE_CANDIDATE_LIMIT])

    cache_key = _diverse_cache_key(user, category_id, config)
    ids = cache.get(cache_key)
    if ids is None:
        ids = _compute_diverse_ids(user, category_id, config)
        # As elsewhere, an empty order is not cached: it cannot be
        # re-hydrated, so a newly approved demand would stay hidden.
        if ids:
            cache.set(cache_key, ids, DIVERSE_CACHE_SECONDS)
    if not ids:
        return []
    if limit is not None:
        ids = ids[:limit]

    qs = card_queryset().filter(id__in=ids)
    if user is not None and user.is_authenticated:
        qs = qs.exclude(buyer=user)
    if category_id:
        qs = qs.filter(category_id=category_id)
    by_id = {demand.id: demand for demand in qs}
    return [by_id[demand_id] for demand_id in ids if demand_id in by_id]


def category_discovery():
    visibility = visibility_filters(DiscoveryConfig.load())
    counts = (
        Category.objects.filter(is_active=True)
        .annotate(
            demand_count=Count(
                "buyer_requests",
                filter=Q(
                    buyer_requests__status=BuyerRequest.Status.OPEN,
                    buyer_requests__is_public=True,
                    buyer_requests__moderation_status=BuyerRequest.ModerationStatus.APPROVED,
                    **{
                        f"buyer_requests__{key}": value
                        for key, value in visibility.items()
                    },
                ),
            )
        )
        .order_by("-demand_count", "name")
    )
    return [
        {
            "id": category.id,
            "name": category.name,
            "slug": category.slug,
            "parent": category.parent_id,
            "count": category.demand_count,
        }
        for category in counts
    ]


def location_discovery(limit=20):
    rows = (
        eligible_demands()
        .exclude(location="")
        .values("location")
        .annotate(count=Count("id"))
        .order_by("-count", "location")[:limit]
    )
    return [{"name": row["location"], "count": row["count"]} for row in rows]
