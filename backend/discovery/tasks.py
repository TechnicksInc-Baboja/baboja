from celery import shared_task

from .retention import purge_discovery_history


@shared_task
def purge_discovery_history_task(
    interaction_retention_days=None, event_retention_days=None,
):
    return purge_discovery_history(
        interaction_retention_days=interaction_retention_days,
        event_retention_days=event_retention_days,
    )
