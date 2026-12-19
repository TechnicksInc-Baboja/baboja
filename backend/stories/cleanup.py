from datetime import timedelta

from django.utils import timezone

from .models import Story

DEFAULT_RETENTION_DAYS = 30


def purge_expired_stories(retention_days=DEFAULT_RETENTION_DAYS):
    """Delete Stories that expired long ago, with their uploaded files.

    Expiry itself is enforced lazily at read time; this only keeps the table
    and media storage from growing forever.
    """
    cutoff = timezone.now() - timedelta(days=max(retention_days, 1))
    stories = Story.objects.filter(expires_at__lte=cutoff).prefetch_related("media")
    count = 0
    for story in stories:
        for media in story.media.all():
            if media.file:
                media.file.delete(save=False)
        story.delete()
        count += 1
    return count
