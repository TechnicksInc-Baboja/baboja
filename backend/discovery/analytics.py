"""Discovery diversity monitoring (Section 11).

Compares demands surfaced by Explore's ``diverse`` section with demands
impressed anywhere else, using the records each behaviour already owns:
interactions, offers and completed orders. This is an attribution view
(diversity-surfaced vs other-surfaced), not a causal claim, and it never
reads private message content or personal data.
"""

from datetime import timedelta

from django.db.models import Count, Min
from django.utils import timezone

from marketplace.models import BuyerRequest, Offer, Order, OrderStatus

from .models import DemandInteraction, DiscoveryEvent

MEANINGFUL_INTERACTIONS = (
    DemandInteraction.Kind.DETAIL_VIEW,
    DemandInteraction.Kind.SAVE,
    DemandInteraction.Kind.SHARE,
    DemandInteraction.Kind.ENQUIRY,
)
MAX_WINDOW_DAYS = 365


def _rate(value, demand_count):
    if not demand_count:
        return 0.0
    return round(value * 100.0 / demand_count, 1)


def _metrics(demand_ids, since):
    ids = list(demand_ids)
    empty = {
        "demands": len(ids),
        "engaged_demands": 0,
        "engagement_rate": 0.0,
        "interactions": {kind: 0 for kind in MEANINGFUL_INTERACTIONS},
        "offers": 0,
        "offer_rate": 0.0,
        "completed_orders": 0,
        "completion_rate": 0.0,
    }
    if not ids:
        return empty

    interactions = DemandInteraction.objects.filter(
        demand_id__in=ids,
        created_at__gte=since,
        kind__in=MEANINGFUL_INTERACTIONS,
    )
    engaged = interactions.values("demand_id").distinct().count()
    by_kind = empty["interactions"].copy()
    for row in interactions.values("kind").annotate(total=Count("id")):
        by_kind[row["kind"]] = row["total"]

    offers = Offer.objects.filter(
        buyer_request_id__in=ids, created_at__gte=since,
    ).count()
    completed = Order.objects.filter(
        buyer_request_id__in=ids,
        status=OrderStatus.COMPLETED,
        completed_at__gte=since,
    ).count()

    return {
        "demands": len(ids),
        "engaged_demands": engaged,
        "engagement_rate": _rate(engaged, len(ids)),
        "interactions": by_kind,
        "offers": offers,
        "offer_rate": _rate(offers, len(ids)),
        "completed_orders": completed,
        "completion_rate": _rate(completed, len(ids)),
    }


def _delta(diverse_value, other_value, other_demands):
    if not other_demands:
        return None
    return round(diverse_value - other_value, 1)


def diversity_report(days=30):
    window = max(1, min(int(days or 30), MAX_WINDOW_DAYS))
    since = timezone.now() - timedelta(days=window)

    impressions = DiscoveryEvent.objects.filter(
        event_type=DiscoveryEvent.Type.DEMAND_IMPRESSION,
        object_type=DiscoveryEvent.ObjectType.DEMAND,
        created_at__gte=since,
    )
    diverse_impressions = impressions.filter(metadata__surface="diverse")
    diverse_ids = set(
        diverse_impressions.values_list("object_id", flat=True).distinct()
    )
    all_ids = set(impressions.values_list("object_id", flat=True).distinct())
    other_ids = all_ids - diverse_ids

    diverse = {
        "impressions": diverse_impressions.count(),
        **_metrics(diverse_ids, since),
    }
    other = {
        "impressions": impressions.filter(object_id__in=other_ids).count(),
        **_metrics(other_ids, since),
    }

    return {
        "window_days": window,
        "since": since.isoformat(),
        "diverse": diverse,
        "other": other,
        "comparison": {
            "engagement_rate_delta": _delta(
                diverse["engagement_rate"], other["engagement_rate"],
                other["demands"],
            ),
            "offer_rate_delta": _delta(
                diverse["offer_rate"], other["offer_rate"], other["demands"],
            ),
            "completion_rate_delta": _delta(
                diverse["completion_rate"], other["completion_rate"],
                other["demands"],
            ),
        },
    }


# ── Administrative discovery analytics (Section 13) ─────────────────────────
#
# Every conversion figure below is correlation, not causation. Discovery
# cannot prove it caused an order: a buyer may have found the demand through
# search, a matching notification or the seller's own outreach. Figures are
# labelled accordingly instead of being presented as attributed revenue.

