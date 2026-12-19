"""Demand-lifecycle notification events (Phase 9).

Central place where a matching event is turned into the right message
for the right audience. All sends go through
NotificationService.notify_once, so a retried task can never create a
duplicate entry in the notification centre or push the same device
token twice.
"""
import logging

from django.conf import settings
from django.utils import timezone

from .notification_service import NotificationService

logger = logging.getLogger(__name__)

# Events where a recipient may be legitimately re-notified for the same
# demand across separate state episodes (pause → resume → pause …).
# The episode counter comes from DemandStateLog so each occurrence is
# deduplicated individually while distinct occurrences still notify.
EPISODE_EVENTS = ("demand_paused", "demand_resumed", "negotiation_failed",
                  "opportunity_reminder")

_NOTIF_SVC = None


def _svc():
    global _NOTIF_SVC
    if _NOTIF_SVC is None:
        _NOTIF_SVC = NotificationService()
    return _NOTIF_SVC


# ── Budget privacy rule ────────────────────────────────────────────────

def budget_privacy_permits(demand):
    """When may the buyer's budget appear in a seller-facing notification?

    The existing visibility rule for demands: a seller can read the
    budget on a BuyerRequest only while the demand is published
    (is_public) and approved by moderation — that is exactly what the
    platform-wide listing/matchability gates already expose. Budget is
    therefore included in notifications only in that same situation.
    """
    return bool(
        demand
        and demand.get("budget")
        and demand.get("is_public")
        and demand.get("moderation_status") == "approved"
    )


def format_quantity(demand):
    """Quantity line 'where appropriate'. Empty when not meaningful."""
    qty = demand.get("quantity")
    if not qty or qty < 1:
        return ""
    unit = demand.get("unit_of_measurement") or ""
    if qty == 1 and not unit:
        return ""  # single unspecified unit — not informative
    return f"{qty}{(' ' + unit) if unit else ''}".strip()


def expiration_line(demand):
    deadline = demand.get("delivery_deadline")
    if not deadline:
        return None
    try:
        dt = timezone.datetime.fromisoformat(deadline)
        return dt.strftime("%d %b %Y %H:%M UTC")
    except (ValueError, TypeError):
        return deadline


def opportunity_url(demand_id):
    return f"{settings.FRONTEND_URL.rstrip('/')}/buyer-requests/{demand_id}"


def build_seller_match_message(demand, score=None):
    """SELLER opportunity message, per the matching-events spec.

    Includes: demand title, category, quantity (where appropriate),
    delivery location, budget (only when the existing privacy rules
    permit), the match opportunity link and the expiration time.
    """
    lines = [
        "A buyer has posted a demand that matches your products or "
        "services. Review the requirements and submit your offer while "
        "the opportunity is available.",
        "",
        f"Demand: \"{demand.get('title') or 'Untitled'}\"",
    ]
    if demand.get("category"):
        lines.append(f"Category: {demand['category']}")
    qty = format_quantity(demand)
    if qty:
        lines.append(f"Quantity: {qty}")
    delivery = demand.get("delivery_location") or demand.get("location")
    if delivery:
        lines.append(f"Delivery location: {delivery}")

    if budget_privacy_permits(demand):
        currency = demand.get("currency") or ""
        lines.append(f"Buyer budget: {currency} {demand['budget']:g}".rstrip())

    expires = expiration_line(demand)
    if expires:
        lines.append(f"Expires: {expires}")
    else:
        lines.append("Expires: closes when the buyer closes the demand or "
                     "the opportunity expires")

    lines.append(f"Match opportunity: {opportunity_url(demand.get('id'))}")
    if score is not None:
        lines.append(f"Match score: {score}/100")
    return "\n".join(lines)


def build_seller_match_title(demand):
    title = (demand.get("title") or "Untitled demand")[:60]
    return f"New Match Opportunity: {title}"


# ── Event texts ────────────────────────────────────────────────────────

def _demand_title(demand):
    return (demand.get("title") or f"Demand #{demand.get('id')}").strip()


