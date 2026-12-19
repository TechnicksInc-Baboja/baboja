from django.db.models.signals import post_save
from django.dispatch import receiver

from disputes.models import Dispute
from marketplace.models import Order, OrderStatus

from .models import TrustScore


def get_or_create_trust(user):
    return TrustScore.objects.get_or_create(user=user)[0]


@receiver(post_save, sender=Order)
def on_order_save(sender, instance, **kwargs):
    if not instance.pk:
        return
    old = Order.objects.filter(pk=instance.pk).values_list("status", flat=True).first()
    new = instance.status
    if old == new:
        return
    trust = get_or_create_trust(instance.seller)
    if new == OrderStatus.COMPLETED and old != OrderStatus.COMPLETED:
        trust.completed_orders += 1
    elif new == OrderStatus.CANCELLED and old != OrderStatus.CANCELLED:
        trust.cancellations_count += 1
    else:
        return
    trust.recalculate()
    trust.save(update_fields=("score", "completed_orders", "cancellations_count", "updated_at"))


@receiver(post_save, sender=Dispute)
def on_dispute_create(sender, instance, created, **kwargs):
    if not created:
        return
    trust = get_or_create_trust(instance.order.seller)
    trust.disputes_count += 1
    trust.recalculate()
    trust.save(update_fields=("score", "disputes_count", "updated_at"))
