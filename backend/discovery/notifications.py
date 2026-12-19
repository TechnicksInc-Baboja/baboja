"""Discovery notifications (Section 12).

Discovery reuses the existing marketplace notification centre and push
pipeline (``marketplace.Notification`` → ``marketplace.signals`` →
``push_service``) and the matching engine's channel/email primitives.
Nothing here creates a parallel delivery system.

Two deliberate differences from the matching engine's ``notify``:

* The hourly/spam limits in ``MatchingConfig`` also gate transactional
  notifications. If discovery consumed that budget, a busy discovery
  feed could suppress escrow/order messages, so discovery applies its own
  per-recipient daily cap instead (``DiscoveryConfig``).
* Every send is deduplicated through ``NotificationDispatch`` (the same
  idempotency table the matching engine uses), so re-saving a demand or
  re-approving content can never notify twice.
"""
import logging
from datetime import timedelta

from django.contrib.auth import get_user_model
from django.db.models import Q
from django.utils import timezone

from apps.matching_engine.models import NotificationDispatch
from apps.matching_engine.services.notification_service import NotificationService

from .models import DiscoveryConfig

logger = logging.getLogger(__name__)

DISCOVERY_TYPES = (
    "new_demand_for_you",
    "new_story_for_you",
    "new_reel_for_you",
    "demand_activity",
    "demand_updated",
)

# Sellers the matching engine already told about this demand (its own
# "New Match Opportunity" notification). Discovery must not repeat it.
_MATCHING_EVENTS = ("sellers_matched", "new_match_found")


class DiscoveryNotificationService(NotificationService):
    """Channel/email delivery without the transaction rate-limit budget."""

    def _resolve_channels(self, event, recipient_id, explicit_channels):
        if explicit_channels is not None:
            return explicit_channels
        # The base resolver treats an empty list as "unset". For discovery
        # an explicitly stored empty list is a real opt-out.
        from apps.matching_engine.selectors import get_notification_preferences

        stored = get_notification_preferences(recipient_id).get("channels", {})
        if event in stored and not stored[event]:
            return []
        return super()._resolve_channels(event, recipient_id, None)

    def notify(self, event, recipient_id, title, message, reference_id=None,
               channels=None, demand_title=None):
        channels = self._resolve_channels(event, recipient_id, channels)
        results = {}
        if "in_app" in channels:
            results["in_app"] = self._send_in_app(
                event, recipient_id, title, message, reference_id,
                push_will_dispatch="push" in channels,
            )
        elif "push" in channels:
            url = self._build_url(event, reference_id)
            results["push"] = self._send_push_direct(
                recipient_id, title, message, url,
            )
        if "email" in channels:
            results["email"] = self._send_email(
                recipient_id, title, message, reference_id, demand_title,
            )
        return results


# ── Sending ────────────────────────────────────────────────────────────

def _dispatch_key(event, recipient_id, demand_id, episode):
    key = f"{event}:{recipient_id}:{demand_id or 0}"
    if episode is not None:
        key = f"{key}:{episode}"
    return key


def _sent_today(recipient_id):
    from marketplace.models import Notification

    start = timezone.localtime().replace(
        hour=0, minute=0, second=0, microsecond=0,
    )
    return Notification.objects.filter(
        recipient_id=recipient_id,
        type__in=DISCOVERY_TYPES,
        created_at__gte=start,
    ).count()


def send_discovery_notification(event, recipient_id, title, message,
                                demand_id, episode=None, demand_title=None):
    """Send one discovery notification, respecting config, cap and dedupe."""
    if event not in DISCOVERY_TYPES:
        raise ValueError(f"Unknown discovery notification event: {event}")

    config = DiscoveryConfig.load()
    if not config.notifications_enabled:
        return {"skipped": "disabled"}

    key = _dispatch_key(event, recipient_id, demand_id, episode)
    dispatch, created = NotificationDispatch.objects.get_or_create(
        dedupe_key=key,
        defaults={
            "event": event,
            "recipient_id": recipient_id,
            "demand_id": demand_id,
        },
    )
    if not created:
        return {"skipped": "already_dispatched"}

    if _sent_today(recipient_id) >= config.notification_daily_cap:
        # Record the suppression so a later retrigger (e.g. a demand edit
        # tomorrow) cannot resurrect a stale discovery notification.
        dispatch.channel_results = {"skipped": "daily_cap"}
        dispatch.save(update_fields=("channel_results", "updated_at"))
        return {"skipped": "daily_cap"}

    try:
        results = DiscoveryNotificationService().notify(
            event=event,
            recipient_id=recipient_id,
            title=title,
            message=message,
            reference_id=demand_id,
            demand_title=demand_title,
        )
    except Exception:
        logger.exception(
            "Discovery notification %s failed for user#%s", event, recipient_id,
        )
        results = {"error": True}

    in_app_id = results.get("in_app")
    dispatch.channel_results = results
    dispatch.in_app_notification_id = (
        in_app_id if isinstance(in_app_id, int) else None
    )
    dispatch.save(update_fields=(
        "channel_results", "in_app_notification_id", "updated_at",
    ))
    return results


