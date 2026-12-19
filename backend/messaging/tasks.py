from datetime import timedelta

from celery import shared_task
from django.conf import settings
from django.db import transaction
from django.utils import timezone

from .models import CallSession


@shared_task
def expire_unanswered_call_sessions():
    from .call_views import _expire_unanswered_call

    cutoff = timezone.now() - timedelta(
        seconds=settings.CALL_RING_TIMEOUT_SECONDS,
    )
    call_ids = list(
        CallSession.objects.filter(
            status=CallSession.Status.RINGING,
            created_at__lte=cutoff,
        )
        .order_by("created_at")
        .values_list("pk", flat=True)[:500]
    )
    expired_count = 0
    for call_id in call_ids:
        with transaction.atomic():
            call = (
                CallSession.objects.select_for_update()
                .select_related("recipient")
                .filter(
                    pk=call_id,
                    status=CallSession.Status.RINGING,
                    created_at__lte=cutoff,
                )
                .first()
            )
            if call is None:
                continue
            _expire_unanswered_call(call)
            expired_count += 1
    return expired_count
