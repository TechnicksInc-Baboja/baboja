import logging

from celery import shared_task
from django.core.management import call_command


@shared_task(name="marketplace.tasks.expire_verifications_task")
def expire_verifications_task():
    """Cancel escrows whose verification or funding window expired."""
    call_command("expire_verifications")
    return "ok"


@shared_task(
    name="marketplace.tasks.deliver_notification_push_task",
    bind=True, max_retries=3, default_retry_delay=30,
)
def deliver_notification_push_task(self, notification_id):
    """Deliver a notification's push to all registered device tokens.

    Background dispatch entry point. The claim inside
    push_service.deliver_notification_push makes retries safe: a task
    re-run can never send the same notification's push twice.
    """
    from .push_service import deliver_notification_push

    try:
        return deliver_notification_push(notification_id)
    except Exception as e:
        if self.request.retries >= (self.max_retries or 0):
            logging.getLogger(__name__).error(
                f"Push delivery task failed for notification#{notification_id}: {e}"
            )
            raise
        # Transient infrastructure failure (DB hiccup, network): retry —
        # the per-notification claim keeps the outcome idempotent.
        raise self.retry(exc=e)
