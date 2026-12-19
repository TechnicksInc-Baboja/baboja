"""Trigger points for discovery notifications (Section 12).

Each signal only decides *whether* something worth notifying happened;
``discovery.notifications`` owns recipients, preferences and the daily
cap. No Celery/Redis work is introduced: everything is an idempotent,
lightweight hook on the request that caused the event.
"""
from django.db.models.signals import post_save, pre_save
from django.dispatch import receiver
from django.utils import timezone

from marketplace.models import BuyerRequest
from reels.models import Reel
from stories.models import Story

from . import notifications
from .models import DemandInteraction

# Views/engagement milestones on a buyer's own demand. Impressions are
# deliberately excluded: opening a feed never counts as interest.
VIEW_MILESTONES = (10, 50, 100, 250, 500, 1000)

# Edits that materially change what sellers are pricing against.
MEANINGFUL_UPDATE_FIELDS = ("budget", "delivery_deadline", "quantity", "title")


def _is_live(demand):
    return bool(
        demand
        and demand.is_public
        and demand.moderation_status == BuyerRequest.ModerationStatus.APPROVED
        and demand.status == BuyerRequest.Status.OPEN
    )


@receiver(pre_save, sender=BuyerRequest)
def snapshot_buyer_request(sender, instance, raw=False, **kwargs):
    if raw or not instance.pk:
        return
    instance._discovery_prev = (
        BuyerRequest.objects.filter(pk=instance.pk)
        .values(*MEANINGFUL_UPDATE_FIELDS).first()
    )


@receiver(post_save, sender=BuyerRequest)
def on_buyer_request_saved(sender, instance, created, raw=False,
                           update_fields=None, **kwargs):
    if raw:
        return
    fields = set(update_fields or ())

    # Visibility transition (approval, unhide, re-publication) or a demand
    # created already public. notify_once dedupes repeat saves.
    became_visible = created or bool(fields & {"moderation_status", "is_public"})
    if became_visible and _is_live(instance):
        notifications.notify_new_demand(instance)

    prev = getattr(instance, "_discovery_prev", None)
    if prev and not created and _is_live(instance):
        changed = [
            f for f in MEANINGFUL_UPDATE_FIELDS
            if prev.get(f) != getattr(instance, f)
        ]
        if changed:
            notifications.notify_demand_updated(instance, changed)
    instance._discovery_prev = None


@receiver(post_save, sender=DemandInteraction)
def on_demand_interaction(sender, instance, created, raw=False, **kwargs):
    if raw or not created:
        return
    if instance.kind != DemandInteraction.Kind.DETAIL_VIEW:
        return
    if instance.demand.buyer_id == instance.user_id:
        return
    count = DemandInteraction.objects.filter(
        demand_id=instance.demand_id,
        kind=DemandInteraction.Kind.DETAIL_VIEW,
    ).count()
    if count in VIEW_MILESTONES:
        notifications.notify_demand_activity(instance.demand, count)


@receiver(post_save, sender=Story)
def on_story_saved(sender, instance, created, raw=False,
                   update_fields=None, **kwargs):
    if raw:
        return
    fields = set(update_fields or ())
    if not (created or "moderation_status" in fields):
        return
    if instance.is_deleted:
        return
    if instance.moderation_status != Story.ModerationStatus.APPROVED:
        return
    if instance.expires_at <= timezone.now():
        return
    notifications.notify_new_story(instance)


@receiver(post_save, sender=Reel)
def on_reel_saved(sender, instance, created, raw=False,
                  update_fields=None, **kwargs):
    if raw:
        return
    fields = set(update_fields or ())
    if not (created or "moderation_status" in fields):
        return
    if instance.is_deleted:
        return
    if instance.moderation_status != Reel.ModerationStatus.APPROVED:
        return
    notifications.notify_new_reel(instance)
