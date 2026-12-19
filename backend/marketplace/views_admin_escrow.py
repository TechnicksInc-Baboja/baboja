from django.db import transaction
from django.db.models import Count, Q, Sum
from django.db.models.functions import TruncMonth
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import generics, permissions, status, views
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response

from common.export_mixin import AdminExportMixin

from accounts.audit import log_audit

from .escrow import (
    create_audit_log,
    notify,
    refund_to_buyer,
    release_to_seller,
)
from .models import (
    Escrow,
    EscrowStatus,
    Notification,
    Order,
    OrderStatus,
    OrderTimelineEvent,
)
from accounts.permissions import HasStaffPermission, IsSuperuser
from .serializers import AdminEscrowActionSerializer, AdminEscrowDetailSerializer, AdminEscrowListSerializer


class AdminEscrowListView(generics.ListAPIView):
    serializer_class = AdminEscrowListSerializer
    permission_classes = (HasStaffPermission,)
    required_staff_permission = "view_escrows"

    def get_queryset(self):
        qs = Escrow.objects.select_related(
            "order__buyer", "order__seller"
        ).all().order_by("-created_at")

        search = self.request.query_params.get("search", "").strip()
        if search:
            qs = qs.filter(
                Q(order__order_number__icontains=search) |
                Q(order__buyer__email__icontains=search) |
                Q(order__seller__email__icontains=search) |
                Q(order__buyer__first_name__icontains=search) |
                Q(order__buyer__last_name__icontains=search) |
                Q(order__seller__first_name__icontains=search) |
                Q(order__seller__last_name__icontains=search)
            )

        status_filter = self.request.query_params.get("status", "").strip()
        if status_filter:
            qs = qs.filter(status=status_filter)

        date_from = self.request.query_params.get("date_from", "").strip()
        if date_from:
            qs = qs.filter(created_at__gte=date_from)

        date_to = self.request.query_params.get("date_to", "").strip()
        if date_to:
            qs = qs.filter(created_at__lte=date_to)

        return qs


class AdminEscrowDetailView(generics.RetrieveAPIView):
    queryset = Escrow.objects.select_related(
        "order__buyer", "order__seller", "order__offer", "order__buyer_request"
    ).prefetch_related("audit_logs", "ledger")
    serializer_class = AdminEscrowDetailSerializer
    permission_classes = (HasStaffPermission,)
    required_staff_permission = "view_escrows"


class AdminEscrowAnalyticsView(generics.GenericAPIView):
    permission_classes = (HasStaffPermission,)
    required_staff_permission = "view_escrows"

    def get(self, request, *args, **kwargs):
        total_escrows = Escrow.objects.count()
        total_volume = Escrow.objects.aggregate(s=Sum("amount"))["s"] or 0
        avg_amount = (total_volume / total_escrows) if total_escrows > 0 else 0

        status_counts = (
            Escrow.objects.values("status")
            .annotate(count=Count("id"))
            .order_by("status")
        )

        monthly = (
            Escrow.objects
            .annotate(month=TruncMonth("created_at"))
            .values("month")
            .annotate(count=Count("id"), volume=Sum("amount"))
            .order_by("month")
        )

        return Response({
            "total_escrows": total_escrows,
            "total_volume": str(total_volume),
            "average_amount": str(avg_amount),
            "status_distribution": {s["status"]: s["count"] for s in status_counts},
            "monthly_trend": [
                {"month": m["month"].strftime("%Y-%m") if m["month"] else None, "count": m["count"], "volume": str(m["volume"])}
                for m in monthly
            ],
        })


