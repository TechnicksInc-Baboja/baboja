"""Signed, expiring links for private dispute evidence.

Evidence files are not public media: the API hands authenticated callers a
short-lived signed URL that admins can open directly (``<img>`` tags cannot
send an Authorization header). The public ``/media/dispute_evidence/`` tree is
blocked for the same reason.
"""
from urllib.parse import quote

from django.core import signing
from django.urls import reverse

DISPUTE_EVIDENCE_SALT = "disputes.evidence"
DISPUTE_EVIDENCE_URL_TTL = 60 * 60 * 24  # 24 hours


def build_dispute_evidence_url(evidence_id):
    token = signing.dumps({"evidence_id": evidence_id}, salt=DISPUTE_EVIDENCE_SALT)
    return (
        f"{reverse('dispute-evidence-download', args=[evidence_id])}"
        f"?token={quote(token, safe='')}"
    )


def read_dispute_evidence_token(token):
    """Decode a token or raise ``signing.BadSignature`` when it is invalid."""
    return signing.loads(
        token,
        salt=DISPUTE_EVIDENCE_SALT,
        max_age=DISPUTE_EVIDENCE_URL_TTL,
    )
