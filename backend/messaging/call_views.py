import base64
import hashlib
import hmac
import time
from collections.abc import Mapping
from datetime import timedelta

from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.exceptions import ImproperlyConfigured
from django.db import IntegrityError, transaction
from django.db.models import F, Q
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import permissions, serializers, status
from rest_framework.generics import ListAPIView
from rest_framework.exceptions import APIException, PermissionDenied, ValidationError
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from marketplace.models import Notification
from platform_settings.models import PlatformSetting
from .call_permissions import CallPermissionService
from .call_signaling import publish_call_event
from .models import CallSession, CallSignal, Conversation

User = get_user_model()


class CallsDisabled(APIException):
    status_code = status.HTTP_503_SERVICE_UNAVAILABLE
    default_detail = "In-app calling is currently unavailable."
    default_code = "calling_disabled"


def _calling_is_enabled():
    enabled = PlatformSetting.get_value("calling_enabled", True)
    if not isinstance(enabled, bool):
        raise ImproperlyConfigured(
            "The calling_enabled platform setting must be a boolean."
        )
    return enabled


def _require_calling_enabled():
    if not _calling_is_enabled():
        raise CallsDisabled()


def _session_description(value, expected_type):
    if not isinstance(value, dict):
        raise serializers.ValidationError("A valid WebRTC session description is required.")
    if set(value) != {"type", "sdp"}:
        raise serializers.ValidationError("Session descriptions may contain only type and sdp.")
    if value.get("type") != expected_type:
        raise serializers.ValidationError(f"Session description type must be '{expected_type}'.")
    sdp = value.get("sdp")
    if not isinstance(sdp, str) or not sdp.strip() or len(sdp) > 100_000:
        raise serializers.ValidationError("Session description must contain a valid SDP.")
    return {"type": expected_type, "sdp": sdp}


class StrictInputSerializer(serializers.Serializer):
    def to_internal_value(self, data):
        if isinstance(data, Mapping):
            unexpected = set(data) - set(self.fields)
            if unexpected:
                raise serializers.ValidationError({
                    field: "Unexpected field."
                    for field in sorted(unexpected)
                })
        return super().to_internal_value(data)


class CallStartSerializer(StrictInputSerializer):
    mode = serializers.ChoiceField(choices=CallSession.Mode.choices)
    offer = serializers.JSONField()

    def validate_offer(self, value):
        return _session_description(value, "offer")


class CallAnswerSerializer(StrictInputSerializer):
    answer = serializers.JSONField()

    def validate_answer(self, value):
        return _session_description(value, "answer")


class CallEndSerializer(StrictInputSerializer):
    action = serializers.ChoiceField(
        choices=("cancel", "decline", "busy", "failed", "end"),
    )


class CallCandidateSerializer(StrictInputSerializer):
    candidate = serializers.JSONField()

    def validate_candidate(self, value):
        if not isinstance(value, dict):
            raise serializers.ValidationError("A valid ICE candidate is required.")
        allowed_fields = {
            "candidate", "sdpMid", "sdpMLineIndex", "usernameFragment",
        }
        unexpected = set(value) - allowed_fields
        if unexpected:
            raise serializers.ValidationError({
                field: "Unexpected field."
                for field in sorted(unexpected)
            })
        candidate = value.get("candidate")
        if not isinstance(candidate, str) or not candidate.strip() or len(candidate) > 2048:
            raise serializers.ValidationError("ICE candidate must be a non-empty string.")
        sdp_mid = value.get("sdpMid")
        if sdp_mid is not None and (not isinstance(sdp_mid, str) or len(sdp_mid) > 256):
            raise serializers.ValidationError("sdpMid must be a string of 256 characters or fewer.")
        line_index = value.get("sdpMLineIndex")
        if line_index is not None and (
            isinstance(line_index, bool) or not isinstance(line_index, int) or line_index < 0
        ):
            raise serializers.ValidationError("sdpMLineIndex must be a non-negative integer.")
        username_fragment = value.get("usernameFragment")
        if username_fragment is not None and (
            not isinstance(username_fragment, str) or len(username_fragment) > 256
        ):
            raise serializers.ValidationError(
                "usernameFragment must be a string of 256 characters or fewer."
            )
        return {
            "candidate": candidate,
            "sdpMid": sdp_mid,
            "sdpMLineIndex": line_index,
            "usernameFragment": username_fragment,
        }