ATTRIBUTION_NOTE = (
    "Correlational only. Discovery records show that a demand was surfaced "
    "and later converted; they do not prove discovery caused the conversion."
)
COMPLETED_ATTRIBUTION_NOTE = (
    "Limited attribution: counts completed orders on demands that had been "
    "impressed through discovery before completion, but cannot rule out "
    "search, matching notifications or direct outreach."
)
GROUP_LIMIT = 15


def _percent(value, total):
    if not total:
        return 0.0
    return round(value * 100.0 / total, 1)


def _surface_breakdown(impressions):
    rows = impressions.values("metadata__surface").annotate(total=Count("id"))
    counts = {}
    for row in rows:
        counts[row["metadata__surface"] or "unattributed"] = row["total"]
    return counts


def _group_performance(demand_ids, since, *, grouped, label):
    """Impressions, engagement, offers and completions per category/location."""
    ids = list(demand_ids)
    if not ids:
        return []

    demand_rows = list(
        BuyerRequest.objects.filter(id__in=ids).values(
            "id", "category_id", "category__name", "location",
        )
    )
    categories = {row["id"]: row["category__name"] or "Uncategorised" for row in demand_rows}
    locations = {
        row["id"]: (row["location"] or "").strip() or "Unknown" for row in demand_rows
    }
    label_for = categories if grouped == "category" else locations

    impressions = {
        row["object_id"]: row["total"]
        for row in DiscoveryEvent.objects.filter(
            event_type=DiscoveryEvent.Type.DEMAND_IMPRESSION,
            object_type=DiscoveryEvent.ObjectType.DEMAND,
            object_id__in=ids,
            created_at__gte=since,
        )
        .values("object_id")
        .annotate(total=Count("id"))
    }
    interactions = {
        row["demand_id"]: row["total"]
        for row in DemandInteraction.objects.filter(
            demand_id__in=ids,
            created_at__gte=since,
            kind__in=MEANINGFUL_INTERACTIONS,
        )
        .values("demand_id")
        .annotate(total=Count("id"))
    }
    offers = {
        row["buyer_request_id"]: row["total"]
        for row in Offer.objects.filter(
            buyer_request_id__in=ids, created_at__gte=since,
        )
        .exclude(status=Offer.Status.WITHDRAWN)
        .values("buyer_request_id")
        .annotate(total=Count("id"))
    }
    completed = {
        row["buyer_request_id"]: row["total"]
        for row in Order.objects.filter(
            buyer_request_id__in=ids,
            status=OrderStatus.COMPLETED,
            completed_at__gte=since,
        )
        .values("buyer_request_id")
        .annotate(total=Count("id"))
    }

    buckets = {}
    for demand_id in ids:
        key = label_for.get(demand_id, "Unknown")
        bucket = buckets.setdefault(key, {
            label: key,
            "demands": 0,
            "impressions": 0,
            "interactions": 0,
            "offers": 0,
            "completed_orders": 0,
        })
        bucket["demands"] += 1
        bucket["impressions"] += impressions.get(demand_id, 0)
        bucket["interactions"] += interactions.get(demand_id, 0)
        bucket["offers"] += offers.get(demand_id, 0)
        bucket["completed_orders"] += completed.get(demand_id, 0)

    rows = sorted(buckets.values(), key=lambda row: row["impressions"], reverse=True)
    for row in rows:
        row["engagement_rate"] = _percent(row["interactions"], row["demands"])
        row["offer_rate"] = _percent(row["offers"], row["demands"])
    return rows[:GROUP_LIMIT]


