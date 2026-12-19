from datetime import timedelta

from django.contrib.auth import get_user_model
from django.db import transaction
from django.db.models import Avg, Count, Q
from django.db.models.functions import TruncDate
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import permissions, serializers, status
from rest_framework.exceptions import ValidationError
from rest_framework.pagination import PageNumberPagination
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.audit import log_audit
from accounts.models import AuditLog
from accounts.permissions import HasStaffPermission, has_staff_permission
from transactions.models import SellerContactAccess, Transaction

from .call_views import _finish_call
from .models import CallRestriction, CallSession

User = get_user_model()


class AdminCallsPagination(PageNumberPagination):
    page_size = 25
    page_size_query_param = "page_size"
    max_page_size = 100


def _call_participant(user):
    if user.is_buyer:
        role = "buyer"
    elif user.is_seller:
        role = "seller"
    else:
        role = "staff"
    return {
        "id": user.pk,
        "name": user.get_full_name() or user.email,
        "email": user.email,
        "role": role,
        "account_status": user.account_status,
    }


class AdminCallListSerializer(serializers.ModelSerializer):
    buyer = serializers.SerializerMethodField()
    seller = serializers.SerializerMethodField()
    initiator = serializers.SerializerMethodField()
    recipient = serializers.SerializerMethodField()
    demand = serializers.SerializerMethodField()

    class Meta:
        model = CallSession
        fields = (
            "id", "conversation_id", "buyer", "seller", "demand",
            "initiator", "recipient", "mode", "status", "created_at",
            "answered_at", "ended_at", "duration_seconds", "end_reason",
        )

    def get_buyer(self, obj):
        return _call_participant(obj.conversation.buyer)

    def get_seller(self, obj):
        return _call_participant(obj.conversation.seller)

    def get_initiator(self, obj):
        return _call_participant(obj.initiator)

    def get_recipient(self, obj):
        return _call_participant(obj.recipient)

    def get_demand(self, obj):
        request = obj.conversation.buyer_request
        if request is None:
            return None
        return {"id": request.pk, "title": request.title}


class AdminCallDetailSerializer(AdminCallListSerializer):
    def get_contact_payment_references(self, call):
        at_time = call.created_at
        references = []

        seller_accesses = SellerContactAccess.objects.filter(
            seller_id=call.conversation.seller_id,
            paid_at__lte=at_time,
            expires_at__gt=at_time,
        ).select_related("payment_transaction").order_by("-paid_at")[:5]
        for access in seller_accesses:
            payment = access.payment_transaction
            if payment is None:
                continue
            verified = bool(
                payment.type == Transaction.Type.CONTACT_FEE_DEBIT
                and payment.status == Transaction.Status.COMPLETED
                and payment.wallet.user_id == call.conversation.seller_id
                and payment.reference.startswith(
                    f"CONTACT_FEE_{call.conversation.seller_id}_"
                )
                and payment.amount == access.amount_paid
                and payment.created_at <= access.paid_at
            )
            references.append({
                "payer": _call_participant(call.conversation.seller),
                "reference": payment.reference,
                "payment_status": payment.status,
                "amount": str(payment.amount),
                "activated_at": access.paid_at,
                "expires_at": access.expires_at,
                "invalidated_at": payment.contact_access_invalidated_at,
                "verified": verified,
                "valid_at_call": bool(
                    verified
                    and (
                        payment.contact_access_invalidated_at is None
                        or payment.contact_access_invalidated_at > at_time
                    )
                ),
            })

        buyer_payments = Transaction.objects.filter(
            wallet__user_id=call.conversation.buyer_id,
            type=Transaction.Type.CONTACT_FEE_DEBIT,
            status=Transaction.Status.COMPLETED,
            reference__startswith=(
                f"BUYER_CONTACT_FEE_{call.conversation.buyer_id}_"
            ),
            created_at__lte=at_time,
            buyer_contact_access_expires_at__gt=at_time,
        ).select_related("wallet").order_by("-created_at")[:5]
        for payment in buyer_payments:
            verified = bool(
                payment.wallet.user_id == call.conversation.buyer_id
                and payment.created_at <= at_time
                and payment.buyer_contact_access_expires_at > payment.created_at
            )
            references.append({
                "payer": _call_participant(call.conversation.buyer),
                "reference": payment.reference,
                "payment_status": payment.status,
                "amount": str(payment.amount),
                "activated_at": payment.created_at,
                "expires_at": payment.buyer_contact_access_expires_at,
                "invalidated_at": payment.contact_access_invalidated_at,
                "verified": verified,
                "valid_at_call": bool(
                    verified
                    and (
                        payment.contact_access_invalidated_at is None
                        or payment.contact_access_invalidated_at > at_time
                    )
                ),
            })
        return references

    def get_permission_events(self, call):
        events = AuditLog.objects.filter(
            action="call_permission",
            resource_type="call_permission",
            resource_id=call.conversation_id,
        ).order_by("-created_at")[:50]
        return [
            {
                "id": event.pk,
                "actor": event.actor_email,
                "status": event.status,
                "action": event.details.get("action", ""),
                "code": event.details.get("code", ""),
                "reason": event.details.get("reason", ""),
                "created_at": event.created_at,
            }
            for event in events
        ]


