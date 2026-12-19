from celery import shared_task

from .cleanup import purge_expired_reels


@shared_task(name="reels.tasks.purge_expired_reels_task")
def purge_expired_reels_task():
    return purge_expired_reels()
