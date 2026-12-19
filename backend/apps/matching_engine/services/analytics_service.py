"""Analytics service for matching engine.

Computes operational + business KPIs from existing data.
Imports from marketplace app — this is the one analytics exception
to the matching engine isolation rule.
"""
import logging
import math
from datetime import timedelta
from decimal import Decimal

from django.db.models import Count, Min, Sum, Avg
from django.utils import timezone

from ..models import (DemandMatchState, DemandStateLog,
                      MatchNotificationLog, ScoreRecord, TrustSnapshot)

logger = logging.getLogger(__name__)


# ── helpers ──────────────────────────────────────────────────────────────

def _filtered_demand_ids(period_days=None):
    """Return demand IDs that entered MATCHING, optionally scoped by period."""
    qs = DemandStateLog.objects.filter(event=DemandStateLog.Event.MATCHING_STARTED)
    if period_days:
        cutoff = timezone.now() - timedelta(days=period_days)
        qs = qs.filter(created_at__gte=cutoff)
    return list(qs.values_list("demand_id", flat=True).distinct())


def _safe_div(a, b):
    return round(a / b * 100, 1) if b else 0.0


# ── 1. Match Success Rate ───────────────────────────────────────────────

def compute_match_success_rate(period_days=None):
    """% of matched demands that reached OFFER_ACCEPTED or COMPLETED."""
    demand_ids = _filtered_demand_ids(period_days)
    total = len(demand_ids)
    if not total:
        return {"rate": 0, "total": 0, "succeeded": 0, "failed": 0, "pending": 0}

    states = DemandMatchState.objects.filter(demand_id__in=demand_ids)
    succeeded = states.filter(
        status__in=[DemandMatchState.Status.OFFER_ACCEPTED,
                    DemandMatchState.Status.COMPLETED]
    ).count()
    failed = states.filter(
        status=DemandMatchState.Status.CANCELLED
    ).count()
    pending = total - succeeded - failed

    return {
        "rate": _safe_div(succeeded, total),
        "total": total,
        "succeeded": succeeded,
        "failed": failed,
        "pending": pending,
    }


# ── 2. Offer Conversion Rate ────────────────────────────────────────────

def compute_offer_conversion_rate(period_days=None):
    """Offer status breakdown for matched demands."""
    from marketplace.models import Offer
    demand_ids = _filtered_demand_ids(period_days)
    if not demand_ids:
        return {"rate": 0, "total": 0, "accepted": 0, "rejected": 0, "pending": 0}

    offers = Offer.objects.filter(buyer_request_id__in=demand_ids)
    total = offers.count()
    accepted = offers.filter(status=Offer.Status.ACCEPTED).count()
    rejected = offers.filter(status=Offer.Status.REJECTED).count()
    pending_offers = offers.filter(status=Offer.Status.PENDING).count()

    return {
        "rate": _safe_div(accepted, total),
        "total": total,
        "accepted": accepted,
        "rejected": rejected,
        "pending": pending_offers,
    }


# ── 3. Average Time to First Offer ──────────────────────────────────────

def compute_avg_time_to_first_offer(period_days=None):
    """Average hours from MATCHING_STARTED → first marketplace offer."""
    demand_ids = _filtered_demand_ids(period_days)
    if not demand_ids:
        return {"avg_hours": 0, "min_hours": 0, "max_hours": 0, "sample_size": 0}

    from marketplace.models import Offer
    from django.db.models import Min

    matching_starts = {
        r["demand_id"]: r["start"]
        for r in DemandStateLog.objects.filter(
            demand_id__in=demand_ids,
            event=DemandStateLog.Event.MATCHING_STARTED,
        ).values("demand_id").annotate(start=Min("created_at"))
    }

    first_offers = {
        r["buyer_request_id"]: r["first"]
        for r in Offer.objects.filter(
            buyer_request_id__in=demand_ids
        ).values("buyer_request_id").annotate(first=Min("created_at"))
    }

    deltas = []
    for did in demand_ids:
        start = matching_starts.get(did)
        first = first_offers.get(did)
        if start and first and first > start:
            deltas.append((first - start).total_seconds() / 3600)

    if not deltas:
        return {"avg_hours": 0, "min_hours": 0, "max_hours": 0, "sample_size": 0}

    return {
        "avg_hours": round(sum(deltas) / len(deltas), 1),
        "min_hours": round(min(deltas), 1),
        "max_hours": round(max(deltas), 1),
        "sample_size": len(deltas),
    }


