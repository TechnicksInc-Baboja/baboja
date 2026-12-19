from django.utils import timezone

from .models import Reel


def purge_expired_reels(now=None, batch_size=200):
    """Permanently remove expired Reels and their uploaded media."""
    now = now or timezone.now()
    total = 0

    while True:
        reel_ids = list(
            Reel.objects.filter(expires_at__lte=now)
            .order_by("pk")
            .values_list("pk", flat=True)[:batch_size]
        )
        if not reel_ids:
            return total

        for reel_id in reel_ids:
            reel = Reel.objects.filter(
                pk=reel_id,
                expires_at__lte=now,
            ).first()
            if reel is None:
                continue

            for media in (reel.video, reel.thumbnail):
                if media and media.name:
                    media.storage.delete(media.name)
            reel.delete()
            total += 1
