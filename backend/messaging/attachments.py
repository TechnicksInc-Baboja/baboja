"""Signed, expiring links for private message attachments.

Message attachments are not public files: the API never returns a ``/media/``
URL for them. Instead the serializer hands the viewer a short-lived signed API
URL that can be used directly by ``<img>``, ``<video>`` and ``<audio>`` tags
(which cannot send an ``Authorization`` header).
"""
from urllib.parse import quote

from django.core import signing
from django.urls import reverse

MESSAGE_ATTACHMENT_SALT = "messaging.message-attachment"
MESSAGE_ATTACHMENT_URL_TTL = 60 * 60 * 24  # 24 hours


def build_message_attachment_url(message_id, user_id):
    """Return a signed attachment path for one viewer and one message."""
    token = signing.dumps(
        {"message_id": message_id, "user_id": user_id},
        salt=MESSAGE_ATTACHMENT_SALT,
    )
    return f"{reverse('message-attachment', args=[message_id])}?token={quote(token, safe='')}"


def read_message_attachment_token(token):
    """Decode a token or raise ``signing.BadSignature`` when it is invalid."""
    return signing.loads(
        token,
        salt=MESSAGE_ATTACHMENT_SALT,
        max_age=MESSAGE_ATTACHMENT_URL_TTL,
    )