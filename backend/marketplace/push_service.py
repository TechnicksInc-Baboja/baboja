import json
import logging
import time

from django.conf import settings
from django.utils import timezone
from pywebpush import WebPushException, webpush

logger = logging.getLogger(__name__)

# Transient push failures are retried with a short backoff. Delivery to a
# single device token is at-least-once: a retry only happens when the
# earlier attempt never got a delivery response, so a duplicate is far
# less likely than a lost notification.
TRANSIENT_ATTEMPTS = 3
TRANSIENT_BACKOFF_SECONDS = (0.5, 2)


def send_push_notification(subscription, title, body, url="/notifications"):
    try:
        webpush(
            subscription_info={
                "endpoint": subscription.endpoint,
                "keys": {
                    "p256dh": subscription.p256dh_key,
                    "auth": subscription.auth_key,
                },
            },
            data=json.dumps({
                "title": title,
                "body": body,
                "icon": "/favicon.ico",
                "url": url,
            }),
            vapid_private_key=settings.VAPID_PRIVATE_KEY,
            vapid_claims={"sub": f"mailto:{settings.VAPID_CLAIMS_EMAIL}"},
        )
    except WebPushException as e:
        if e.response and e.response.status_code in (410, 403):
            logger.info(f"Removing invalid push subscription {subscription.id} (HTTP {e.response.status_code})")
            subscription.delete()
        else:
            logger.warning(f"Push send failed for {subscription.id}: {e}")
        # Always re-raise: the retry/classification layer
        # (_send_sub_with_retries) relies on seeing the failure to record
        # delivery status and to retry transient errors. Swallowing here
        # would mark undelivered pushes as "sent".
        raise


def deliver_notification_push(notification_id, subscription_ids=None):
    """Deliver a Notification's push on every registered device token.

    This is the single push path for notifications created through the
    in-app database row. It reuses send_push_notification (which deletes
    subscriptions that report they are gone: HTTP 410/403) and records
    the delivery outcome back on the Notification row.

    Duplicate protection: the push_dispatched_at claim is taken with a
    conditional UPDATE, so only one dispatcher — including a retried
    background task — can ever send for a given notification.
    """
    from .models import Notification, PushSubscription

    try:
        notification = Notification.objects.get(pk=notification_id)
    except Notification.DoesNotExist:
        return {"claimed": False, "reason": "missing_notification"}

    # Atomic claim: UPDATE ... WHERE push_dispatched_at IS NULL.
    # Concurrent dispatchers (e.g. a retried background task) get zero
    # rows and must stop.
    claimed = Notification.objects.filter(
        pk=notification.pk, push_dispatched_at__isnull=True,
    ).update(push_dispatched_at=timezone.now())
    if not claimed:
        return {"claimed": False, "reason": "already_dispatched"}

    notification.refresh_from_db(fields=("push_status",))
    if notification.push_status == "skipped":
        # The sender resolved that push is off for this user (channel
        # resolution happens before the in-app row is created); the
        # claim keeps every future dispatcher away.
        return {"claimed": True, "status": "skipped"}

    subs = PushSubscription.objects.filter(user=notification.recipient).only(
        "id", "endpoint", "p256dh_key", "auth_key"
    )
    if subscription_ids:
        subs = subs.filter(id__in=subscription_ids)

    from .signals import get_notification_url
    url = get_notification_url(notification)

    sent = 0
    removed = 0
    transient_failed = []
    permanent_failed = []
    for sub in subs:
        result = _send_sub_with_retries(
            sub, notification.title, notification.message, url
        )
        if result["sent"]:
            sent += 1
        elif result["removed"]:
            removed += 1
        elif result["transient"]:
            transient_failed.append(sub.id)
        else:
            permanent_failed.append(sub.id)

    total = sent + removed + len(transient_failed) + len(permanent_failed)
    if total and sent == total:
        status = "sent"
    elif sent:
        status = "partial"
    elif total:
        status = "failed"
    else:
        status = "sent"  # no device registered — nothing to deliver

    detail = f"{sent}/{total} delivered"
    if removed:
        detail += f"; {removed} invalid token(s) removed"
    if transient_failed:
        detail += f"; {len(transient_failed)} transient failure(s)"
    if permanent_failed:
        detail += f"; {len(permanent_failed)} permanent failure(s)"

    Notification.objects.filter(pk=notification.pk).update(
        push_status=status,
        push_detail=detail[:300],
    )
    return {
        "claimed": True,
        "status": status,
        "delivered": sent,
        "removed": removed,
        "transient_failed_sub_ids": transient_failed,
    }


def _send_sub_with_retries(sub, title, body, url):
    """Send to one subscription, retrying transient failures.

    Returns {"sent": bool, "removed": bool, "transient": bool, "error": str}.
    """
    last_error = ""
    for attempt in range(TRANSIENT_ATTEMPTS):
        try:
            send_push_notification(sub, title, body, url=url)
            return {"sent": True, "removed": False, "transient": False, "error": ""}
        except WebPushException as e:
            if e.response and e.response.status_code in (410, 403):
                logger.info(
                    f"Removing invalid push subscription {sub.id} "
                    f"(HTTP {e.response.status_code})"
                )
                # send_push_notification already removed the row by the
                # same predicate (and unset its pk) — only delete when the
                # instance still points at a live row.
                if sub.pk is not None:
                    sub.delete()
                return {"sent": False, "removed": True, "transient": False,
                        "error": f"invalid token (HTTP {e.response.status_code})"}
            last_error = str(e)
        except Exception as e:
            last_error = str(e)

        if attempt < TRANSIENT_ATTEMPTS - 1:
            time.sleep(
                TRANSIENT_BACKOFF_SECONDS[
                    min(attempt, len(TRANSIENT_BACKOFF_SECONDS) - 1)
                ]
            )

    return {"sent": False, "removed": False, "transient": True,
            "error": last_error[:200]}
