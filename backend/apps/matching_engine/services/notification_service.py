import logging
from datetime import timedelta

from django.conf import settings
from django.utils import timezone

from ..selectors import (get_matching_config, get_notification_preferences,
                          get_push_subscriptions, get_user_email)

logger = logging.getLogger(__name__)

# ── Event → Notification.Type mapping ──────────────────────────────────

EVENT_MAP = {
    "new_match_found": "match_found",
    "sellers_matched": "match_found",
    "matching_wave_expanded": "matching_wave_expanded",
    "opportunity_expiring": "opportunity_expiring",
    "offer_received": "offer_received",
    "negotiation_started": "negotiation_started",
    "negotiation_ended": "negotiation_ended",
    "negotiation_failed": "negotiation_failed",
    "demand_paused": "demand_paused",
    "demand_resumed": "demand_resumed",
    "demand_closed": "demand_closed",
    "opportunity_cancelled_admin": "opportunity_cancelled_admin",
    # Discovery channel (Section 12). Additive only: discovery reuses the
    # in-app row + push pipeline, while the seller-matching events above
    # are untouched.
    "new_demand_for_you": "new_demand_for_you",
    "new_story_for_you": "new_story_for_you",
    "new_reel_for_you": "new_reel_for_you",
    "demand_activity": "demand_activity",
    "demand_updated": "demand_updated",
}

DEFAULT_CHANNELS = ["in_app", "push", "email"]