class CallSessionSerializer(serializers.ModelSerializer):
    initiated_by_me = serializers.SerializerMethodField()

    class Meta:
        model = CallSession
        fields = (
            "id", "conversation_id", "initiator_id", "recipient_id", "mode",
            "status", "offer", "answer", "initiated_by_me", "created_at",
            "answered_at", "ended_at", "duration_seconds", "end_reason",
        )

    def get_initiated_by_me(self, obj):
        request = self.context.get("request")
        return bool(request and request.user.is_authenticated and obj.initiator_id == request.user.id)


class CallHistorySerializer(serializers.ModelSerializer):
    buyer_id = serializers.IntegerField(source="conversation.buyer_id", read_only=True)
    seller_id = serializers.IntegerField(source="conversation.seller_id", read_only=True)
    initiator_name = serializers.SerializerMethodField()
    recipient_name = serializers.SerializerMethodField()
    initiator_role = serializers.SerializerMethodField()
    recipient_role = serializers.SerializerMethodField()
    buyer_request_title = serializers.SerializerMethodField()
    buyer_request_id = serializers.IntegerField(
        source="conversation.buyer_request_id",
        read_only=True,
    )

    class Meta:
        model = CallSession
        fields = (
            "id", "conversation_id", "buyer_id", "seller_id",
            "buyer_request_id", "initiator_id", "recipient_id", "mode",
            "initiator_name", "recipient_name", "initiator_role",
            "recipient_role", "buyer_request_title", "status", "created_at", "answered_at", "ended_at",
            "duration_seconds", "end_reason",
        )

    @staticmethod
    def _name(user):
        return user.get_full_name() or user.email

    @staticmethod
    def _role(user):
        if user.is_buyer:
            return "buyer"
        if user.is_seller:
            return "seller"
        return "user"

    def get_initiator_name(self, obj):
        return self._name(obj.initiator)

    def get_recipient_name(self, obj):
        return self._name(obj.recipient)

    def get_initiator_role(self, obj):
        return self._role(obj.initiator)

    def get_recipient_role(self, obj):
        return self._role(obj.recipient)

    def get_buyer_request_title(self, obj):
        buyer_request = obj.conversation.buyer_request
        return buyer_request.title if buyer_request else None


class CallSignalSerializer(serializers.ModelSerializer):
    class Meta:
        model = CallSignal
        fields = ("id", "candidate", "created_at")


class IncomingCallSerializer(serializers.ModelSerializer):
    initiator_name = serializers.SerializerMethodField()

    class Meta:
        model = CallSession
        fields = ("id", "conversation_id", "mode", "status", "initiator_name")

    def get_initiator_name(self, obj):
        return obj.initiator.get_full_name() or obj.initiator.email


def _require_contact_access(conversation):
    return CallPermissionService.validate_conversation(
        conversation.buyer,
        conversation,
        require_active=False,
        require_contact_access=True,
    )


def _can_initiate_call(conversation, user):
    return CallPermissionService.can_initiate(user, conversation)


def _end_call_if_contact_access_unavailable(call):
    if call.status not in (CallSession.Status.RINGING, CallSession.Status.CONNECTED):
        return False
    try:
        _require_contact_access(call.conversation)
    except PermissionDenied:
        _finish_call(call, CallSession.Status.ENDED)
        return True
    return False


def _other_participant(conversation, user):
    if user.pk == conversation.buyer_id:
        return conversation.seller
    if user.pk == conversation.seller_id:
        return conversation.buyer
    raise PermissionDenied("You are not a participant in this conversation.")


def _assert_unblocked(user, other):
    if user.pk == other.pk:
        raise PermissionDenied("You cannot call yourself.")
    buyer, seller = (
        (user, other) if user.is_buyer else (other, user)
    )
    CallPermissionService.validate_users(buyer, seller)