class AdminCallDetailView(APIView):
    permission_classes = (permissions.IsAuthenticated, HasStaffPermission)
    required_staff_permission = "view_calls"

    def get(self, request, pk):
        call = get_object_or_404(
            CallSession.objects.select_related(
                "conversation__buyer",
                "conversation__seller",
                "conversation__buyer_request",
                "initiator",
                "recipient",
            ),
            pk=pk,
        )
        serializer = AdminCallListSerializer(call)
        details = dict(serializer.data)
        details["contact_payment_references"] = (
            AdminCallDetailSerializer().get_contact_payment_references(call)
        )
        details["permission_events"] = (
            AdminCallDetailSerializer().get_permission_events(call)
        )
        return Response(details)


class AdminCallListView(APIView):
    permission_classes = (permissions.IsAuthenticated, HasStaffPermission)
    required_staff_permission = "view_calls"
    pagination_class = AdminCallsPagination

    def get(self, request):
        queryset = CallSession.objects.select_related(
            "conversation__buyer",
            "conversation__seller",
            "conversation__buyer_request",
            "initiator",
            "recipient",
        ).all()

        mode = request.query_params.get("mode")
        if mode:
            if mode not in CallSession.Mode.values:
                raise ValidationError({"mode": "Select audio or video."})
            queryset = queryset.filter(mode=mode)

        call_status = request.query_params.get("status")
        if call_status:
            if call_status not in CallSession.Status.values:
                raise ValidationError({"status": "Select a valid call status."})
            queryset = queryset.filter(status=call_status)

        conversation_id = request.query_params.get("conversation_id")
        if conversation_id:
            if not conversation_id.isdecimal() or int(conversation_id) < 1:
                raise ValidationError({"conversation_id": "Enter a valid conversation id."})
            queryset = queryset.filter(conversation_id=int(conversation_id))

        search = request.query_params.get("search", "").strip()
        if len(search) > 100:
            raise ValidationError({"search": "Search must be 100 characters or fewer."})
        if search:
            query = (
                Q(initiator__email__icontains=search)
                | Q(recipient__email__icontains=search)
                | Q(conversation__buyer__email__icontains=search)
                | Q(conversation__seller__email__icontains=search)
                | Q(conversation__buyer__first_name__icontains=search)
                | Q(conversation__buyer__last_name__icontains=search)
                | Q(conversation__seller__first_name__icontains=search)
                | Q(conversation__seller__last_name__icontains=search)
            )
            if search.isdecimal():
                query |= Q(pk=int(search)) | Q(conversation_id=int(search))
            queryset = queryset.filter(query)

        paginator = self.pagination_class()
        page = paginator.paginate_queryset(queryset.order_by("-created_at"), request)
        serializer = AdminCallListSerializer(page, many=True)
        return paginator.get_paginated_response(serializer.data)


def _period_start(request):
    period = request.query_params.get("days", "30")
    if period not in ("7", "30", "90", "all"):
        raise ValidationError({"days": "Use 7, 30, 90, or all."})
    return None if period == "all" else timezone.now() - timedelta(days=int(period))