class _BaseAdminEscrowActionView(generics.GenericAPIView):
    permission_classes = (IsSuperuser,)
    serializer_class = AdminEscrowActionSerializer
    allowed_statuses = []
    # Financial actions must not credit a wallet for money the buyer never
    # deposited (e.g. VERIFIED -> freeze -> release).
    requires_funded = False
    # Cancelling is only safe before funding: a funded escrow must be refunded
    # so the buyer's money is returned instead of vanishing into platform float.
    requires_unfunded = False

    def get_escrow(self):
        # Row lock + status re-check inside the transaction makes every admin
        # escrow action race-safe (no double payouts from double clicks or
        # concurrent admin/client actions).
        return get_object_or_404(
            Escrow.objects.select_for_update(of=("self",)).select_related(
                "order", "order__buyer", "order__seller"
            ),
            pk=self.kwargs["pk"],
        )

    def validate_status(self, escrow):
        if escrow.status not in self.allowed_statuses:
            raise ValidationError({
                "detail": f"Escrow status '{escrow.status}' does not allow this action. Allowed: {', '.join(self.allowed_statuses)}"
            })
        if self.requires_funded and not escrow.funded_at:
            raise ValidationError({
                "detail": "Escrow was never funded; there are no funds to move."
            })
        if self.requires_unfunded and escrow.funded_at:
            raise ValidationError({
                "detail": "Escrow was already funded; refund it instead of cancelling."
            })

    def post(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        escrow_ref = get_object_or_404(
            Escrow.objects.only("order_id"),
            pk=self.kwargs["pk"],
        )
        with transaction.atomic():
            Order.objects.select_for_update().get(pk=escrow_ref.order_id)
            escrow = self.get_escrow()
            self.validate_status(escrow)
            result = self.perform_action(escrow, request, serializer.validated_data)
        return Response(
            AdminEscrowDetailSerializer(escrow, context={"request": request}).data,
            status=status.HTTP_200_OK,
        )

    def perform_action(self, escrow, request, data):
        raise NotImplementedError


class AdminEscrowReleaseView(_BaseAdminEscrowActionView):
    allowed_statuses = [EscrowStatus.LOCKED, EscrowStatus.UNDER_REVIEW]
    requires_funded = True

    def perform_action(self, escrow, request, data):
        from_status = escrow.status
        order = Order.objects.select_for_update().get(pk=escrow.order_id)

        from disputes.services import lock_open_disputes_for_escrow

        lock_open_disputes_for_escrow(escrow)
        net, fee = release_to_seller(escrow, description=f"Admin release for Order #{order.id}")

        # Order goes to RELEASED (not COMPLETED) so the seller can still run
        # seller-confirm-release and the escrow reaches SETTLED normally.
        order.status = OrderStatus.RELEASED
        order.platform_commission = fee
        order.seller_payout = net
        order.save(update_fields=("status", "platform_commission", "seller_payout", "updated_at"))

        # A dispute may still be open on this order. The dispute action
        # endpoints only accept disputed/under_review escrows, so leaving it
        # open would strand the case with no resolvable action.
        from disputes.models import Dispute
        from disputes.services import resolve_open_disputes_for_escrow
        resolve_open_disputes_for_escrow(
            escrow,
            resolution_type=Dispute.ResolutionType.FULL_RELEASE,
            performed_by=request.user,
            note=f"Escrow released by an admin for Order #{order.id}.",
            action="release",
        )

        create_audit_log(
            escrow, "Admin released escrow to seller",
            from_status, escrow.status, request.user,
            {"reason": data.get("reason"), "admin_action": True},
        )
        log_audit(request.user, "released", "escrow", target_user=escrow.order.seller,
                   resource_type="escrow", resource_id=escrow.pk,
                   resource_ref=escrow.order.order_number,
                   description=f"Escrow released to seller for Order #{escrow.order.id}",
                   details={"amount": str(net), "fee": str(fee)}, request=request)

        notify(
            escrow.order.seller, Notification.Type.ESCROW_RELEASED,
            title="Payment Received",
            message=f"An admin released ₦{net:,.2f} from escrow for '{escrow.order.buyer_request.title}'. Please confirm receipt to complete the order.",
            reference_id=escrow.order.id,
        )
        notify(
            escrow.order.buyer, Notification.Type.ESCROW_RELEASED,
            title="Payment Released",
            message=f"An admin released ₦{net:,.2f} to the seller for '{escrow.order.buyer_request.title}'.",
            reference_id=escrow.order.id,
        )


class AdminEscrowRefundView(_BaseAdminEscrowActionView):
    allowed_statuses = [EscrowStatus.FUNDED, EscrowStatus.LOCKED, EscrowStatus.DISPUTED, EscrowStatus.UNDER_REVIEW]
    requires_funded = True

    def perform_action(self, escrow, request, data):
        from_status = escrow.status
        order = Order.objects.select_for_update().get(pk=escrow.order_id)

        from disputes.services import lock_open_disputes_for_escrow

        lock_open_disputes_for_escrow(escrow)
        refunded = refund_to_buyer(escrow, description=f"Admin refund for Order #{order.id}")
        order.status = OrderStatus.CANCELLED
        order.refund_amount = refunded
        order.save(update_fields=("status", "refund_amount", "updated_at"))

        # Resolve any open dispute now that the escrow is refunded; otherwise
        # it stays open with no action that can succeed.
        from disputes.models import Dispute
        from disputes.services import resolve_open_disputes_for_escrow
        resolve_open_disputes_for_escrow(
            escrow,
            resolution_type=Dispute.ResolutionType.FULL_REFUND,
            performed_by=request.user,
            note=f"Escrow refunded by an admin for Order #{order.id}.",
            action="refund",
        )

        create_audit_log(
            escrow, "Admin refunded escrow to buyer",
            from_status, escrow.status, request.user,
            {"reason": data.get("reason"), "admin_action": True},
        )
        log_audit(request.user, "refunded", "escrow", target_user=escrow.order.buyer,
                   resource_type="escrow", resource_id=escrow.pk,
                   resource_ref=escrow.order.order_number,
                   description=f"Escrow refunded to buyer for Order #{escrow.order.id}",
                   details={"amount": str(refunded)}, request=request)

        notify(
            escrow.order.buyer, Notification.Type.ESCROW_REFUNDED,
            title="Escrow Refunded",
            message=f"Your escrow for '{escrow.order.buyer_request.title}' has been refunded. ₦{refunded:,.2f} has been credited to your wallet.",
            reference_id=escrow.order.id,
        )
        notify(
            escrow.order.seller, Notification.Type.ESCROW_REFUNDED,
            title="Escrow Refunded",
            message=f"Escrow for '{escrow.order.buyer_request.title}' has been refunded to the buyer by an admin.",
            reference_id=escrow.order.id,
        )


class AdminEscrowFreezeView(_BaseAdminEscrowActionView):
    # UNDER_REVIEW is excluded: freezing an already-frozen escrow is a no-op
    # that only pollutes the audit trail. VERIFIED is excluded too: an unfunded
    # escrow has no money to hold, and freezing it used to strand it with no
    # action able to move it again (release/refund require funding, cancel did
    # not accept UNDER_REVIEW).
    allowed_statuses = [EscrowStatus.FUNDED, EscrowStatus.LOCKED, EscrowStatus.DISPUTED]

    def perform_action(self, escrow, request, data):
        from_status = escrow.status
        escrow.status = EscrowStatus.UNDER_REVIEW
        escrow.under_review_at = timezone.now()
        escrow.save(update_fields=("status", "under_review_at", "updated_at"))
        order = Order.objects.select_for_update().get(pk=escrow.order_id)
        if order.status in (
            OrderStatus.RELEASED,
            OrderStatus.COMPLETED,
            OrderStatus.CANCELLED,
            OrderStatus.REFUNDED,
        ):
            raise ValidationError({"detail": "Cannot freeze escrow for a closed order."})

        from disputes.models import Dispute
        has_open_dispute = Dispute.objects.filter(
            order_id=order.pk,
            status__in=(Dispute.Status.OPEN, Dispute.Status.REVIEWING),
        ).exists()
        target_order_status = (
            OrderStatus.DISPUTED
            if from_status == EscrowStatus.DISPUTED or has_open_dispute
            else OrderStatus.FROZEN
        )
        order_update_fields = ["status", "updated_at"]
        order.status = target_order_status
        if target_order_status == OrderStatus.DISPUTED:
            if order.disputed_at is None:
                order.disputed_at = timezone.now()
                order_update_fields.append("disputed_at")
        else:
            order.frozen_at = timezone.now()
            order_update_fields.append("frozen_at")
        order.save(update_fields=order_update_fields)
        escrow.order = order
        OrderTimelineEvent.objects.create(
            order=order,
            event_type=OrderTimelineEvent.EventType.ADMIN_FROZEN,
            description=data.get("reason", "Admin froze escrow"),
            triggered_by=request.user,
        )
        create_audit_log(
            escrow, "Admin froze escrow (under review)",
            from_status, EscrowStatus.UNDER_REVIEW, request.user,
            {"reason": data.get("reason"), "admin_frozen": True},
        )
        log_audit(request.user, "frozen", "escrow",
                   resource_type="escrow", resource_id=escrow.pk,
                   resource_ref=escrow.order.order_number,
                   description=f"Escrow frozen for Order #{escrow.order.id}",
                   details={"reason": data.get("reason")}, request=request)
        notify(
            escrow.order.buyer, Notification.Type.ESCROW_UNDER_REVIEW,
            title="Escrow Under Review",
            message=f"Escrow for '{escrow.order.buyer_request.title}' has been placed under review by an admin.",
            reference_id=escrow.order.id,
        )
        notify(
            escrow.order.seller, Notification.Type.ESCROW_UNDER_REVIEW,
            title="Escrow Under Review",
            message=f"Escrow for '{escrow.order.buyer_request.title}' has been placed under review by an admin.",
            reference_id=escrow.order.id,
        )


class AdminEscrowCancelView(_BaseAdminEscrowActionView):
    # UNDER_REVIEW is accepted so an escrow frozen before this rule existed can
    # still be cancelled. requires_unfunded keeps funded money out of reach.
    allowed_statuses = [
        EscrowStatus.PENDING,
        EscrowStatus.VERIFICATION_PENDING,
        EscrowStatus.VERIFIED,
        EscrowStatus.UNDER_REVIEW,
    ]
    requires_unfunded = True

    def perform_action(self, escrow, request, data):
        from_status = escrow.status
        escrow.status = EscrowStatus.CANCELLED
        escrow.cancelled_at = timezone.now()
        escrow.save(update_fields=("status", "cancelled_at", "updated_at"))
        escrow.order.status = OrderStatus.CANCELLED
        escrow.order.save(update_fields=("status", "updated_at"))
        create_audit_log(
            escrow, "Admin cancelled escrow",
            from_status, EscrowStatus.CANCELLED, request.user,
            {"reason": data.get("reason"), "admin_action": True},
        )
        log_audit(request.user, "cancelled", "escrow",
                   resource_type="escrow", resource_id=escrow.pk,
                   resource_ref=escrow.order.order_number,
                   description=f"Escrow cancelled for Order #{escrow.order.id}",
                   details={"reason": data.get("reason")}, request=request)
        notify(
            escrow.order.seller, Notification.Type.ESCROW_CANCELLED,
            title="Transaction Cancelled by Admin",
            message=f"Escrow for '{escrow.order.buyer_request.title}' has been cancelled by an admin.",
            reference_id=escrow.order.id,
        )
        notify(
            escrow.order.buyer, Notification.Type.ESCROW_CANCELLED,
            title="Transaction Cancelled by Admin",
            message=f"Escrow for '{escrow.order.buyer_request.title}' has been cancelled by an admin.",
            reference_id=escrow.order.id,
        )


class AdminEscrowEscalateView(_BaseAdminEscrowActionView):
    allowed_statuses = [EscrowStatus.DISPUTED]

    def perform_action(self, escrow, request, data):
        from_status = escrow.status
        escrow.status = EscrowStatus.UNDER_REVIEW
        escrow.under_review_at = timezone.now()
        escrow.save(update_fields=("status", "under_review_at", "updated_at"))
        create_audit_log(
            escrow, "Admin escalated dispute to review",
            from_status, EscrowStatus.UNDER_REVIEW, request.user,
            {"reason": data.get("reason"), "admin_escalated": True},
        )
        log_audit(request.user, "escalated", "escrow",
                   resource_type="escrow", resource_id=escrow.pk,
                   resource_ref=escrow.order.order_number,
                   description=f"Escrow escalated for Order #{escrow.order.id}",
                   details={"reason": data.get("reason")}, request=request)
        notify(
            escrow.order.buyer, Notification.Type.ESCROW_UNDER_REVIEW,
            title="Dispute Escalated",
            message=f"The dispute for '{escrow.order.buyer_request.title}' has been escalated for admin review.",
            reference_id=escrow.order.id,
        )
        notify(
            escrow.order.seller, Notification.Type.ESCROW_UNDER_REVIEW,
            title="Dispute Escalated",
            message=f"The dispute for '{escrow.order.buyer_request.title}' has been escalated for admin review.",
            reference_id=escrow.order.id,
        )


class AdminEscrowExportView(AdminExportMixin, views.APIView):
    permission_classes = (HasStaffPermission,)
    required_staff_permission = "view_escrows"
    export_model = Escrow
    export_fields = ["id", "order__order_number", "amount", "status", "order__buyer__email", "order__seller__email", "created_at", "updated_at"]
    export_headers = ["ID", "Order Number", "Amount", "Status", "Buyer Email", "Seller Email", "Created", "Updated"]
    export_filename = "escrows"

    def filter_export_queryset(self, qs, request):
        search = request.query_params.get("search", "").strip()
        if search:
            qs = qs.filter(
                Q(order__order_number__icontains=search) |
                Q(order__buyer__email__icontains=search) |
                Q(order__seller__email__icontains=search)
            )
        status_filter = request.query_params.get("status", "").strip()
        if status_filter:
            qs = qs.filter(status=status_filter)
        return qs.order_by("-created_at")