def _finish_call(
    call, final_status, notification_title=None, mark_notification_read=False,
    end_reason=None, actor_id=None,
):
    with transaction.atomic():
        current = CallSession.objects.select_for_update().get(pk=call.pk)
        if current.status not in CallPermissionService.ACTIVE_STATUSES:
            call.refresh_from_db()
            return False

        current.status = final_status
        current.ended_at = timezone.now()
        current.end_reason = end_reason or final_status
        current.duration_seconds = (
            max(0, int((current.ended_at - current.answered_at).total_seconds()))
            if current.answered_at else 0
        )
        current.offer = {}
        current.answer = None
        current.save(update_fields=(
            "status", "ended_at", "end_reason", "duration_seconds",
            "offer", "answer", "updated_at",
        ))
        current.signals.all().delete()
        if notification_title:
            Notification.objects.filter(
                recipient=current.recipient,
                type=Notification.Type.INCOMING_CALL,
                reference_id=current.conversation_id,
                created_at__gte=current.created_at,
            ).update(
                title=notification_title,
                message=notification_title,
                is_read=True if mark_notification_read else F("is_read"),
            )
        mode_label = "video" if current.mode == CallSession.Mode.VIDEO else "voice"
        notification_details = {
            CallSession.Status.MISSED: (
                Notification.Type.CALL_MISSED,
                "Missed call",
                f"Your {mode_label} call was not answered.",
                (current.initiator_id,),
            ),
            CallSession.Status.DECLINED: (
                Notification.Type.CALL_DECLINED,
                "Call declined",
                f"Your {mode_label} call was declined.",
                (current.initiator_id,),
            ),
            CallSession.Status.BUSY: (
                Notification.Type.CALL_BUSY,
                "Recipient is busy",
                f"Your {mode_label} call could not connect because the recipient is busy.",
                (current.initiator_id,),
            ),
            CallSession.Status.ENDED: (
                Notification.Type.CALL_ENDED,
                "Call ended",
                f"Your {mode_label} call has ended.",
                tuple(
                    participant_id
                    for participant_id in (current.initiator_id, current.recipient_id)
                    if actor_id is None or participant_id != actor_id
                ),
            ),
            CallSession.Status.FAILED: (
                Notification.Type.CALL_FAILED,
                "Call connection failed",
                f"Your {mode_label} call failed to connect.",
                tuple(
                    participant_id
                    for participant_id in (current.initiator_id, current.recipient_id)
                    if actor_id is None or participant_id != actor_id
                ),
            ),
        }.get(final_status)
        if notification_details:
            notification_type, title, message, recipient_ids = notification_details
            for recipient_id in recipient_ids:
                Notification.objects.create(
                    recipient_id=recipient_id,
                    type=notification_type,
                    title=title,
                    message=message,
                    reference_id=current.conversation_id,
                )
        event = {
            CallSession.Status.MISSED: "call:missed",
            CallSession.Status.DECLINED: "call:decline",
            CallSession.Status.BUSY: "call:busy",
            CallSession.Status.FAILED: "call:failed",
            CallSession.Status.ENDED: "call:end",
            CallSession.Status.CANCELLED: "call:end",
        }.get(final_status, "call:status")
        payload = {
            "call_id": current.pk,
            "conversation_id": current.conversation_id,
            "status": current.status,
            "end_reason": current.end_reason,
            "duration_seconds": current.duration_seconds,
        }
        call.refresh_from_db()
        transaction.on_commit(
            lambda: _publish_to_call_participants(current, event, payload),
        )
        return True


def _copy_call_state(source, target):
    for field in (
        "status", "answered_at", "ended_at", "duration_seconds",
        "end_reason", "last_activity_at", "offer", "answer", "updated_at",
    ):
        setattr(target, field, getattr(source, field))


def _publish_to_call_participants(call, event, payload):
    publish_call_event(call.initiator_id, event, payload)
    publish_call_event(call.recipient_id, event, payload)