def _build_texts(event, demand, extra):
    """Return (buyer (title, msg) | None, seller (title, msg) | None)."""
    title = _demand_title(demand)

    if event == "sellers_matched":
        return ("Suppliers Found", (
            "We have identified suppliers who match your requirements. "
            "They have been notified and may submit offers."
        )), None

    if event == "matching_wave_expanded":
        return ("Matching Expanded", (
            f"Matching for \"{title}\" did not produce enough offers, so we "
            f"have expanded the matching wave and are contacting more "
            f"suppliers who may now submit offers."
        )), None

    if event == "opportunity_expiring":
        expires = extra.get("expires_at") or expiration_line(demand) or "soon"
        return ("Opportunity Closing Soon", (
            f"Your demand \"{title}\" stops accepting offers at {expires}."
        )), ("Opportunity Expiring", (
            f"The opportunity \"{title}\" expires at {expires}. Submit "
            f"your offer while it is still available."
        ))

    if event == "offer_received":
        return ("Offer Received", (
            f"A seller has submitted an offer on your request \"{title}\"."
        )), None

    if event == "negotiation_started":
        return None, ("Negotiation Started", (
            f"The buyer is reviewing offers for \"{title}\"."
        ))

    if event == "demand_paused":
        return ("Demand Paused", (
            f"Matching for \"{title}\" is currently paused. It can be "
            f"resumed at any time."
        )), ("Opportunity Paused", (
            f"Matching for \"{title}\" is paused — the buyer is not "
            f"accepting new offers right now. You'll be notified when "
            f"matching resumes."
        ))

    if event == "demand_resumed":
        return ("Matching Resumed", (
            f"Matching has resumed for \"{title}\". Suppliers are being "
            f"contacted again."
        )), ("Opportunity Active Again", (
            f"Matching has resumed for \"{title}\" — the opportunity is "
            f"open again. Submit your offer while it is available."
        ))

    if event == "negotiation_failed":
        return ("Negotiation Ended", (
            f"Negotiation on \"{title}\" ended without an agreement. "
            f"Matching has reopened so suppliers can submit new offers."
        )), ("Negotiation Ended", (
            f"Negotiation for \"{title}\" closed without an agreement. "
            f"The opportunity is open again."
        ))

    if event == "demand_closed":
        return ("Demand Closed", (
            f"Your demand \"{title}\" has been closed and no longer "
            f"accepts offers."
        )), ("Demand Closed", (
            f"The opportunity \"{title}\" has been closed by the buyer "
            f"and is no longer accepting offers."
        ))

    if event == "opportunity_reminder":
        return None, ("Opportunity Reminder", (
            f"The buyer for \"{title}\" is still accepting offers. If you "
            f"haven't submitted one yet, review the requirements and "
            f"submit your offer while the opportunity is available."
        ))

    if event == "opportunity_cancelled_admin":
        reason = extra.get("reason") or "an administrative restriction"
        return None, ("Opportunity Cancelled", (
            f"Your match opportunity for \"{title}\" has been cancelled "
            f"because of {reason} on your account."
        ))

    raise ValueError(f"Unknown demand notification event: {event}")


def notified_seller_ids(demand_id):
    """Sellers who already received the opportunity (MatchNotificationLog)."""
    from ..models import MatchNotificationLog
    return list(
        MatchNotificationLog.objects.filter(demand_id=demand_id)
        .values_list("seller_id", flat=True).distinct()
    )


def event_episode(event, demand_id):
    """Occurrence counter for events that can repeat for one demand."""
    if event not in EPISODE_EVENTS:
        return None
    from ..models import DemandStateLog
    if event == "negotiation_failed":
        # Each "reopened after failed negotiation" cycle logs a
        # MATCHING_STARTED from the NEGOTIATING state.
        return DemandStateLog.objects.filter(
            demand_id=demand_id,
            event=DemandStateLog.Event.MATCHING_STARTED,
            metadata__from="negotiating",
        ).count()
    if event == "opportunity_reminder":
        # Each threshold expansion (after the response window) is one
        # reminder episode — so a reminder is sent once per expansion.
        return DemandStateLog.objects.filter(
            demand_id=demand_id,
            event=DemandStateLog.Event.MATCHING_STARTED,
            metadata__threshold_expanded=True,
        ).count()
    log_event = (
        DemandStateLog.Event.PAUSED if event == "demand_paused"
        else DemandStateLog.Event.RESUMED
    )
    return DemandStateLog.objects.filter(
        demand_id=demand_id, event=log_event,
    ).count()


def notify_demand_event(event, demand_id, seller_ids=None, include_buyer=True,
                        extra=None):
    """Send one demand event to the right roles, each exactly once.

    Returns {"buyer": results|None, "sellers": [per-seller results]}.
    """
    if extra is None:
        extra = {}
    from ..selectors import get_demand_data
    demand = get_demand_data(demand_id)
    if not demand:
        logger.warning(f"notify_demand_event: demand#{demand_id} not found")
        return {"buyer": None, "sellers": []}

    title = _demand_title(demand)
    buyer_text, seller_text = _build_texts(event, demand, extra)
    episode = event_episode(event, demand_id)
    deliver = _svc()

    out = {"buyer": None, "sellers": []}

    if include_buyer and buyer_text and demand.get("buyer_id"):
        results, _ = deliver.notify_once(
            event=event,
            recipient_id=demand["buyer_id"],
            title=buyer_text[0],
            message=buyer_text[1],
            reference_id=demand_id,
            demand_id=demand_id,
            episode=episode,
            demand_title=title,
        )
        out["buyer"] = results

    if seller_text is not None:
        if seller_ids is None:
            seller_ids = notified_seller_ids(demand_id)
        for sid in seller_ids or []:
            results, _ = deliver.notify_once(
                event=event,
                recipient_id=sid,
                title=seller_text[0],
                message=seller_text[1],
                reference_id=demand_id,
                demand_id=demand_id,
                episode=episode,
                demand_title=title,
            )
            out["sellers"].append({"seller_id": sid, "results": results})

    return out
