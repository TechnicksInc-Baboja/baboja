import asyncio
import json
import time

from channels.db import database_sync_to_async
from channels.generic.websocket import AsyncJsonWebsocketConsumer
from django.db import transaction
from django.utils import timezone
from rest_framework.exceptions import PermissionDenied, ValidationError

from .call_signaling import (
    MAX_CALL_SIGNALING_MESSAGE_BYTES,
    claim_call_signal,
    call_user_group,
)
from .call_permissions import CallPermissionService
from .call_views import (
    CallAnswerSerializer,
    CallCandidateSerializer,
    CallSessionSerializer,
    _expire_unanswered_call,
    _finish_call,
    _session_description,
)
from .models import CallSession, CallSignal, Conversation


def _call_payload(call, user_id):
    data = CallSessionSerializer(call).data
    data.pop("offer", None)
    data.pop("answer", None)
    data["initiated_by_me"] = call.initiator_id == user_id
    return data


def _call_user(call, user_id):
    return call.initiator if user_id == call.initiator_id else call.recipient


@database_sync_to_async
def _get_call_for_socket(call_id, user_id, require_active_access=True):
    access_error = None
    with transaction.atomic():
        call = (
            CallSession.objects.select_for_update()
            .select_related(
                "conversation__buyer",
                "conversation__seller",
                "initiator",
                "recipient",
            )
            .filter(pk=call_id)
            .first()
        )
        if call is None:
            raise ValidationError({"detail": "The call could not be found."})
        if user_id not in (call.initiator_id, call.recipient_id):
            raise PermissionDenied("You are not a participant in this call.")
        _expire_unanswered_call(call)
        try:
            CallPermissionService.authorize_call_participant(
                call,
                _call_user(call, user_id),
                require_active_access=require_active_access,
            )
        except PermissionDenied as exc:
            if call.status in CallPermissionService.ACTIVE_STATUSES:
                _finish_call(call, CallSession.Status.ENDED)
            access_error = exc
    if access_error:
        raise access_error
    return call


@database_sync_to_async
def _save_candidate(call_id, user_id, candidate_data):
    serializer = CallCandidateSerializer(data={"candidate": candidate_data})
    serializer.is_valid(raise_exception=True)
    with transaction.atomic():
        call = (
            CallSession.objects.select_for_update()
            .select_related(
                "conversation__buyer",
                "conversation__seller",
                "initiator",
                "recipient",
            )
            .filter(pk=call_id)
            .first()
        )
        if call is None:
            raise ValidationError({"detail": "The call could not be found."})
        if user_id not in (call.initiator_id, call.recipient_id):
            raise PermissionDenied("You are not a participant in this call.")
        _expire_unanswered_call(call)
        CallPermissionService.authorize_call_participant(
            call, _call_user(call, user_id),
        )
        if not (
            call.status == CallSession.Status.CONNECTED
            or (
                call.status == CallSession.Status.RINGING
                and user_id == call.initiator_id
            )
        ):
            raise ValidationError({"detail": "ICE candidates are not accepted in this call state."})
        signal = CallSignal.objects.create(
            call=call,
            sender_id=user_id,
            candidate=serializer.validated_data["candidate"],
        )
        call.last_activity_at = timezone.now()
        call.save(update_fields=("last_activity_at", "updated_at"))
        return call, signal


@database_sync_to_async
def _touch_call(call_id, user_id):
    with transaction.atomic():
        call = (
            CallSession.objects.select_for_update()
            .select_related(
                "conversation__buyer",
                "conversation__seller",
                "initiator",
                "recipient",
            )
            .filter(pk=call_id)
            .first()
        )
        if call is None:
            raise ValidationError({"detail": "The call could not be found."})
        if user_id not in (call.initiator_id, call.recipient_id):
            raise PermissionDenied("You are not a participant in this call.")
        _expire_unanswered_call(call)
        CallPermissionService.authorize_call_participant(
            call,
            _call_user(call, user_id),
            require_active_access=call.status in CallPermissionService.ACTIVE_STATUSES,
        )
        if call.status in (CallSession.Status.RINGING, CallSession.Status.CONNECTED):
            call.last_activity_at = timezone.now()
            call.save(update_fields=("last_activity_at", "updated_at"))
        return call