def _get_conversation(
    request, conversation_id, require_contact_access=False, require_active=True,
    validate=True,
):
    conversation = get_object_or_404(
        Conversation.objects.select_related("buyer", "seller", "buyer_request").filter(
            Q(buyer=request.user) | Q(seller=request.user)
        ),
        pk=conversation_id,
    )
    if validate:
        CallPermissionService.validate_conversation(
            request.user,
            conversation,
            require_active=require_active,
            require_contact_access=require_contact_access,
        )
    return conversation


def _expire_unanswered_call(call):
    with transaction.atomic():
        current = CallSession.objects.select_for_update().filter(pk=call.pk).first()
        if current and (
            current.status == CallSession.Status.RINGING
            and current.created_at <= timezone.now() - timedelta(
                seconds=settings.CALL_RING_TIMEOUT_SECONDS,
            )
        ):
            mode_label = "video" if current.mode == CallSession.Mode.VIDEO else "voice"
            _finish_call(current, CallSession.Status.MISSED, f"Missed {mode_label} call")
            _copy_call_state(current, call)
        elif current:
            _copy_call_state(current, call)
    return call


def _expire_inactive_call(call):
    with transaction.atomic():
        current = CallSession.objects.select_for_update().filter(pk=call.pk).first()
        now = timezone.now()
        if (
            current
            and current.status == CallSession.Status.CONNECTED
            and current.last_activity_at <= now - timedelta(
                seconds=settings.CALL_ACTIVE_TIMEOUT_SECONDS,
            )
        ):
            _finish_call(current, CallSession.Status.ENDED)
            _copy_call_state(current, call)
        elif current and current.status == CallSession.Status.CONNECTED:
            if current.last_activity_at <= now - timedelta(seconds=30):
                current.last_activity_at = now
                current.save(update_fields=("last_activity_at", "updated_at"))
            _copy_call_state(current, call)
    return call


def _call_response(call, request):
    return CallSessionSerializer(call, context={"request": request}).data


class CallConfigurationView(APIView):
    permission_classes = (permissions.IsAuthenticated,)

    def get(self, request):
        enabled = _calling_is_enabled()
        ice_servers = [
            {"urls": url}
            for url in settings.CALL_STUN_URLS
        ] if enabled else []
        if enabled and settings.CALL_TURN_URLS and settings.CALL_TURN_SHARED_SECRET:
            expires = int(time.time()) + 3600
            username = f"{expires}:{request.user.pk}"
            credential = base64.b64encode(
                hmac.new(
                    settings.CALL_TURN_SHARED_SECRET.encode("utf-8"),
                    username.encode("utf-8"),
                    hashlib.sha1,
                ).digest()
            ).decode("ascii")
            ice_servers.append({
                "urls": settings.CALL_TURN_URLS,
                "username": username,
                "credential": credential,
            })
        return Response({"enabled": enabled, "ice_servers": ice_servers})


class IncomingCallsView(APIView):
    permission_classes = (permissions.IsAuthenticated,)
    throttle_scope = "call_status"

    def get_throttles(self):
        return [ScopedRateThrottle()]

    def get(self, request):
        calls = list(
            CallSession.objects.filter(
                recipient=request.user,
                status=CallSession.Status.RINGING,
                conversation__status=Conversation.Status.ACTIVE,
            )
            .select_related("initiator", "conversation")
            .order_by("-created_at")[:10]
        )
        visible_calls = []
        for call in calls:
            _expire_unanswered_call(call)
            if call.status != CallSession.Status.RINGING:
                continue
            if _end_call_if_contact_access_unavailable(call):
                continue
            try:
                CallPermissionService.authorize_call_participant(call, request.user)
            except PermissionDenied:
                _finish_call(call, CallSession.Status.ENDED)
                continue
            visible_calls.append(call)
        return Response({
            "calls": IncomingCallSerializer(visible_calls, many=True).data,
        })


