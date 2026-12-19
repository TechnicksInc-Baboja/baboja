"""Typing-indicator helpers for the standalone chat app."""

from datetime import timedelta

from django.utils import timezone

# A typing signal older than this is treated as stale.
TYPING_WINDOW = timedelta(seconds=6)


def is_typing(typing_at):
    if not typing_at:
        return False
    return timezone.now() - typing_at <= TYPING_WINDOW
