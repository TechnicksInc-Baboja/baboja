import logging

from django.db import transaction
from django.db.models.signals import post_save, pre_save
from django.dispatch import receiver

from .models import Notification, NotificationPreference, Order
from .push_service import send_push_notification  # noqa: F401 (re-exported for compatibility)

logger = logging.getLogger(__name__)


NOTIFICATION_URLS = {
    Notification.Type.OFFER_RECEIVED:       "/buyer-requests/{ref}",
    Notification.Type.MATCH_FOUND:          "/buyer-requests/{ref}",
    Notification.Type.OFFER_ACCEPTED:       "/orders/{ref}",
    Notification.Type.OFFER_REJECTED:       "/buyer-requests/{ref}",
    Notification.Type.ESCROW_FUNDED:        "/orders/{ref}",
    Notification.Type.ESCROW_RELEASED:      "/orders/{ref}",
    Notification.Type.ESCROW_REFUNDED:      "/orders/{ref}",
    Notification.Type.ORDER_SHIPPED:        "/orders/{ref}",
    Notification.Type.ORDER_DELIVERED:      "/orders/{ref}",
    Notification.Type.NEW_MESSAGE:          "/messages",
    Notification.Type.INCOMING_CALL:        "/chat?conversation={ref}",
    Notification.Type.CALL_MISSED:          "/chat?conversation={ref}",
    Notification.Type.CALL_DECLINED:        "/chat?conversation={ref}",
    Notification.Type.CALL_BUSY:            "/chat?conversation={ref}",
    Notification.Type.CALL_ENDED:           "/chat?conversation={ref}",
    Notification.Type.CALL_FAILED:          "/chat?conversation={ref}",
    Notification.Type.DISPUTE_OPENED:       "/orders/{ref}",
    Notification.Type.WALLET_DEPOSIT:       "/wallet",
    Notification.Type.WALLET_WITHDRAWAL:    "/wallet",
    Notification.Type.TRANSACTION_ACTIVITY: "/admin/wallets",
    Notification.Type.SIGNUP_WELCOME:       "/dashboard",
    Notification.Type.ESCROW_VERIFY_PENDING: "/orders/{ref}",
    Notification.Type.ESCROW_VERIFIED:      "/orders/{ref}",
    Notification.Type.ESCROW_UNDER_REVIEW:  "/orders/{ref}",
    Notification.Type.ESCROW_SETTLED:       "/orders/{ref}",
    Notification.Type.ESCROW_CANCELLED:     "/orders/{ref}",
    Notification.Type.BUYER_VERIFIED:       "/orders/{ref}",
    Notification.Type.SELLER_VERIFIED:      "/orders/{ref}",
    Notification.Type.VERIFICATION_EXPIRED: "/orders/{ref}",
    Notification.Type.CONTACT_FEE_EXPIRING: "/wallet",
    Notification.Type.CONTACT_FEE_EXPIRED: "/wallet",
    Notification.Type.CONTACT_FEE_PAID: "/wallet",
    Notification.Type.CONTACT_FEE_RECEIVED: "/wallet",
    Notification.Type.NEGOTIATION_STARTED: "/buyer-requests/{ref}",
    Notification.Type.NEGOTIATION_ENDED:   "/buyer-requests/{ref}",
    Notification.Type.DEMAND_PAUSED:       "/buyer-requests/{ref}",
    Notification.Type.DEMAND_RESUMED:      "/buyer-requests/{ref}",
    Notification.Type.DEMAND_CLOSED:       "/buyer-requests/{ref}",
    Notification.Type.NEGOTIATION_FAILED:  "/buyer-requests/{ref}",
    Notification.Type.OPPORTUNITY_EXPIRING: "/buyer-requests/{ref}",
    Notification.Type.MATCHING_WAVE_EXPANDED: "/buyer-requests/{ref}",
    Notification.Type.OPPORTUNITY_CANCELLED_ADMIN: "/buyer-requests/{ref}",
    # Discovery (Section 12): every discovery item points at the demand it
    # is about, so a story/reel tap still lands on live requirements.
    Notification.Type.NEW_DEMAND_FOR_YOU: "/buyer-requests/{ref}",
    Notification.Type.NEW_STORY_FOR_YOU: "/buyer-requests/{ref}",
    Notification.Type.NEW_REEL_FOR_YOU: "/buyer-requests/{ref}",
    Notification.Type.DEMAND_ACTIVITY: "/buyer-requests/{ref}",
    Notification.Type.DEMAND_UPDATED: "/buyer-requests/{ref}",
}

ORDER_NOTIFICATION_TYPES = frozenset(
    notification_type
    for notification_type, url in NOTIFICATION_URLS.items()
    if url.startswith("/orders/")
)


def get_notification_url(notification):
    pattern = NOTIFICATION_URLS.get(notification.type)
    if not pattern:
        return "/notifications"
    if "{ref}" in pattern and notification.reference_id:
        return pattern.format(ref=notification.reference_id)
    return pattern


@receiver(pre_save, sender=Notification)
def set_order_notification_title(sender, instance, **kwargs):
    if instance.type not in ORDER_NOTIFICATION_TYPES or not instance.reference_id:
        return

    order = (
        Order.objects.select_related("buyer_request")
        .filter(pk=instance.reference_id)
        .first()
    )
    if order and order.buyer_request_id and order.buyer_request.title:
        instance.title = order.buyer_request.title


def queue_notification_pushes(notifications):
    notifications = list(notifications)
    if not notifications:
        return

    recipient_ids = {notification.recipient_id for notification in notifications}
    disabled_recipient_ids = set(
        NotificationPreference.objects.filter(
            user_id__in=recipient_ids,
            push_enabled=False,
        ).values_list("user_id", flat=True)
    )
    if all(notification.recipient_id in disabled_recipient_ids for notification in notifications):
        return

    from .tasks import deliver_notification_push_task
    try:
        from celery import current_app
        eager = current_app.conf.task_always_eager
    except Exception:
        eager = True

    def deliver():
        for notification in notifications:
            if notification.recipient_id in disabled_recipient_ids:
                continue
            try:
                if eager:
                    deliver_notification_push_task(notification.pk)
                else:
                    deliver_notification_push_task.delay(notification.pk)
            except Exception:
                logger.exception(
                    "Push delivery failed for notification#%s", notification.pk)

    # Push delivery touches the network (and the notification row). Defer it
    # until the caller's transaction commits so a slow provider can't hold
    # the database write lock; on_commit runs immediately outside a
    # transaction.
    transaction.on_commit(deliver)


@receiver(post_save, sender=Notification)
def push_notification_on_create(sender, instance, created, **kwargs):
    """Dispatch push delivery in the background.

    Delivery happens through the platform-wide push pipeline
    (push_service.deliver_notification_push) so that:
      - the real registered device tokens are used,
      - delivery status is recorded (Notification.push_status/detail),
      - invalid tokens are removed (HTTP 410/403),
      - duplicates are impossible via the push_dispatched_at claim,
      - retried tasks never send twice.

    Users who turned push off in their NotificationPreference are
    skipped: the database notification centre stays authoritative.
    """
    if created:
        queue_notification_pushes([instance])