class ConversationCallView(APIView):
    permission_classes = (permissions.IsAuthenticated,)
    throttle_scope = "call_start"

    def get_throttles(self):
        if self.request.method == "POST":
            return [ScopedRateThrottle()]
        self.throttle_scope = "call_status"
        return [ScopedRateThrottle()]

    def get(self, request, conversation_id):
        conversation = _get_conversation(request, conversation_id)
        call = (
            CallSession.objects.filter(
                conversation=conversation,
                status__in=(CallSession.Status.RINGING, CallSession.Status.CONNECTED),
            )
            .order_by("-created_at")
            .first()
        )
        if call:
            call = _expire_unanswered_call(call)
            call = _expire_inactive_call(call)
            access_ended_call = _end_call_if_contact_access_unavailable(call)
            if (
                call.status not in (CallSession.Status.RINGING, CallSession.Status.CONNECTED)
                and not access_ended_call
            ):
                call = None
        contact_access = CallPermissionService.get_caller_contact_access(
            request.user, conversation.buyer, conversation.seller,
        )
        return Response({
            "call": _call_response(call, request) if call else None,
            "can_initiate": _can_initiate_call(conversation, request.user),
            "has_contact_access": contact_access["has_access"],
            "contact_access_expires_at": contact_access["expires_at"],
        })

    def post(self, request, conversation_id):
        _require_calling_enabled()
        conversation = _get_conversation(
            request, conversation_id, validate=False,
        )
        serializer = CallStartSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        permission_error = None
        try:
            with transaction.atomic():
                list(
                    User.objects.select_for_update()
                    .filter(pk__in=(conversation.buyer_id, conversation.seller_id))
                    .order_by("pk")
                    .values_list("pk", flat=True)
                )
                active = CallSession.objects.select_for_update().filter(
                    conversation=conversation,
                    status__in=(CallSession.Status.RINGING, CallSession.Status.CONNECTED),
                ).first()
                if active:
                    active = _expire_unanswered_call(active)
                    active = _expire_inactive_call(active)
                try:
                    recipient = CallPermissionService.authorize_start(
                        request.user,
                        conversation,
                        request=request,
                    )
                except APIException as exc:
                    permission_error = exc

                if permission_error is None:
                    call = CallSession.objects.create(
                        conversation=conversation,
                        initiator=request.user,
                        recipient=recipient,
                        mode=serializer.validated_data["mode"],
                        offer=serializer.validated_data["offer"],
                    )
                    mode_label = "video" if call.mode == CallSession.Mode.VIDEO else "voice"
                    Notification.objects.create(
                        recipient=recipient,
                        type=Notification.Type.INCOMING_CALL,
                        title=f"Incoming {mode_label} call",
                        message=f"You have an incoming {mode_label} call.",
                        reference_id=conversation.pk,
                    )
                    call_data = CallSessionSerializer(call).data
                    call_data.pop("offer", None)
                    call_data.pop("answer", None)
                    caller_data = {**call_data, "initiated_by_me": True}
                    recipient_data = {**call_data, "initiated_by_me": False}
                    transaction.on_commit(lambda: publish_call_event(
                        call.initiator_id,
                        "call:initiate",
                        {"call": caller_data},
                    ))
                    transaction.on_commit(lambda: publish_call_event(
                        call.initiator_id,
                        "call:ringing",
                        {"call": caller_data},
                    ))
                    transaction.on_commit(lambda: publish_call_event(
                        call.recipient_id,
                        "call:incoming",
                        {
                            "call": recipient_data,
                            "initiator_name": (
                                call.initiator.get_full_name() or call.initiator.email
                            ),
                        },
                    ))
                    transaction.on_commit(lambda: publish_call_event(
                        call.recipient_id,
                        "call:offer",
                        {"call_id": call.pk, "offer": call.offer},
                    ))
        except IntegrityError as exc:
            raise ValidationError({
                "detail": "There is already an active call in this conversation.",
            }) from exc
        if permission_error:
            raise permission_error
        return Response(_call_response(call, request), status=status.HTTP_201_CREATED)


def _get_call_for_participant(call_id, user):
    call = get_object_or_404(
        CallSession.objects.select_related("conversation", "initiator", "recipient"),
        pk=call_id,
    )
    if user.pk not in (call.initiator_id, call.recipient_id):
        raise PermissionDenied("You are not a participant in this call.")
    return call


