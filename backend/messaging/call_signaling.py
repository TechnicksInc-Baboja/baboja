"""Channels call event envelope: ``{"event": "call:status", "payload": {...}}``.

The WebSocket protocol uses these server/client event names:
``call:initiate``, ``call:incoming``, ``call:ringing``, ``call:accept``,
``call:decline``, ``call:busy``, ``call:unavailable``, ``call:offer``,
``call:answer``, ``call:ice_candidate``, ``call:end``, ``call:missed``,
``call:failed``, ``call:reconnect``, and ``call:status``.

The REST API remains authoritative for call creation, acceptance, ending,
permissions, and history. The socket relays validated signaling; SDP and ICE
data are control messages only. Voice/video media stays on WebRTC.
"""

import hashlib
import json

from asgiref.sync import async_to_sync
from channels.layers import get_channel_layer
from django.core.cache import cache

MAX_CALL_SIGNALING_MESSAGE_BYTES = 256 * 1024
CALL_SIGNAL_RATE_LIMIT_PER_MINUTE = 120
CALL_ICE_RATE_LIMIT_PER_MINUTE = 90
_CALL_SIGNAL_RATE_WINDOW_SECONDS = 60
_CALL_SIGNAL_REPLAY_WINDOW_SECONDS = 60


def call_user_group(user_id):
    return f"call_user_{user_id}"


def _consume_rate_limit(key, limit):
    if cache.add(key, 1, timeout=_CALL_SIGNAL_RATE_WINDOW_SECONDS):
        return True
    try:
        count = cache.incr(key)
    except ValueError:
        if cache.add(key, 1, timeout=_CALL_SIGNAL_RATE_WINDOW_SECONDS):
            return True
        count = cache.incr(key)
    return count <= limit


def claim_call_signal(user_id, event, payload):
    if not _consume_rate_limit(
        f"call-signal:rate:{user_id}",
        CALL_SIGNAL_RATE_LIMIT_PER_MINUTE,
    ):
        return "rate_limited"
    if event == "call:ice_candidate" and not _consume_rate_limit(
        f"call-signal:ice-rate:{user_id}",
        CALL_ICE_RATE_LIMIT_PER_MINUTE,
    ):
        return "rate_limited"

    if event in ("call:offer", "call:answer", "call:ice_candidate"):
        replay_payload = payload
        if event in ("call:offer", "call:answer"):
            field = "offer" if event == "call:offer" else "answer"
            description = payload.get(field)
            if isinstance(description, dict):
                replay_payload = {
                    "call_id": payload.get("call_id"),
                    field: {
                        "type": description.get("type"),
                        "sdp": description.get("sdp"),
                    },
                }
        elif isinstance(payload.get("candidate"), dict):
            candidate = payload["candidate"]
            replay_payload = {
                "call_id": payload.get("call_id"),
                "candidate": {
                    field: candidate.get(field)
                    for field in (
                        "candidate",
                        "sdpMid",
                        "sdpMLineIndex",
                        "usernameFragment",
                    )
                },
            }
        serialized = json.dumps(
            replay_payload,
            sort_keys=True,
            separators=(",", ":"),
        ).encode("utf-8")
        fingerprint = hashlib.sha256(serialized).hexdigest()
        raw_call_id = payload.get("call_id")
        call_id = (
            raw_call_id
            if isinstance(raw_call_id, int) and not isinstance(raw_call_id, bool)
            else "invalid"
        )
        replay_key = (
            f"call-signal:replay:{user_id}:{call_id}:{event}:{fingerprint}"
        )
        if not cache.add(
            replay_key,
            True,
            timeout=_CALL_SIGNAL_REPLAY_WINDOW_SECONDS,
        ):
            return "duplicate_event"
    return None


def publish_call_event(user_id, event, payload):
    channel_layer = get_channel_layer()
    if channel_layer is None:
        raise RuntimeError("The Channels default layer is not configured.")
    async_to_sync(channel_layer.group_send)(
        call_user_group(user_id),
        {"type": "call.event", "event": event, "payload": payload},
    )
