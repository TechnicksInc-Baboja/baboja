from django.db import models
from django.utils import timezone

from .models import AuditLog, StaffProfile


def log_audit(
    actor,
    action,
    action_group,
    target_user=None,
    resource_type="",
    resource_id=None,
    resource_ref="",
    description="",
    details=None,
    status="success",
    request=None,
):
    ip_address = None
    user_agent = ""
    if request:
        ip_address = request.META.get("REMOTE_ADDR") or request.META.get(
            "HTTP_X_FORWARDED_FOR", ""
        ).split(",")[0].strip() or None
        user_agent = request.META.get("HTTP_USER_AGENT", "")

    entry = AuditLog.objects.create(
        actor=actor,
        actor_email=actor.email if actor else "",
        target_user=target_user,
        target_email=target_user.email if target_user else "",
        resource_type=resource_type,
        resource_id=resource_id,
        resource_ref=resource_ref,
        action=action,
        action_group=action_group,
        description=description,
        details=details or {},
        status=status,
        ip_address=ip_address,
        user_agent=user_agent,
    )

    try:
        profile = StaffProfile.objects.filter(user=actor).first()
        if profile:
            StaffProfile.objects.filter(pk=profile.pk).update(
                last_activity_at=timezone.now(),
                activity_count=models.F("activity_count") + 1,
            )
    except Exception:
        pass

    return entry
