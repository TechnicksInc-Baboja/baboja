from celery import shared_task

from .cleanup import DEFAULT_RETENTION_DAYS, purge_expired_stories


@shared_task
def purge_expired_stories_task(retention_days=DEFAULT_RETENTION_DAYS):
    return purge_expired_stories(retention_days=retention_days)