class CallDetailView(APIView):
    permission_classes = (permissions.IsAuthenticated,)
    throttle_scope = "call_status"

    def get_throttles(self):
        return [ScopedRateThrottle()]

    def get(self, request, call_id):
        call = _expire_inactive_call(
            _expire_unanswered_call(_get_call_for_participant(call_id, request.user))
        )
        _end_call_if_contact_access_unavailable(call)
        raw_after_id = request.query_params.get("after_id", "0")
        try:
            after_id = int(raw_after_id)
        except (TypeError, ValueError) as exc:
            raise ValidationError({"after_id": "A valid signal id is required."}) from exc
        if after_id < 0:
            raise ValidationError({"after_id": "Signal id cannot be negative."})
        signals = (
            CallSignal.objects.filter(call=call, id__gt=after_id)
            .exclude(sender=request.user)
            .order_by("id")[:100]
        )
        call_data = _call_response(call, request)
        call_data.pop("offer", None)
        if request.query_params.get("include_answer") != "true":
            call_data.pop("answer", None)
        return Response({
            "call": call_data,
            "signals": CallSignalSerializer(signals, many=True).data,
        })


class CallHistoryView(ListAPIView):
    permission_classes = (permissions.IsAuthenticated,)
    serializer_class = CallHistorySerializer

    def get_queryset(self):
        queryset = (
            CallSession.objects.filter(
                Q(initiator=self.request.user) | Q(recipient=self.request.user)
            )
            .select_related(
                "initiator",
                "recipient",
                "conversation__buyer_request",
            )
            .order_by("-created_at", "-id")
        )
        conversation_id = self.request.query_params.get("conversation_id")
        if conversation_id is not None:
            try:
                conversation_id = int(conversation_id)
            except (TypeError, ValueError) as exc:
                raise ValidationError({
                    "conversation_id": "A valid conversation ID is required.",
                }) from exc
            if conversation_id < 1:
                raise ValidationError({
                    "conversation_id": "A valid conversation ID is required.",
                })
            queryset = queryset.filter(conversation_id=conversation_id)
        return queryset