@database_sync_to_async
def _fail_call(call_id, user_id, reason):
    with transaction.atomic():
        call = (
            CallSession.objects.select_for_update()
            .select_related("initiator", "recipient")
            .filter(pk=call_id)
            .first()
        )
        if call is None:
            raise ValidationError({"detail": "The call could not be found."})
        if user_id not in (call.initiator_id, call.recipient_id):
            raise PermissionDenied("You are not a participant in this call.")
        _expire_unanswered_call(call)
        CallPermissionService.authorize_call_participant(
            call,
            _call_user(call, user_id),
            require_active_access=False,
        )
        if call.status not in (CallSession.Status.RINGING, CallSession.Status.CONNECTED):
            raise ValidationError({"detail": "Only an active call can fail."})
        _finish_call(
            call,
            CallSession.Status.FAILED,
            notification_title="Call connection failed",
            mark_notification_read=True,
            end_reason=reason,
            actor_id=user_id,
        )
        return call


class CallSignalingConsumer(AsyncJsonWebsocketConsumer):
    async def receive(self, text_data=None, bytes_data=None, **kwargs):
        if bytes_data is not None or not isinstance(text_data, str):
            await self.close(code=1003)
            return
        if not text_data:
            await self.close(code=1007)
            return
        if (
            len(text_data) > MAX_CALL_SIGNALING_MESSAGE_BYTES
            or len(text_data.encode("utf-8")) > MAX_CALL_SIGNALING_MESSAGE_BYTES
        ):
            await self.close(code=1009)
            return
        try:
            content = await self.decode_json(text_data)
        except json.JSONDecodeError:
            await self.close(code=1007)
            return
        await self.receive_json(content, **kwargs)

    async def connect(self):
        user = self.scope.get("user")
        if not user or not user.is_authenticated:
            await self.close(code=4401)
            return
        self.user_id = user.pk
        self.group_name = call_user_group(user.pk)
        await self.channel_layer.group_add(self.group_name, self.channel_name)
        await self.accept(subprotocol="jwt")
        expires_at = self.scope.get("jwt_expires_at")
        if expires_at:
            self.expiry_task = asyncio.create_task(self._close_when_token_expires(expires_at))
        else:
            self.expiry_task = None

    async def disconnect(self, close_code):
        task = getattr(self, "expiry_task", None)
        if task and task is not asyncio.current_task():
            task.cancel()
        if hasattr(self, "group_name"):
            await self.channel_layer.group_discard(self.group_name, self.channel_name)

    async def _close_when_token_expires(self, expires_at):
        await asyncio.sleep(max(0, expires_at - time.time()))
        await self.close(code=4401)

    async def receive_json(self, content, **kwargs):
        if time.time() >= self.scope.get("jwt_expires_at", 0):
            await self.close(code=4401)
            return
        if (
            not isinstance(content, dict)
            or set(content) != {"event", "payload"}
            or not isinstance(content.get("event"), str)
            or not isinstance(content.get("payload"), dict)
        ):
            await self._send_event("call:failed", {
                "detail": "Expected an event and payload object.",
            })
            return

        event = content["event"]
        payload = content["payload"]
        limit_error = await database_sync_to_async(claim_call_signal)(
            self.user_id,
            event,
            payload,
        )
        if limit_error:
            messages = {
                "rate_limited": "Signaling rate limit exceeded.",
                "duplicate_event": "This signaling event was already received.",
            }
            await self._send_event("call:failed", {
                "code": limit_error,
                "detail": messages[limit_error],
            })
            return
        handlers = {
            "call:offer": self._offer,
            "call:answer": self._answer,
            "call:ice_candidate": self._ice_candidate,
            "call:failed": self._failed,
            "call:reconnect": self._reconnect,
            "call:status": self._status,
        }
        handler = handlers.get(event)
        if handler is None:
            await self._send_event("call:failed", {
                "detail": "This event is not accepted from clients.",
            })
            return
        try:
            await handler(payload)
        except (PermissionDenied, ValidationError, TypeError, ValueError) as exc:
            await self._report_error(exc)

    async def _report_error(self, error):
        detail = getattr(error, "detail", None)
        if isinstance(detail, dict):
            raw_code = detail.get("code")
            code = str(raw_code) if isinstance(raw_code, str) else "call_failed"
            raw_message = detail.get("detail")
            if raw_message is not None:
                message = str(raw_message)
            else:
                message = "; ".join(
                    f"{field}: {', '.join(str(item) for item in values)}"
                    if isinstance(values, (list, tuple))
                    else f"{field}: {values}"
                    for field, values in detail.items()
                    if field != "code"
                ) or "Call signaling was rejected."
        else:
            code = str(getattr(error, "default_code", "call_failed"))
            message = str(detail or error)
        event = "call:unavailable" if code == "contact_access_expired" else "call:failed"
        await self._send_event(event, {"code": code, "detail": message})

    @staticmethod
    def _call_id(payload, expected_fields=("call_id",)):
        if set(payload) != set(expected_fields):
            raise ValidationError({"detail": "The event payload has invalid fields."})
        call_id = payload.get("call_id")
        if isinstance(call_id, bool) or not isinstance(call_id, int) or call_id < 1:
            raise ValidationError({"call_id": "A valid call id is required."})
        return call_id

    async def _send_event(self, event, payload):
        await self.send_json({"event": event, "payload": payload})

    async def call_event(self, event):
        await self._send_event(event["event"], event["payload"])

    async def _send_to_user(self, user_id, event, payload):
        await self.channel_layer.group_send(
            call_user_group(user_id),
            {"type": "call.event", "event": event, "payload": payload},
        )

    async def _offer(self, payload):
        call_id = self._call_id(payload, ("call_id", "offer"))
        offer = _session_description(payload["offer"], "offer")
        call = await _get_call_for_socket(call_id, self.user_id)
        if call.status != CallSession.Status.CONNECTED:
            raise ValidationError({"detail": "Call offers require a connected call."})
        await self._send_to_user(
            call.recipient_id if self.user_id == call.initiator_id else call.initiator_id,
            "call:offer",
            {"call_id": call.pk, "offer": offer},
        )

    async def _answer(self, payload):
        call_id = self._call_id(payload, ("call_id", "answer"))
        serializer = CallAnswerSerializer(data={"answer": payload["answer"]})
        serializer.is_valid(raise_exception=True)
        call = await _get_call_for_socket(call_id, self.user_id)
        if call.status != CallSession.Status.CONNECTED:
            raise ValidationError({"detail": "Call answers require a connected call."})
        await self._send_to_user(
            call.recipient_id if self.user_id == call.initiator_id else call.initiator_id,
            "call:answer",
            {"call_id": call.pk, "answer": serializer.validated_data["answer"]},
        )

    async def _ice_candidate(self, payload):
        call_id = self._call_id(payload, ("call_id", "candidate"))
        call, signal = await _save_candidate(
            call_id, self.user_id, payload["candidate"],
        )
        recipient_id = (
            call.recipient_id if self.user_id == call.initiator_id
            else call.initiator_id
        )
        await self._send_event("call:ice_candidate", {
            "call_id": call.pk, "signal_id": signal.pk, "accepted": True,
        })
        await self._send_to_user(recipient_id, "call:ice_candidate", {
            "call_id": call.pk,
            "signal_id": signal.pk,
            "candidate": signal.candidate,
        })

    async def _failed(self, payload):
        call_id = self._call_id(payload, ("call_id", "reason"))
        reason = payload.get("reason")
        if not isinstance(reason, str) or not reason.strip() or len(reason) > 32:
            raise ValidationError({"reason": "Failure reasons must be 32 characters or fewer."})
        call = await _fail_call(call_id, self.user_id, reason)
        await self._send_event("call:status", {
            "call": _call_payload(call, self.user_id),
        })

    async def _reconnect(self, payload):
        await self._send_call_status(self._call_id(payload), reconnect=True)

    async def _status(self, payload):
        await self._send_call_status(self._call_id(payload), reconnect=False)

    async def _send_call_status(self, call_id, reconnect):
        call = await _touch_call(call_id, self.user_id) if reconnect else await _get_call_for_socket(
            call_id, self.user_id,
        )
        await self._send_event("call:status", {
            "call": _call_payload(call, self.user_id),
        })
        if call.status == CallSession.Status.RINGING and self.user_id == call.recipient_id:
            await self._send_event("call:offer", {
                "call_id": call.pk, "offer": call.offer,
            })
        if call.status == CallSession.Status.CONNECTED and self.user_id == call.initiator_id:
            await self._send_event("call:answer", {
                "call_id": call.pk, "answer": call.answer,
            })
        if reconnect:
            peer_id = (
                call.recipient_id
                if self.user_id == call.initiator_id
                else call.initiator_id
            )
            await self._send_to_user(
                peer_id,
                "call:reconnect",
                {"call_id": call.pk},
            )