class AdminCallOverviewView(APIView):
    permission_classes = (permissions.IsAuthenticated, HasStaffPermission)
    required_staff_permission = "view_calls"

    def get(self, request):
        start = _period_start(request)
        calls = CallSession.objects.all()
        permission_events = AuditLog.objects.filter(
            action="call_permission",
            resource_type="call_permission",
            status="denied",
            details__code="contact_access_expired",
        )
        if start is not None:
            calls = calls.filter(created_at__gte=start)
            permission_events = permission_events.filter(created_at__gte=start)

        completed = Q(status=CallSession.Status.ENDED, answered_at__isnull=False)
        active = CallSession.objects.filter(
            status__in=(CallSession.Status.RINGING, CallSession.Status.CONNECTED),
        ).count()
        active_restrictions = CallRestriction.objects.filter(
            is_active=True,
        ).filter(
            Q(expires_at__isnull=True) | Q(expires_at__gt=timezone.now()),
        ).values("user_id").distinct().count()
        summary = calls.aggregate(
            total_calls=Count("id"),
            voice_calls=Count("id", filter=Q(mode=CallSession.Mode.AUDIO)),
            video_calls=Count("id", filter=Q(mode=CallSession.Mode.VIDEO)),
            completed_calls=Count("id", filter=completed),
            missed_calls=Count("id", filter=Q(status=CallSession.Status.MISSED)),
            failed_calls=Count("id", filter=Q(status=CallSession.Status.FAILED)),
            average_duration_seconds=Avg(
                "duration_seconds",
                filter=completed,
            ),
        )
        summary["active_calls"] = active
        summary["contact_access_rejections"] = permission_events.count()
        summary["users_with_call_restrictions"] = active_restrictions
        summary["average_duration_seconds"] = (
            float(summary["average_duration_seconds"] or 0)
        )

        by_date = {}
        call_days = calls.annotate(activity_date=TruncDate("created_at")).values(
            "activity_date",
        ).annotate(
            calls=Count("id"),
            voice_calls=Count("id", filter=Q(mode=CallSession.Mode.AUDIO)),
            video_calls=Count("id", filter=Q(mode=CallSession.Mode.VIDEO)),
            completed_calls=Count("id", filter=completed),
            missed_calls=Count("id", filter=Q(status=CallSession.Status.MISSED)),
            failed_calls=Count("id", filter=Q(status=CallSession.Status.FAILED)),
        )
        for row in call_days:
            by_date[row["activity_date"].isoformat()] = {
                "date": row["activity_date"].isoformat(),
                "calls": row["calls"],
                "voice_calls": row["voice_calls"],
                "video_calls": row["video_calls"],
                "completed_calls": row["completed_calls"],
                "missed_calls": row["missed_calls"],
                "failed_calls": row["failed_calls"],
                "contact_access_rejections": 0,
            }

        rejection_days = permission_events.annotate(
            activity_date=TruncDate("created_at"),
        ).values("activity_date").annotate(rejections=Count("id"))
        for row in rejection_days:
            date_key = row["activity_date"].isoformat()
            by_date.setdefault(date_key, {
                "date": date_key,
                "calls": 0,
                "voice_calls": 0,
                "video_calls": 0,
                "completed_calls": 0,
                "missed_calls": 0,
                "failed_calls": 0,
                "contact_access_rejections": 0,
            })["contact_access_rejections"] = row["rejections"]

        return Response({
            "days": request.query_params.get("days", "30"),
            "can_manage_restrictions": has_staff_permission(
                request.user,
                "manage_call_restrictions",
            ),
            "summary": summary,
            "activity_by_date": [
                by_date[key] for key in sorted(by_date, reverse=True)
            ],
        })


class CallRestrictionSerializer(serializers.ModelSerializer):
    user_name = serializers.SerializerMethodField()
    user_email = serializers.EmailField(source="user.email", read_only=True)
    imposed_by_email = serializers.EmailField(
        source="imposed_by.email", read_only=True,
    )
    lifted_by_email = serializers.EmailField(
        source="lifted_by.email", read_only=True,
    )
    is_current = serializers.SerializerMethodField()

    class Meta:
        model = CallRestriction
        fields = (
            "id", "user_id", "user_name", "user_email", "reason",
            "imposed_by_email", "created_at", "expires_at", "is_active",
            "is_current", "lifted_at", "lifted_by_email",
        )

    def get_user_name(self, obj):
        return obj.user.get_full_name() or obj.user.email

    def get_is_current(self, obj):
        return bool(
            obj.is_active
            and (obj.expires_at is None or obj.expires_at > timezone.now())
        )


class CallRestrictionCreateSerializer(serializers.Serializer):
    user_id = serializers.IntegerField(min_value=1)
    reason = serializers.CharField(min_length=4, max_length=2000)
    expires_at = serializers.DateTimeField(required=False, allow_null=True)

    def validate_user_id(self, value):
        user = User.objects.filter(pk=value).first()
        if user is None:
            raise serializers.ValidationError("The user does not exist.")
        if user.is_staff or not (user.is_buyer or user.is_seller):
            raise serializers.ValidationError(
                "Only buyer or seller accounts can be restricted from calling."
            )
        if user.pk == self.context["request"].user.pk:
            raise serializers.ValidationError(
                "You cannot restrict your own account."
            )
        return user

    def validate(self, attrs):
        expires_at = attrs.get("expires_at")
        if expires_at is not None and expires_at <= timezone.now():
            raise serializers.ValidationError({
                "expires_at": "The restriction expiry must be in the future.",
            })
        attrs["reason"] = attrs["reason"].strip()
        if len(attrs["reason"]) < 4:
            raise serializers.ValidationError({
                "reason": "Enter at least 4 non-whitespace characters.",
            })
        return attrs