def discovery_report(days=30):
    """Administrative performance view for every discovery surface."""
    from reels.models import ReelSave, ReelShare, ReelView
    from stories.models import StoryView

    window = max(1, min(int(days or 30), MAX_WINDOW_DAYS))
    since = timezone.now() - timedelta(days=window)

    impressions = DiscoveryEvent.objects.filter(
        event_type=DiscoveryEvent.Type.DEMAND_IMPRESSION,
        object_type=DiscoveryEvent.ObjectType.DEMAND,
        created_at__gte=since,
    )
    surfaces = _surface_breakdown(impressions)
    explore_impressions = impressions.filter(
        metadata__surface__in=["explore", "diverse"],
    )
    explore_ids = set(
        explore_impressions.values_list("object_id", flat=True).distinct()
    )
    explore_interactions = DemandInteraction.objects.filter(
        demand_id__in=explore_ids,
        created_at__gte=since,
        kind__in=MEANINGFUL_INTERACTIONS,
    ).count() if explore_ids else 0

    story_impressions = DiscoveryEvent.objects.filter(
        event_type=DiscoveryEvent.Type.STORY_IMPRESSION,
        object_type=DiscoveryEvent.ObjectType.STORY,
        created_at__gte=since,
    ).count()
    reel_impressions = DiscoveryEvent.objects.filter(
        event_type=DiscoveryEvent.Type.REEL_IMPRESSION,
        object_type=DiscoveryEvent.ObjectType.REEL,
        created_at__gte=since,
    ).count()

    demand_saves = DemandInteraction.objects.filter(
        kind=DemandInteraction.Kind.SAVE, created_at__gte=since,
    ).count()
    demand_shares = DemandInteraction.objects.filter(
        kind=DemandInteraction.Kind.SHARE, created_at__gte=since,
    ).count()
    reel_saves = ReelSave.objects.filter(created_at__gte=since).count()
    reel_shares = ReelShare.objects.filter(created_at__gte=since).count()

    impressed_ids = list(
        impressions.values_list("object_id", flat=True).distinct()
    )
    demands_impressed = len(impressed_ids)
    if impressed_ids:
        offers = Offer.objects.filter(
            buyer_request_id__in=impressed_ids, created_at__gte=since,
        ).exclude(status=Offer.Status.WITHDRAWN)
    else:
        offers = Offer.objects.none()
    offer_count = offers.count()
    accepted_offers = offers.filter(status=Offer.Status.ACCEPTED).count()
    demands_with_offers = (
        offers.values("buyer_request_id").distinct().count() if impressed_ids else 0
    )

    first_impression = {
        row["object_id"]: row["first"]
        for row in impressions.values("object_id").annotate(first=Min("created_at"))
    }
    completed_orders = 0
    impression_before_completion = 0
    if impressed_ids:
        for row in Order.objects.filter(
            buyer_request_id__in=impressed_ids,
            status=OrderStatus.COMPLETED,
            completed_at__gte=since,
        ).values("buyer_request_id", "completed_at"):
            completed_orders += 1
            first = first_impression.get(row["buyer_request_id"])
            if first and row["completed_at"] and first <= row["completed_at"]:
                impression_before_completion += 1

    return {
        "window_days": window,
        "since": since.isoformat(),
        "attribution_note": ATTRIBUTION_NOTE,
        "active_buyer_demands": {
            "total": BuyerRequest.objects.filter(
                status=BuyerRequest.Status.OPEN,
                is_public=True,
                moderation_status=BuyerRequest.ModerationStatus.APPROVED,
            ).count(),
            "impressed": demands_impressed,
        },
        "impressions": {
            "total": impressions.count(),
            "by_surface": surfaces,
            "feed": surfaces.get("feed", 0),
            "explore": surfaces.get("explore", 0) + surfaces.get("diverse", 0),
            "search": surfaces.get("search", 0),
        },
        "demand_detail_views": DemandInteraction.objects.filter(
            kind=DemandInteraction.Kind.DETAIL_VIEW, created_at__gte=since,
        ).count(),
        "explore_engagement": {
            "impressions": explore_impressions.count(),
            "demands": len(explore_ids),
            "interactions": explore_interactions,
        },
        "story_views": {
            "views": StoryView.objects.filter(created_at__gte=since).count(),
            "impressions": story_impressions,
        },
        "reel_views": {
            "views": ReelView.objects.filter(created_at__gte=since).count(),
            "impressions": reel_impressions,
        },
        "saves": {
            "demand": demand_saves,
            "reel": reel_saves,
            "total": demand_saves + reel_saves,
        },
        "shares": {
            "demand": demand_shares,
            "reel": reel_shares,
            "total": demand_shares + reel_shares,
        },
        "demand_to_offer": {
            "demands_impressed": demands_impressed,
            "demands_with_offers": demands_with_offers,
            "conversion_rate": _percent(demands_with_offers, demands_impressed),
            "offers": offer_count,
            "attribution": ATTRIBUTION_NOTE,
        },
        "offer_acceptance": {
            "offers": offer_count,
            "accepted": accepted_offers,
            "rate": _percent(accepted_offers, offer_count),
            "attribution": ATTRIBUTION_NOTE,
        },
        "completed_orders": {
            "on_impressed_demands": completed_orders,
            "impression_before_completion": impression_before_completion,
            "attribution": COMPLETED_ATTRIBUTION_NOTE,
        },
        "by_category": _group_performance(
            impressed_ids, since, grouped="category", label="category",
        ),
        "by_location": _group_performance(
            impressed_ids, since, grouped="location", label="location",
        ),
    }