# ── Recipient selection ────────────────────────────────────────────────

def _sanitize_recipients(user_ids, *, exclude_user_id, cap):
    """Drop the author, inactive accounts and blocks in either direction."""
    from accounts.models import UserBlock

    ids = {int(uid) for uid in user_ids if uid}
    if exclude_user_id:
        ids.discard(int(exclude_user_id))
    if not ids:
        return []
    if exclude_user_id:
        for blocker, blocked in UserBlock.objects.filter(
            Q(blocker_id=exclude_user_id, blocked_id__in=ids)
            | Q(blocked_id=exclude_user_id, blocker_id__in=ids)
        ).values_list("blocker_id", "blocked_id"):
            ids.discard(blocked if blocker == exclude_user_id else blocker)
    active = set(
        get_user_model().objects.filter(pk__in=ids, is_active=True)
        .values_list("pk", flat=True)
    )
    return sorted(active)[:cap]


def _follower_ids(user_id, *, sellers_only=False):
    from accounts.models import Follow

    qs = Follow.objects.filter(following_id=user_id)
    if sellers_only:
        qs = qs.filter(follower__is_seller=True)
    return set(qs.values_list("follower_id", flat=True))


def _interested_seller_ids(category_id):
    """Sellers with a recent demonstrated interest in the category."""
    from marketplace.models import Offer

    from .models import DiscoveryEvent

    start = timezone.now() - timedelta(days=30)
    offered = Offer.objects.filter(
        buyer_request__category_id=category_id, created_at__gte=start,
    ).values_list("seller_id", flat=True)
    picked = DiscoveryEvent.objects.filter(
        event_type=DiscoveryEvent.Type.CATEGORY_SELECTION,
        object_type=DiscoveryEvent.ObjectType.CATEGORY,
        object_id=category_id,
        user__isnull=False,
        created_at__gte=start,
    ).values_list("user_id", flat=True)
    ids = set(offered) | set(picked)
    return set(
        get_user_model().objects.filter(pk__in=ids, is_seller=True)
        .values_list("pk", flat=True)
    )


def _matching_engine_recipients(demand_id):
    from apps.matching_engine.models import MatchNotificationLog

    logged = set(
        MatchNotificationLog.objects.filter(demand_id=demand_id)
        .values_list("seller_id", flat=True)
    )
    dispatched = set(
        NotificationDispatch.objects.filter(
            demand_id=demand_id, event__in=_MATCHING_EVENTS,
        ).values_list("recipient_id", flat=True)
    )
    return logged | dispatched


def _display_name(user):
    name = f"{user.first_name} {user.last_name}".strip()
    return name or user.username


# ── Event senders ──────────────────────────────────────────────────────

def notify_new_demand(demand):
    """A public demand just became visible to the buyer's followers.

    Only sellers who follow the buyer are targeted: the matching engine
    already alerts every eligible seller about a matching demand, so
    interest-based fan-out here would duplicate that stream. Follows are
    relationship data (they never grant eligibility), which makes this a
    genuinely different discovery signal.
    """
    config = DiscoveryConfig.load()
    if not (config.notifications_enabled and config.notify_new_demand):
        return 0

    candidates = _follower_ids(demand.buyer_id, sellers_only=True)
    candidates -= _matching_engine_recipients(demand.id)
    recipients = _sanitize_recipients(
        candidates, exclude_user_id=demand.buyer_id,
        cap=config.notification_recipient_limit,
    )

    title = "New Demand For You"
    message = (
        f"A buyer you follow posted a new demand: \"{demand.title}\""
        f"{f' in {demand.category.name}' if demand.category_id else ''}. "
        f"Review the requirements and submit your offer while it is "
        f"available."
    )
    for user_id in recipients:
        send_discovery_notification(
            "new_demand_for_you", user_id, title, message,
            demand_id=demand.id, demand_title=demand.title,
        )
    return len(recipients)


