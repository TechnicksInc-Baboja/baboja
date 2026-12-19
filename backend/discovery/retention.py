"""Bounded retention for raw discovery history.

Ranking reads at most ``PREFERENCE_WINDOW_DAYS`` (30) of interactions and
events; anything older only feeds staff analytics. This purge keeps both
tables from growing forever while staying above that window, so it can never
change a recommendation.
"""

from datetime import timedelta

from django.utils import timezone

from .models import DemandInteraction, DiscoveryConfig, DiscoveryEvent

MIN_RETENTION_DAYS = 31
DELETE_BATCH = 2000


def _cutoff(days):
    return timezone.now() - timedelta(days=max(int(days), MIN_RETENTION_DAYS))


def _purge(model, cutoff):
    deleted = 0
    while True:
        ids = list(
            model.objects.filter(created_at__lt=cutoff)
            .values_list("pk", flat=True)[:DELETE_BATCH]
        )
        if not ids:
            return deleted
        count, _ = model.objects.filter(pk__in=ids).delete()
        deleted += count


def purge_discovery_history(interaction_retention_days=None, event_retention_days=None):
    """Delete over-limit raw signals in bounded batches; return deleted counts."""
    config = DiscoveryConfig.load()
    interactions = _purge(
        DemandInteraction,
        _cutoff(interaction_retention_days or config.interaction_retention_days),
    )
    events = _purge(
        DiscoveryEvent,
        _cutoff(event_retention_days or config.event_retention_days),
    )
    return {"interactions": interactions, "events": events}