# ── 4. Seller Response Rate ─────────────────────────────────────────────

def compute_seller_response_rate(period_days=None):
    """% of notified sellers who submitted an offer."""
    demand_ids = _filtered_demand_ids(period_days)
    if not demand_ids:
        return {"rate": 0, "notified": 0, "responded": 0}

    from marketplace.models import Offer

    notified = (
        MatchNotificationLog.objects
        .filter(demand_id__in=demand_ids)
        .values_list("seller_id", flat=True)
        .distinct()
        .count()
    )

    responded = (
        Offer.objects
        .filter(buyer_request_id__in=demand_ids)
        .values_list("seller_id", flat=True)
        .distinct()
        .count()
    )

    return {
        "rate": _safe_div(responded, notified),
        "notified": notified,
        "responded": responded,
    }


# ── 5. Trust Score Correlation ──────────────────────────────────────────

def compute_trust_correlation(period_days=None):
    """Group sellers into trust buckets + Pearson r vs match success."""
    demand_ids = _filtered_demand_ids(period_days)
    if not demand_ids:
        return {"buckets": [], "pearson_r": 0, "sample_size": 0}

    # successful demand IDs
    successful_ids = set(
        DemandMatchState.objects.filter(
            demand_id__in=demand_ids,
            status__in=[DemandMatchState.Status.OFFER_ACCEPTED,
                        DemandMatchState.Status.COMPLETED],
        ).values_list("demand_id", flat=True)
    )

    # Get all ScoreRecords for these demand IDs
    scores = ScoreRecord.objects.filter(demand_id__in=demand_ids).values(
        "seller_id", "demand_id", "total_score"
    )

    # Build (trust_score, is_success) pairs
    pairs = []
    seller_trust_cache = {}

    for sr in scores:
        sid = sr["seller_id"]
        if sid not in seller_trust_cache:
            snap = (
                TrustSnapshot.objects
                .filter(seller_id=sid)
                .order_by("-computed_at")
                .first()
            )
            seller_trust_cache[sid] = float(snap.total_score) if snap else None

        trust = seller_trust_cache[sid]
        if trust is None:
            continue
        pairs.append((trust, 1 if sr["demand_id"] in successful_ids else 0))

    if len(pairs) < 3:
        return {"buckets": [], "pearson_r": 0, "sample_size": len(pairs)}

    # Buckets: 0-20, 21-40, 41-60, 61-80, 81-100
    buckets = {f"{low}-{low+19}": {"count": 0, "successful": 0}
               for low in range(0, 100, 20)}

    for trust, success in pairs:
        idx = min(int(trust) // 20, 4)
        label = f"{idx*20}-{idx*20+19}"
        bucket = buckets[label]
        bucket["count"] += 1
        if success:
            bucket["successful"] += 1

    bucket_list = []
    for label, data in buckets.items():
        bucket_list.append({
            "bucket": label,
            "count": data["count"],
            "successful": data["successful"],
            "success_rate": _safe_div(data["successful"], data["count"]),
        })

    # Pearson r
    n = len(pairs)
    sum_x = sum(p[0] for p in pairs)
    sum_y = sum(p[1] for p in pairs)
    sum_xy = sum(p[0] * p[1] for p in pairs)
    sum_xx = sum(p[0] ** 2 for p in pairs)
    sum_yy = sum(p[1] ** 2 for p in pairs)

    denom = math.sqrt((n * sum_xx - sum_x ** 2) * (n * sum_yy - sum_y ** 2))
    r = round((n * sum_xy - sum_x * sum_y) / denom, 4) if denom else 0.0

    return {"buckets": bucket_list, "pearson_r": r, "sample_size": n}


# ── 6. Matching Funnel ──────────────────────────────────────────────────

def compute_matching_funnel(period_days=None):
    """Stage-by-stage funnel: MATCHING → NEGOTIATING → OFFER_ACCEPTED → COMPLETED."""
    demand_ids = _filtered_demand_ids(period_days)
    if not demand_ids:
        return {
            "matching_started": 0,
            "reached_negotiating": 0,
            "reached_offer_accepted": 0,
            "reached_completed": 0,
            "matching_to_negotiating_pct": 0,
            "negotiating_to_accepted_pct": 0,
            "accepted_to_completed_pct": 0,
        }

    # Check what events exist per demand to track progression
    staged = set(demand_ids)
    matched = staged  # all entered matching

    reached_negotiating = set(
        DemandStateLog.objects.filter(
            demand_id__in=demand_ids,
            event=DemandStateLog.Event.OFFER_RECEIVED,
        ).values_list("demand_id", flat=True).distinct()
    )

    reached_accepted = set(
        DemandStateLog.objects.filter(
            demand_id__in=demand_ids,
            event=DemandStateLog.Event.ACCEPTED,
        ).values_list("demand_id", flat=True).distinct()
    )

    # Completed: either via state machine or DemandStateLog matching
    completed = set(
        DemandMatchState.objects.filter(
            demand_id__in=demand_ids,
            status=DemandMatchState.Status.COMPLETED,
        ).values_list("demand_id", flat=True)
    )

    total = len(matched)
    n_negotiating = len(reached_negotiating)
    n_accepted = len(reached_accepted)
    n_completed = len(completed)

    return {
        "matching_started": total,
        "reached_negotiating": n_negotiating,
        "reached_offer_accepted": n_accepted,
        "reached_completed": n_completed,
        "matching_to_negotiating_pct": _safe_div(n_negotiating, total),
        "negotiating_to_accepted_pct": _safe_div(n_accepted, n_negotiating) if n_negotiating else 0,
        "accepted_to_completed_pct": _safe_div(n_completed, n_accepted) if n_accepted else 0,
    }


# ── 7. Order Completion Rate ────────────────────────────────────────────

def compute_order_completion_rate(period_days=None):
    """% of matched demands that resulted in a completed order."""
    from marketplace.models import Order, OrderStatus

    demand_ids = _filtered_demand_ids(period_days)
    if not demand_ids:
        return {"rate": 0, "total_demands": 0, "completed_orders": 0}

    completed_orders = Order.objects.filter(
        buyer_request_id__in=demand_ids,
        status=OrderStatus.COMPLETED,
    ).count()

    return {
        "rate": _safe_div(completed_orders, len(demand_ids)),
        "total_demands": len(demand_ids),
        "completed_orders": completed_orders,
    }


# ── 8. Total Order Value ────────────────────────────────────────────────

def compute_total_order_value(period_days=None):
    """Total + average order value from matched demands."""
    from marketplace.models import Order, OrderStatus

    demand_ids = _filtered_demand_ids(period_days)
    if not demand_ids:
        return {"total": 0, "average": 0, "order_count": 0}

    orders = Order.objects.filter(
        buyer_request_id__in=demand_ids,
        status=OrderStatus.COMPLETED,
    ).aggregate(
        total=Sum("total_amount"),
        count=Count("id"),
    )

    total = float(orders["total"] or 0)
    count = orders["count"] or 0

    return {
        "total": round(total, 2),
        "average": round(total / count, 2) if count else 0,
        "order_count": count,
    }


# ── 9. Avg Time to Order Completion ────────────────────────────────────

def compute_avg_time_to_completion(period_days=None):
    """Average hours from MATCHING_STARTED → order completed."""
    demand_ids = _filtered_demand_ids(period_days)
    if not demand_ids:
        return {"avg_hours": 0, "min_hours": 0, "max_hours": 0, "sample_size": 0}

    from marketplace.models import Order, OrderStatus
    from django.db.models import Min

    matching_starts = {
        r["demand_id"]: r["start"]
        for r in DemandStateLog.objects.filter(
            demand_id__in=demand_ids,
            event=DemandStateLog.Event.MATCHING_STARTED,
        ).values("demand_id").annotate(start=Min("created_at"))
    }

    completed_orders = Order.objects.filter(
        buyer_request_id__in=demand_ids,
        status=OrderStatus.COMPLETED,
    ).values("buyer_request_id", "completed_at")

    deltas = []
    for o in completed_orders:
        start = matching_starts.get(o["buyer_request_id"])
        end = o.get("completed_at")
        if start and end and end > start:
            deltas.append((end - start).total_seconds() / 3600)

    if not deltas:
        return {"avg_days": 0, "min_days": 0, "max_days": 0, "sample_size": 0}

    return {
        "avg_hours": round(sum(deltas) / len(deltas), 1),
        "min_hours": round(min(deltas), 1),
        "max_hours": round(max(deltas), 1),
        "sample_size": len(deltas),
    }


# ── Buyer Analytics ─────────────────────────────────────────────────────


def compute_buyer_engagement_rate(period_days=None):
    """% of buyers with a demand who started matching at least once."""
    from marketplace.models import BuyerRequest

    qs = BuyerRequest.objects.all()
    if period_days:
        cutoff = timezone.now() - timedelta(days=period_days)
        qs = qs.filter(created_at__gte=cutoff)

    total_buyers = (
        qs.values_list("buyer_id", flat=True).distinct().count()
    )
    if not total_buyers:
        return {"rate": 0, "total_buyers": 0, "matching_buyers": 0}

    matching_buyers = (
        DemandStateLog.objects.filter(
            event=DemandStateLog.Event.MATCHING_STARTED,
        )
        .values_list("demand_id", flat=True)
    )
    if period_days:
        cutoff = timezone.now() - timedelta(days=period_days)
        matching_buyers = DemandStateLog.objects.filter(
            event=DemandStateLog.Event.MATCHING_STARTED,
            created_at__gte=cutoff,
        ).values_list("demand_id", flat=True)

    buyer_ids_in_matching = set(
        BuyerRequest.objects.filter(
            id__in=list(matching_buyers)
        ).values_list("buyer_id", flat=True).distinct()
    )

    return {
        "rate": _safe_div(len(buyer_ids_in_matching), total_buyers),
        "total_buyers": total_buyers,
        "matching_buyers": len(buyer_ids_in_matching),
    }


def compute_buyer_repeat_rate(period_days=None):
    """% of matching buyers who used matching more than once."""
    demand_ids = _filtered_demand_ids(period_days)
    if not demand_ids:
        return {"rate": 0, "total": 0, "repeat": 0}

    from marketplace.models import BuyerRequest

    buyer_demand_counts = (
        BuyerRequest.objects
        .filter(id__in=demand_ids)
        .values("buyer_id")
        .annotate(demand_count=Count("id"))
    )

    total = buyer_demand_counts.count()
    repeat = sum(1 for b in buyer_demand_counts if b["demand_count"] > 1)

    return {
        "rate": _safe_div(repeat, total),
        "total": total,
        "repeat": repeat,
    }


def compute_active_buyers(period_days=None):
    """Distinct buyers in ScoreRecords for the period."""
    qs = ScoreRecord.objects.all()
    if period_days:
        cutoff = timezone.now() - timedelta(days=period_days)
        qs = qs.filter(created_at__gte=cutoff)

    active = qs.values_list("buyer_id", flat=True).distinct().count()
    return active
