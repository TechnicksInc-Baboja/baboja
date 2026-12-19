"""Phase 10 (F/G/H): live monitoring and inspection data builders.

Views stay thin; these functions compose the read-only analytics the
admin control centre needs:

- build_monitor_data: active demands, current wave/threshold, eligible
  sellers, notifications, offers, negotiation state, next scheduled
  wave, failed matching jobs and notification failures.
- build_demand_inspection: everything recorded about one demand's
  matching history, participants, offers, notifications, exclusions
  and errors.
- build_seller_inspection: per-seller matching/trust/availability/
  capacity/opportunity aggregates for the seller inspection surface.
"""
import logging

from django.utils import timezone

from ..models import (AdminActionLog, DemandMatchState, DemandSellerExclusion,
                      DemandStateLog, MatchNotificationLog, NotificationWave,
                      NotificationWaveLog, ScoreRecord, SellerMatchingStatus,
                      SellerTrustScore)
from ..selectors import (get_demand_buyer_id, get_demand_data,
                         get_demand_offers, get_matching_config,
                         get_seller_availability_state, get_seller_data,
                         get_seller_response_rate)

logger = logging.getLogger(__name__)


def _seller_name_map(seller_ids):
    from django.contrib.auth import get_user_model
    User = get_user_model()
    names = {}
    for u in User.objects.filter(id__in=seller_ids).only(
            "id", "first_name", "last_name", "email"):
        full = f"{u.first_name} {u.last_name}".strip()
        names[u.id] = full or u.email
    return names


# ── F. Live monitoring ────────────────────────────────────────────────

def build_monitor_data():
    config = get_matching_config()
    states = (
        DemandMatchState.objects.filter(is_active=True)
        .order_by("-last_run_at")
    )
    demands = []
    for state in states:
        scores = ScoreRecord.objects.filter(demand_id=state.demand_id)
        waves = NotificationWave.objects.filter(demand_id=state.demand_id)
        next_wave = waves.filter(
            status=NotificationWave.Status.PENDING,
        ).order_by("scheduled_at", "wave_number").first()
        demand = get_demand_data(state.demand_id)
        demands.append({
            "demand_id": state.demand_id,
            "title": (demand or {}).get("title"),
            "market_status": (demand or {}).get("status"),
            "negotiation_state": state.status,
            "current_threshold": state.current_threshold,
            "cycle_count": state.cycle_count,
            "last_run_at": state.last_run_at,
            "eligible_seller_count": scores.count(),
            "sellers_notified": scores.filter(is_notified=True).count(),
            "offers_received": len(get_demand_offers(state.demand_id)),
            "wave_count": waves.count(),
            "next_scheduled_wave": {
                "id": next_wave.id,
                "wave_number": next_wave.wave_number,
                "scheduled_at": next_wave.scheduled_at,
                "min_score": next_wave.min_score,
            } if next_wave else None,
        })

    now = timezone.now()
    cutoff = now - timezone.timedelta(hours=24)
    failed_events = DemandStateLog.objects.filter(
        event__in=(
            DemandStateLog.Event.MATCHING_FAILED,
            DemandStateLog.Event.AI_INTERPRETATION_FAILED,
        ),
        created_at__gte=cutoff,
    ).order_by("-created_at")[:20]
    wave_failures = NotificationWaveLog.objects.filter(
        delivered=False, created_at__gte=cutoff,
    ).count()

    return {
        "global": {
            "matching_enabled": config.get("matching_enabled", True),
            "matching_paused": config.get("matching_paused", False),
            "capacity_evaluation_enabled": config.get(
                "capacity_evaluation_enabled", True),
            "geographic_evaluation_enabled": config.get(
                "geographic_evaluation_enabled", True),
            "reputation_ranking_enabled": config.get(
                "reputation_ranking_enabled", True),
        },
        "active_demands": demands,
        "failed_jobs": [
            {
                "demand_id": e.demand_id,
                "event": e.event,
                "error": (e.metadata or {}).get("error"),
                "created_at": e.created_at,
            }
            for e in failed_events
        ],
        "notification_failures": {
            "wave_dispatch_failures_24h": wave_failures,
            "push_failures_24h": get_recent_push_failure_count(),
        },
    }


