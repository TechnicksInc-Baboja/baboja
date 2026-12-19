import logging
from datetime import timedelta

from django.conf import settings
from django.contrib.auth import get_user_model
from django.db import transaction
from django.utils import timezone

logger = logging.getLogger(__name__)


def _strike_limit():
    return max(1, int(getattr(settings, "BUYER_NONPAYMENT_STRIKE_LIMIT", 5)))


def _suspension_hours():
    return max(1, int(getattr(settings, "BUYER_NONPAYMENT_SUSPENSION_HOURS", 48)))


def _notify(recipient, title, message):
    from marketplace.models import Notification

    try:
        Notification.objects.create(
            recipient=recipient,
            type=Notification.Type.ACCOUNT_SUSPENDED,
            title=title,
            message=message,
            reference_id=recipient.pk,
        )
    except Exception:
        logger.exception("Could not notify user %s about %s", recipient.pk, title)


def record_buyer_nonpayment_strike(escrow, reason):
    """Count one buyer-caused escrow failure and apply the timed suspension."""
    if escrow.nonpayment_strike_at:
        return False

    now = timezone.now()
    escrow.nonpayment_strike_at = now
    escrow.nonpayment_strike_reason = reason
    escrow.save(update_fields=(
        "nonpayment_strike_at", "nonpayment_strike_reason", "updated_at",
    ))

    User = get_user_model()
    buyer = User.objects.select_for_update().get(pk=escrow.order.buyer_id)
    buyer.buyer_nonpayment_strikes += 1
    suspended = False
    if (
        buyer.account_status == User.AccountStatus.ACTIVE
        and buyer.buyer_nonpayment_strikes >= _strike_limit()
    ):
        buyer.account_status = User.AccountStatus.SUSPENDED
        buyer.suspended_until = now + timedelta(hours=_suspension_hours())
        buyer.suspension_source = User.SuspensionSource.NONPAYMENT
        buyer.status_changed_at = now
        buyer.status_changed_by = None
        suspended = True

    buyer.save(update_fields=(
        "buyer_nonpayment_strikes",
        "account_status",
        "suspended_until",
        "suspension_source",
        "status_changed_at",
        "status_changed_by",
    ))

    from accounts.models import AuditLog

    AuditLog.objects.create(
        actor=None,
        target_user=buyer,
        action="buyer_nonpayment_strike",
        action_group="user",
        description=f"Buyer nonpayment strike recorded: {reason}",
        details={
            "escrow_id": escrow.pk,
            "order_id": escrow.order_id,
            "reason": reason,
            "strike_count": buyer.buyer_nonpayment_strikes,
            "suspended": suspended,
        },
    )
    if suspended:
        _notify(
            buyer,
            "Account Suspended",
            f"Your account has been suspended for {_suspension_hours()} hours because of {_strike_limit()} consecutive buyer-caused escrow failures.",
        )
    return True


def reset_buyer_nonpayment_strikes(buyer_id):
    User = get_user_model()
    buyer = User.objects.select_for_update().get(pk=buyer_id)
    if buyer.buyer_nonpayment_strikes == 0:
        return False
    buyer.buyer_nonpayment_strikes = 0
    buyer.save(update_fields=("buyer_nonpayment_strikes",))
    return True


def restore_nonpayment_suspension_if_expired(user, now=None):
    User = user.__class__
    now = now or timezone.now()
    if not (
        user.account_status == User.AccountStatus.SUSPENDED
        and user.suspension_source == User.SuspensionSource.NONPAYMENT
        and user.suspended_until
        and user.suspended_until <= now
    ):
        return False

    with transaction.atomic():
        locked = User.objects.select_for_update().get(pk=user.pk)
        if not (
            locked.account_status == User.AccountStatus.SUSPENDED
            and locked.suspension_source == User.SuspensionSource.NONPAYMENT
            and locked.suspended_until
            and locked.suspended_until <= now
        ):
            user.refresh_from_db()
            return False

        locked.account_status = User.AccountStatus.ACTIVE
        locked.suspended_until = None
        locked.suspension_source = ""
        locked.status_changed_at = now
        locked.save(update_fields=(
            "account_status",
            "suspended_until",
            "suspension_source",
            "status_changed_at",
        ))
        user.refresh_from_db()

        from accounts.models import AuditLog

        AuditLog.objects.create(
            actor=None,
            target_user=locked,
            action="nonpayment_suspension_restored",
            action_group="user",
            description="Timed buyer nonpayment suspension restored automatically.",
        )
    return True


def restore_expired_nonpayment_suspensions():
    User = get_user_model()
    now = timezone.now()
    user_ids = list(
        User.objects.filter(
            account_status=User.AccountStatus.SUSPENDED,
            suspension_source=User.SuspensionSource.NONPAYMENT,
            suspended_until__lte=now,
        ).values_list("pk", flat=True)
    )
    restored = 0
    for user_id in user_ids:
        user = User.objects.get(pk=user_id)
        restored += int(restore_nonpayment_suspension_if_expired(user, now=now))
    return restored
