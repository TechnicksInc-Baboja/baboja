from django.contrib.auth import get_user_model
from django.db.models import Q
from django.db.models.signals import post_save, pre_save
from django.dispatch import receiver

from marketplace.models import Notification
from .models import Transaction, Wallet


def notify_staff_about_transaction(instance):
    if instance.status != Transaction.Status.COMPLETED:
        return

    wallet = Wallet.objects.select_related("user").get(pk=instance.wallet_id)
    owner = wallet.user
    reference = instance.reference or f"#{instance.pk}"
    message = (
        f"{owner.email} - {instance.get_type_display()} of "
        f"₦{instance.amount:,.2f} ({instance.get_status_display().lower()}). "
        f"Reference: {reference}."
    )
    staff_user_ids = list(
        get_user_model().objects.filter(
            Q(is_staff=True) | Q(is_superuser=True),
            is_active=True,
        ).values_list("pk", flat=True)
    )

    for recipient_id in staff_user_ids:
        Notification.objects.get_or_create(
            recipient_id=recipient_id,
            type=Notification.Type.TRANSACTION_ACTIVITY,
            reference_id=instance.pk,
            defaults={
                "title": "New Wallet Transaction",
                "message": message,
            },
        )


@receiver(pre_save, sender=Transaction, dispatch_uid="transactions.capture_transaction_status")
def capture_previous_transaction_status(sender, instance, raw=False, **kwargs):
    if raw or instance._state.adding or not instance.pk:
        instance._previous_status = None
        return

    instance._previous_status = (
        sender.objects.filter(pk=instance.pk).values_list("status", flat=True).first()
    )


@receiver(post_save, sender=Transaction, dispatch_uid="transactions.notify_staff_on_completion")
def notify_staff_on_transaction_completion(sender, instance, created, raw=False, **kwargs):
    if raw:
        return

    previous_status = getattr(instance, "_previous_status", None)
    if instance.status == Transaction.Status.COMPLETED and (
        created or previous_status != Transaction.Status.COMPLETED
    ):
        notify_staff_about_transaction(instance)