class NotificationService:
    """Unified notification: in-app + push + email.

    Push delivery reuses the platform's existing device-token pipeline:
    creating the in-app Notification row triggers
    ``marketplace.send_push_notification`` through the post-save
    dispatcher, which sends to every registered Web Push device token,
    deletes invalid ones (HTTP 410/403) and records the delivery status
    on the notification row (push_status / push_detail). It is never
    claimed separately to keep push and the notification centre
    consistent.

    Deduplication: ``notify_once`` guards against duplicate delivery when
    background tasks are retried, using
    matching_engine.NotificationDispatch.
    """

    def __init__(self):
        self.config = get_matching_config()

    def notify(self, event, recipient_id, title, message,
               reference_id=None, channels=None, demand_title=None):
        """Send notification through resolved channels. Returns result dict."""
        # Rate-limit check
        rate_limit = self.config.get("notif_rate_limit_per_hour", 60)
        recent_count = self._count_recent_notifications(recipient_id)
        if recent_count >= rate_limit:
            logger.info(
                f"Rate limit hit for user#{recipient_id}: {recent_count}/{rate_limit} "
                f"in last hour — skipping notification"
            )
            return {"skipped": "rate_limit"}

        # Spam mode check
        if self.config.get("notif_spam_mode", False):
            if self._has_unread_notifications(recipient_id, threshold=5):
                logger.info(
                    f"Spam mode active — user#{recipient_id} has >5 unread — skipping"
                )
                return {"skipped": "spam_mode"}

        channels = self._resolve_channels(event, recipient_id, channels)
        results = {}

        if "in_app" in channels:
            results["in_app"] = self._send_in_app(
                event, recipient_id, title, message, reference_id,
                push_will_dispatch="push" in channels,
            )
        elif "push" in channels:
            # Push-only delivery (no in-app row): straight to the user's
            # registered device tokens via the platform's push service.
            url = self._build_url(event, reference_id)
            results["push"] = self._send_push_direct(
                recipient_id, title, message, url,
            )

        if "email" in channels:
            results["email"] = self._send_email(
                recipient_id, title, message, reference_id, demand_title,
            )

        return results

    def notify_once(self, event, recipient_id, title, message,
                    reference_id=None, demand_id=None, episode=None,
                    channels=None, demand_title=None):
        """Send at most once per (event, recipient, demand[, episode]).

        Returns (results, created). On a retried task the existing
        NotificationDispatch row short-circuits the send, so the
        notification centre and push pipeline never see duplicates.
        """
        from ..models import NotificationDispatch

        demand_id = demand_id if demand_id is not None else reference_id
        key = f"{event}:{recipient_id}:{demand_id or 0}"
        if episode is not None:
            key = f"{key}:{episode}"

        dispatch, created = NotificationDispatch.objects.get_or_create(
            dedupe_key=key,
            defaults={
                "event": event,
                "recipient_id": recipient_id,
                "demand_id": demand_id,
            },
        )
        if not created:
            return {"skipped": "already_dispatched"}, False

        results = self.notify(
            event, recipient_id, title, message, reference_id,
            channels=channels, demand_title=demand_title,
        )
        in_app_id = results.get("in_app")

        dispatch.channel_results = results
        dispatch.in_app_notification_id = (
            in_app_id if isinstance(in_app_id, int) else None
        )
        dispatch.save(update_fields=("channel_results", "in_app_notification_id", "updated_at"))
        return results, True

    # ── Channel resolution ────────────────────────────────────────────

    def _resolve_channels(self, event, recipient_id, explicit_channels):
        """Determine active channels: explicit > user prefs > global toggles."""
        if explicit_channels is not None:
            return explicit_channels

        global_push = self.config.get("notif_push_enabled", True)
        global_email = self.config.get("notif_email_enabled", True)

        prefs = get_notification_preferences(recipient_id)
        event_channels = prefs.get("channels", {}).get(event)

        if event_channels:
            return [
                c for c in event_channels
                if (c != "email" or (prefs.get("email_enabled", True) and global_email))
                and (c != "push" or (prefs.get("push_enabled", True) and global_push))
            ]

        active = list(DEFAULT_CHANNELS)
        if not prefs.get("email_enabled", True) or not global_email:
            active.remove("email")
        if not prefs.get("push_enabled", True) or not global_push:
            active.remove("push")
        return active

    # ── In-app ────────────────────────────────────────────────────────

    def _send_in_app(self, event, recipient_id, title, message, reference_id,
                     push_will_dispatch=True):
        """Create in-app Notification row. Returns ID or None.

        When the push channel is NOT active for this user, the row is
        created with push_status="skipped" so the platform's post-save
        push dispatcher skips it — otherwise it would push by default.
        """
        notif_type = EVENT_MAP.get(event)
        if not notif_type:
            logger.warning(f"Unknown event '{event}' — skipping in-app")
            return None

        try:
            from marketplace.models import Notification
            n = Notification.objects.create(
                recipient_id=recipient_id,
                type=notif_type,
                title=title,
                message=message,
                reference_id=reference_id,
                push_status=("" if push_will_dispatch else "skipped"),
            )
            return n.id
        except Exception as e:
            logger.error(f"In-app notification failed for user#{recipient_id}: {e}")
            return None

    # ── Push ──────────────────────────────────────────────────────────

    def _send_push_direct(self, recipient_id, title, message, url):
        """Push-only path (no in-app row): to all real device tokens."""
        from marketplace.push_service import send_push_notification

        subs = get_push_subscriptions(recipient_id)
        if not subs:
            return False

        sent = 0
        for sub_data in subs:
            try:
                from marketplace.models import PushSubscription
                sub = PushSubscription.objects.get(id=sub_data["id"])
                send_push_notification(sub, title, message, url=url)
                sent += 1
            except PushSubscription.DoesNotExist:
                pass
            except Exception as e:  # push is best-effort on this direct path
                logger.warning(f"Direct push send failed for "
                               f"{sub_data.get('id')}: {e}")

        return sent > 0

    # ── Email ─────────────────────────────────────────────────────────

    def _send_email(self, recipient_id, title, message, reference_id, demand_title):
        """Send HTML + plain-text email. Returns True if sent."""
        from django.core.mail import EmailMultiAlternatives
        from django.template.loader import render_to_string

        email = get_user_email(recipient_id)
        if not email:
            logger.warning(f"No email for user#{recipient_id}")
            return False

        context = {
            "title": title,
            "message": message,
            "demand_title": demand_title or title,
            "reference_id": reference_id,
            "frontend_url": settings.FRONTEND_URL.rstrip("/"),
            "deep_link": self._build_url("new_match_found", reference_id),
        }

        try:
            html_body = render_to_string(
                "emails/notification_email.html", context
            )
            text_body = render_to_string(
                "emails/notification_email.txt", context
            )

            msg = EmailMultiAlternatives(
                subject=title,
                body=text_body,
                from_email=settings.DEFAULT_FROM_EMAIL,
                to=[email],
            )
            msg.attach_alternative(html_body, "text/html")
            msg.send()
            return True
        except Exception as e:
            logger.error(f"Email failed for {email}: {e}")
            return False

    # ── Helpers ───────────────────────────────────────────────────────

    @staticmethod
    def _build_url(event, reference_id):
        frontend = settings.FRONTEND_URL.rstrip("/")
        path = "/notifications"
        if event == "new_match_found" and reference_id:
            path = f"/buyer-requests/{reference_id}"
        elif event == "offer_received" and reference_id:
            path = f"/buyer-requests/{reference_id}"
        elif reference_id:
            path = f"/buyer-requests/{reference_id}"
        return f"{frontend}{path}"

    def _count_recent_notifications(self, recipient_id):
        """Count in-app notifications for the recipient in the last hour."""
        cutoff = timezone.now() - timedelta(hours=1)
        try:
            from marketplace.models import Notification
            return Notification.objects.filter(
                recipient_id=recipient_id,
                created_at__gte=cutoff,
            ).count()
        except Exception:
            return 0

    def _has_unread_notifications(self, recipient_id, threshold=5):
        """Check if the recipient has more than threshold unread notifications."""
        try:
            from marketplace.models import Notification
            return Notification.objects.filter(
                recipient_id=recipient_id,
                is_read=False,
            ).count() > threshold
        except Exception:
            return False