class CallAnswerView(APIView):
    permission_classes = (permissions.IsAuthenticated,)
    throttle_scope = "call_start"

    def get_throttles(self):
        return [ScopedRateThrottle()]

    def post(self, request, call_id):
        _require_calling_enabled()
        serializer = CallAnswerSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        with transaction.atomic():
            call = _get_call_for_participant(call_id, request.user)
            call = CallSession.objects.select_for_update().get(pk=call.pk)
            if request.user.pk != call.recipient_id:
                raise PermissionDenied("Only the person receiving the call can answer it.")
            if call.status != CallSession.Status.RINGING:
                raise ValidationError({"detail": "This call is no longer waiting for an answer."})
            _expire_unanswered_call(call)
            if call.status != CallSession.Status.RINGING:
                return Response(
                    {"detail": "This call has expired."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            CallPermissionService.require_caller_contact_access(
                request.user,
                call.conversation.buyer,
                call.conversation.seller,
            )
            CallPermissionService.authorize_call_participant(call, request.user)
            call.answer = serializer.validated_data["answer"]
            call.offer = {}
            call.status = CallSession.Status.CONNECTED
            call.answered_at = timezone.now()
            call.last_activity_at = call.answered_at
            call.save(update_fields=(
                "offer", "answer", "status", "answered_at",
                "last_activity_at", "updated_at",
            ))
            payload = {
                "call_id": call.pk,
                "conversation_id": call.conversation_id,
                "status": call.status,
            }
            transaction.on_commit(lambda: publish_call_event(
                call.recipient_id, "call:accept", payload,
            ))
            transaction.on_commit(lambda: publish_call_event(
                call.initiator_id, "call:accept", payload,
            ))
            transaction.on_commit(lambda: publish_call_event(
                call.initiator_id,
                "call:answer",
                {"call_id": call.pk, "answer": call.answer},
            ))
            Notification.objects.filter(
                recipient=call.recipient,
                type=Notification.Type.INCOMING_CALL,
                reference_id=call.conversation_id,
                created_at__gte=call.created_at,
            ).update(is_read=True)
        return Response(_call_response(call, request))


class CallSignalView(APIView):
    permission_classes = (permissions.IsAuthenticated,)
    throttle_scope = "call_signal"

    def get_throttles(self):
        if self.request.method == "POST":
            return [ScopedRateThrottle()]
        return []

    def post(self, request, call_id):
        serializer = CallCandidateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        with transaction.atomic():
            call = _get_call_for_participant(call_id, request.user)
            call = CallSession.objects.select_for_update().get(pk=call.pk)
            if not (
                call.status == CallSession.Status.CONNECTED
                or (
                    call.status == CallSession.Status.RINGING
                    and request.user.pk == call.initiator_id
                )
            ):
                raise ValidationError({"detail": "ICE candidates are not accepted in this call state."})
            CallPermissionService.authorize_call_participant(call, request.user)
            signal = CallSignal.objects.create(
                call=call,
                sender=request.user,
                candidate=serializer.validated_data["candidate"],
            )
            call.last_activity_at = timezone.now()
            call.save(update_fields=("last_activity_at", "updated_at"))
            other_id = (
                call.recipient_id if request.user.pk == call.initiator_id
                else call.initiator_id
            )
            transaction.on_commit(lambda: publish_call_event(
                other_id,
                "call:ice_candidate",
                {
                    "call_id": call.pk,
                    "signal_id": signal.pk,
                    "candidate": signal.candidate,
                },
            ))
        return Response(CallSignalSerializer(signal).data, status=status.HTTP_201_CREATED)


class CallEndView(APIView):
    permission_classes = (permissions.IsAuthenticated,)
    throttle_scope = "call_end"

    def get_throttles(self):
        return [ScopedRateThrottle()]

    def post(self, request, call_id):
        serializer = CallEndSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        action = serializer.validated_data["action"]
        with transaction.atomic():
            call = _get_call_for_participant(call_id, request.user)
            call = CallSession.objects.select_for_update().get(pk=call.pk)
            CallPermissionService.authorize_call_participant(
                call,
                request.user,
                require_active_access=False,
            )
            _expire_unanswered_call(call)
            if call.status not in (CallSession.Status.RINGING, CallSession.Status.CONNECTED):
                return Response(_call_response(call, request))
            notification_title = None
            mark_notification_read = False
            if action == "cancel":
                if request.user.pk != call.initiator_id or call.status != CallSession.Status.RINGING:
                    raise ValidationError({"action": "Only the caller can cancel an unanswered call."})
                final_status = CallSession.Status.CANCELLED
                notification_title = "Cancelled incoming call"
                mark_notification_read = True
            elif action == "decline":
                if request.user.pk != call.recipient_id or call.status != CallSession.Status.RINGING:
                    raise ValidationError({"action": "Only the recipient can decline an unanswered call."})
                final_status = CallSession.Status.DECLINED
                notification_title = "Declined incoming call"
                mark_notification_read = True
            elif action == "busy":
                if request.user.pk != call.recipient_id or call.status != CallSession.Status.RINGING:
                    raise ValidationError({"action": "Only the recipient can mark an unanswered call busy."})
                final_status = CallSession.Status.BUSY
                notification_title = "Busy on another call"
                mark_notification_read = True
            elif action == "failed":
                if call.status not in (CallSession.Status.RINGING, CallSession.Status.CONNECTED):
                    raise ValidationError({"action": "Only an active call can be marked failed."})
                final_status = CallSession.Status.FAILED
                notification_title = "Call connection failed"
                mark_notification_read = True
            else:
                if call.status != CallSession.Status.CONNECTED:
                    raise ValidationError({"action": "Only a connected call can be ended."})
                final_status = CallSession.Status.ENDED
            _finish_call(
                call, final_status, notification_title,
                mark_notification_read=mark_notification_read,
                actor_id=request.user.pk,
            )
        return Response(_call_response(call, request))
