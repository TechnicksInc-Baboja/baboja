"""Lightweight online-presence helpers for the standalone chat app.

A user is considered online when their ``last_seen_at`` is within
``ONLINE_WINDOW``. Clients refresh this with a heartbeat while the chat app
is open, and chat endpoints also refresh it opportunistically so normal
browsing keeps the status accurate.

The helpers deliberately use ``queryset.update()`` instead of ``save()``:
the custom ``User.save`` runs ``full_clean`` on every write, which is far too
expensive for a heartbeat that fires every 30 seconds.
"""

from datetime import timedelta

from django.conf import settings
from django.utils import timezone

# How long a heartbeat keeps the user marked online.
ONLINE_WINDOW = timedelta(
    seconds=getattr(settings, "CHAT_PRESENCE_ONLINE_SECONDS", 120)
)

# Avoid writing on every poll — one presence write per interval is enough.
TOUCH_INTERVAL = timedelta(
    seconds=getattr(settings, "CHAT_PRESENCE_TOUCH_SECONDS", 30)
)


def is_online(last_seen_at):
    if not last_seen_at:
        return False
    return timezone.now() - last_seen_at <= ONLINE_WINDOW


def touch_presence(user, force=False):
    """Mark ``user`` as seen now, at most once per ``TOUCH_INTERVAL``."""
    if not user or not getattr(user, "is_authenticated", False):
        return None
    now = timezone.now()
    last_seen = getattr(user, "last_seen_at", None)
    if not force and last_seen and now - last_seen < TOUCH_INTERVAL:
        return last_seen
    type(user).objects.filter(pk=user.pk).update(last_seen_at=now)
    user.last_seen_at = now
    return now