def get_recent_push_failure_count(hours=24):
    """Count marketplace notifications whose push delivery failed."""
    from marketplace.models import Notification
    cutoff = timezone.now() - timezone.timedelta(hours=hours)
    return Notification.objects.filter(
        push_status__in=("failed", "partial"),
        created_at__gte=cutoff,
    ).count()


# ── H. Demand inspection ──────────────────────────────────────────────

def build_demand_inspection(demand_id):
    demand = get_demand_data(demand_id)
    if not demand:
        return None

    state = DemandMatchState.objects.filter(demand_id=demand_id).first()
    config = get_matching_config()

    scores = ScoreRecord.objects.filter(demand_id=demand_id).order_by("-total_score")
    seller_names = _seller_name_map(scores.values_list("seller_id", flat=True))

    participants = []
    for s in scores:
        participants.append({
            "seller_id": s.seller_id,
            "seller_name": seller_names.get(s.seller_id),
            "total_score": s.total_score,
            "ai_score": s.ai_score,
            "rule_scores": s.rule_scores,
            "is_notified": s.is_notified,
            "notified_at": s.notified_at,
        })

    # Current exclusion reasons for the participating sellers, freshly
    # evaluated against the live demand data and configuration.
    exclusion_reasons = {}
    if participants:
        from ..services.eligibility import get_ineligible_seller_ids
        candidate_ids = [p["seller_id"] for p in participants]
        raw = get_ineligible_seller_ids(candidate_ids, demand, config)
        exclusion_reasons = {str(k): v for k, v in raw.items()}

    waves = NotificationWave.objects.filter(demand_id=demand_id).order_by("wave_number")
    wave_logs = NotificationWaveLog.objects.filter(wave__demand_id=demand_id)
    wave_log_rows = [
        {
            "wave_id": wl.wave_id,
            "wave_number": wl.wave.wave_number,
            "seller_id": wl.seller_id,
            "notification_id": wl.notification_id,
            "delivered": wl.delivered,
            "error_message": wl.error_message,
            "created_at": wl.created_at,
        }
        for wl in wave_logs.order_by("-created_at")[:100]
    ]

    notifications = MatchNotificationLog.objects.filter(demand_id=demand_id)
    exclusions = DemandSellerExclusion.objects.filter(demand_id=demand_id)
    excluded_names = _seller_name_map(exclusions.values_list("seller_id", flat=True))

    errors = DemandStateLog.objects.filter(
        demand_id=demand_id,
        event__in=(
            DemandStateLog.Event.MATCHING_FAILED,
            DemandStateLog.Event.AI_INTERPRETATION_FAILED,
        ),
    ).order_by("-created_at")[:20]

    return {
        "demand": demand,
        "extracted_requirements": {
            "subcategory": demand.get("subcategory"),
            "product_specifications": demand.get("product_specifications"),
            "brand_preferences": demand.get("brand_preferences"),
            "customisation_requirements": demand.get("customisation_requirements"),
            "min_quality_requirements": demand.get("min_quality_requirements"),
            "quantity": demand.get("quantity"),
            "unit_of_measurement": demand.get("unit_of_measurement"),
            "delivery_destination": demand.get("delivery_destination"),
            "delivery_deadline": demand.get("delivery_deadline"),
            "allows_partial_fulfilment": demand.get("allows_partial_fulfilment"),
            "ai_interpretation": demand.get("ai_interpretation"),
        },
        "matching_state": {
            "status": state.status if state else None,
            "current_threshold": state.current_threshold if state else None,
            "is_active": state.is_active if state else False,
            "cycle_count": state.cycle_count if state else 0,
            "last_run_at": state.last_run_at if state else None,
        },
        "history": [
            {"event": e.event, "metadata": e.metadata, "created_at": e.created_at}
            for e in DemandStateLog.objects.filter(demand_id=demand_id)
            .order_by("-created_at")[:50]
        ],
        "participating_sellers": participants,
        "exclusion_reasons": exclusion_reasons,
        "offers": get_demand_offers(demand_id),
        "notifications": MatchNotificationLogSerializer_safe(notifications),
        "waves": [
            {
                "id": w.id, "wave_number": w.wave_number, "status": w.status,
                "min_score": w.min_score, "max_sellers": w.max_sellers,
                "sent_count": w.sent_count, "scheduled_at": w.scheduled_at,
                "sent_at": w.sent_at,
            }
            for w in waves
        ],
        "wave_logs": wave_log_rows,
        "admin_exclusions": [
            {
                "seller_id": x.seller_id,
                "seller_name": excluded_names.get(x.seller_id),
                "reason": x.reason,
                "created_at": x.created_at,
            }
            for x in exclusions
        ],
        "errors": [
            {
                "event": e.event,
                "metadata": e.metadata,
                "created_at": e.created_at,
            }
            for e in errors
        ],
    }