class AdminCallRestrictionsView(APIView):
    permission_classes = (permissions.IsAuthenticated, HasStaffPermission)

    def get_permissions(self):
        self.required_staff_permission = (
            "manage_call_restrictions"
            if self.request.method == "POST"
            else "view_calls"
        )
        return super().get_permissions()

    def get(self, request):
        queryset = CallRestriction.objects.select_related(
            "user", "imposed_by", "lifted_by",
        ).filter(is_active=True).filter(
            Q(expires_at__isnull=True) | Q(expires_at__gt=timezone.now()),
        )
        search = request.query_params.get("search", "").strip()
        if search:
            queryset = queryset.filter(
                Q(user__email__icontains=search)
                | Q(user__first_name__icontains=search)
                | Q(user__last_name__icontains=search)
            )
        paginator = AdminCallsPagination()
        page = paginator.paginate_queryset(queryset, request)
        return paginator.get_paginated_response(
            CallRestrictionSerializer(page, many=True).data,
        )

    def post(self, request):
        serializer = CallRestrictionCreateSerializer(
            data=request.data,
            context={"request": request},
        )
        serializer.is_valid(raise_exception=True)
        user = serializer.validated_data["user_id"]
        now = timezone.now()

        with transaction.atomic():
            User.objects.select_for_update().get(pk=user.pk)
            if CallRestriction.objects.filter(
                user=user,
                is_active=True,
            ).filter(
                Q(expires_at__isnull=True) | Q(expires_at__gt=now),
            ).exists():
                raise ValidationError({
                    "detail": "This user already has an active call restriction.",
                })
            restriction = CallRestriction.objects.create(
                user=user,
                imposed_by=request.user,
                reason=serializer.validated_data["reason"],
                expires_at=serializer.validated_data.get("expires_at"),
            )
            active_calls = list(CallSession.objects.select_for_update().filter(
                Q(initiator_id=user.pk) | Q(recipient_id=user.pk),
                status__in=(CallSession.Status.RINGING, CallSession.Status.CONNECTED),
            ).select_related("initiator", "recipient"))
            for call in active_calls:
                _finish_call(
                    call,
                    CallSession.Status.ENDED,
                    notification_title="Call ended",
                    mark_notification_read=True,
                    end_reason="admin_restriction",
                )
            log_audit(
                actor=request.user,
                target_user=user,
                action="call_restriction_create",
                action_group="user",
                resource_type="call_restriction",
                resource_id=restriction.pk,
                resource_ref=str(restriction.pk),
                description="Calling restricted for user.",
                details={
                    "reason": restriction.reason,
                    "expires_at": (
                        restriction.expires_at.isoformat()
                        if restriction.expires_at else None
                    ),
                    "ended_active_calls": len(active_calls),
                },
                request=request,
            )

        return Response(
            CallRestrictionSerializer(restriction).data,
            status=status.HTTP_201_CREATED,
        )


class AdminCallRestrictionLiftView(APIView):
    permission_classes = (permissions.IsAuthenticated, HasStaffPermission)
    required_staff_permission = "manage_call_restrictions"

    def post(self, request, pk):
        with transaction.atomic():
            restriction = get_object_or_404(
                CallRestriction.objects.select_for_update().select_related(
                    "user", "imposed_by", "lifted_by",
                ),
                pk=pk,
            )
            if restriction.is_active:
                restriction.is_active = False
                restriction.lifted_at = timezone.now()
                restriction.lifted_by = request.user
                restriction.save(update_fields=(
                    "is_active", "lifted_at", "lifted_by", "updated_at",
                ))
                log_audit(
                    actor=request.user,
                    target_user=restriction.user,
                    action="call_restriction_lift",
                    action_group="user",
                    resource_type="call_restriction",
                    resource_id=restriction.pk,
                    resource_ref=str(restriction.pk),
                    description="Calling restriction lifted for user.",
                    details={"reason": restriction.reason},
                    request=request,
                )
        return Response(CallRestrictionSerializer(restriction).data)