def notify_new_story(story):
    """A buyer's Story just went live — followers and category sellers."""
    config = DiscoveryConfig.load()
    if not (config.notifications_enabled and config.notify_new_story):
        return 0

    demand = story.demand
    if (not demand.is_public
            or demand.moderation_status != "approved"
            or demand.status != demand.Status.OPEN):
        return 0

    creator = story.creator
    candidates = _follower_ids(creator.id)
    candidates |= _interested_seller_ids(demand.category_id)
    recipients = _sanitize_recipients(
        candidates, exclude_user_id=creator.id,
        cap=config.notification_recipient_limit,
    )

    title = "New Story"
    message = (
        f"{_display_name(creator)} shared a Story about "
        f"\"{demand.title}\". View the requirements while the demand is "
        f"open."
    )
    for user_id in recipients:
        send_discovery_notification(
            "new_story_for_you", user_id, title, message,
            demand_id=demand.id, episode=story.id, demand_title=demand.title,
        )
    return len(recipients)


def notify_new_reel(reel):
    """Notify matching sellers when a buyer promotes an active demand."""
    config = DiscoveryConfig.load()
    if not (config.notifications_enabled and config.notify_new_reel):
        return 0

    demand = reel.demand
    if demand is None:
        return 0
    if (not demand.is_public
            or demand.moderation_status != "approved"
            or demand.status != demand.Status.OPEN):
        return 0

    creator = reel.creator
    candidates = _follower_ids(creator.id)
    candidates |= _interested_seller_ids(demand.category_id)
    recipients = _sanitize_recipients(
        candidates, exclude_user_id=creator.id,
        cap=config.notification_recipient_limit,
    )

    category = demand.category.name if demand.category_id else "your categories"
    title = "New Reel"
    message = (
        f"{_display_name(creator)} posted a Reel in {category} about "
        f"\"{demand.title}\". Watch the requirements while the demand is "
        f"open."
    )
    for user_id in recipients:
        send_discovery_notification(
            "new_reel_for_you", user_id, title, message,
            demand_id=demand.id, episode=reel.id, demand_title=demand.title,
        )
    return len(recipients)


def notify_demand_activity(demand, milestone):
    """Milestone reached on the buyer's own demand (views, not impressions)."""
    config = DiscoveryConfig.load()
    if not (config.notifications_enabled and config.notify_demand_activity):
        return 0

    message = (
        f"Your demand \"{demand.title}\" has reached {milestone} views. "
        f"Suppliers are reviewing your requirements."
    )
    send_discovery_notification(
        "demand_activity", demand.buyer_id, "Demand Activity", message,
        demand_id=demand.id, episode=milestone, demand_title=demand.title,
    )
    return 1


def notify_demand_updated(demand, changed_fields):
    """The buyer made a meaningful change sellers with offers should know."""
    config = DiscoveryConfig.load()
    if not (config.notifications_enabled and config.notify_demand_updates):
        return 0

    from marketplace.models import Offer

    candidates = set(
        Offer.objects.filter(
            buyer_request=demand,
            status__in=(Offer.Status.PENDING, Offer.Status.ACCEPTED),
        ).values_list("seller_id", flat=True)
    )
    recipients = _sanitize_recipients(
        candidates, exclude_user_id=demand.buyer_id,
        cap=config.notification_recipient_limit,
    )

    labels = {
        "budget": "budget",
        "delivery_deadline": "delivery deadline",
        "quantity": "quantity",
        "title": "title",
    }
    what = ", ".join(labels[f] for f in changed_fields if f in labels)
    episode = int(demand.updated_at.timestamp())
    message = (
        f"The buyer updated the {what or 'requirements'} on "
        f"\"{demand.title}\". Review the latest requirements before your "
        f"offer is evaluated."
    )
    for user_id in recipients:
        send_discovery_notification(
            "demand_updated", user_id, "Demand Updated", message,
            demand_id=demand.id, episode=episode, demand_title=demand.title,
        )
    return len(recipients)