def MatchNotificationLogSerializer_safe(qs):
    from ..api.serializers import MatchNotificationLogSerializer
    return MatchNotificationLogSerializer(qs, many=True).data


# ── G. Seller inspection ──────────────────────────────────────────────

def build_seller_inspection(seller_ids=None):
    """Aggregate inspection data for one seller (or all admin-tracked)."""
    if seller_ids is None:
        statuses = SellerMatchingStatus.objects.all().order_by("-updated_at")
        seller_ids = [s.seller_id for s in statuses[:200]]
    if not seller_ids:
        return []

    seller_data = {s["id"]: s for s in get_seller_data(list(seller_ids))}
    names = _seller_name_map(seller_ids)
    trust_rows = {
        t.seller_id: t
        for t in SellerTrustScore.objects.filter(seller_id__in=seller_ids)
    }
    admin_rows = {
        s.seller_id: s
        for s in SellerMatchingStatus.objects.filter(seller_id__in=seller_ids)
    }

    out = []
    for sid in seller_ids:
        data = seller_data.get(sid, {})
        match_records = ScoreRecord.objects.filter(seller_id=sid).order_by(
            "-created_at")
        opportunities = MatchNotificationLog.objects.filter(seller_id=sid)
        exclusions = DemandSellerExclusion.objects.filter(seller_id=sid)
        trust_row = trust_rows.get(sid)
        admin_row = admin_rows.get(sid)
        exclusion_rows = [
            {
                "demand_id": x.demand_id,
                "reason": x.reason,
                "created_at": x.created_at,
            }
            for x in exclusions.order_by("-created_at")[:20]
        ]
        admin_reasons = []
        if admin_row:
            if admin_row.banned:
                admin_reasons.append("banned")
            if admin_row.suspended:
                admin_reasons.append("suspended")
            if admin_row.under_investigation:
                admin_reasons.append("under_investigation")
            if admin_row.blocked_categories.exists():
                admin_reasons.append("category_not_authorised")

        out.append({
            "seller_id": sid,
            "seller_name": names.get(sid),
            "trust_score": (
                float(trust_row.trust_score) if trust_row
                else data.get("trust_score")
            ),
            "manual_trust_score": (
                float(admin_row.manual_trust_score)
                if admin_row and admin_row.manual_trust_score is not None
                else None
            ),
            "match_score": {
                "best": (
                    float(match_records.order_by("-total_score")
                          .values_list("total_score", flat=True).first() or 0)
                    if match_records.exists() else None
                ),
                "latest": (
                    float(match_records.first().total_score)
                    if match_records.first() else None
                ),
                "records": match_records.count(),
            },
            "availability": get_seller_availability_state(sid),
            "is_accepting_orders": data.get("is_accepting_orders", True),
            "capacity": {
                "max_concurrent_orders": data.get("max_concurrent_orders"),
                "active_workload": data.get("active_workload"),
                "completed_orders": data.get("completed_orders"),
            },
            "delivery_coverage": {
                "coverage_areas": data.get("delivery_coverage_areas") or [],
                "states_served": data.get("states_served") or [],
                "cities_served": data.get("cities_served") or [],
                "supports_nationwide": data.get("supports_nationwide", False),
                "location": data.get("location"),
            },
            "opportunities_received": opportunities.filter(
                status=MatchNotificationLog.Status.SENT,
            ).count(),
            "opportunities_responded": opportunities.filter(
                status=MatchNotificationLog.Status.RESPONDED,
            ).count(),
            "response_rate": get_seller_response_rate(sid),
            "successful_transaction_rate": data.get("completion_rate"),
            "admin_flags": admin_reasons,
            "exclusions": exclusion_rows,
        })
    return out


def recent_admin_actions(limit=50):
    from ..api.serializers import AdminActionLogSerializer
    qs = AdminActionLog.objects.all().order_by("-created_at")[:limit]
    return AdminActionLogSerializer(qs, many=True).data
