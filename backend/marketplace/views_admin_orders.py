from datetime import timedelta
from decimal import Decimal

from django.db import transaction
from django.db.models import Count, Q, Sum
from django.utils import timezone
from rest_framework import generics, permissions, serializers, status, views
from rest_framework.response import Response

from accounts.audit import log_audit
from accounts.permissions import HasStaffPermission, IsSuperuser
from common.export_mixin import AdminExportMixin
from disputes.models import Dispute
from transactions.models import Transaction

from .escrow import create_audit_log, notify, refund_to_buyer
from .models import (
    Escrow,
    EscrowStatus,
    Notification,
    Offer,
    Order,
    OrderStatus,
    OrderTimelineEvent,
)
from .serializers import (
    AdminOrderActionSerializer,
    AdminOrderDetailSerializer,
    AdminOrderListSerializer,
    OrderTimelineEventSerializer,
)


class AdminOrderListView(generics.ListAPIView):
    """List and search orders. Staff only."""
    queryset = Order.objects.select_related(
        "buyer", "seller", "offer", "buyer_request", "escrow"
    ).all()
    serializer_class = AdminOrderListSerializer
    permission_classes = (permissions.IsAuthenticated, HasStaffPermission)
    required_staff_permission = "view_demands"

    def get_queryset(self):
        qs = super().get_queryset()
        search = self.request.query_params.get("search", "").strip()
        status_filter = self.request.query_params.get("status", "").strip()
        date_from = self.request.query_params.get("from", "").strip()
        date_to = self.request.query_params.get("to", "").strip()

        if search:
            qs = qs.filter(
                Q(order_number__icontains=search)
                | Q(buyer__email__icontains=search)
                | Q(seller__email__icontains=search)
                | Q(buyer_request__title__icontains=search)
            )
        if status_filter:
            qs = qs.filter(status=status_filter)
        if date_from:
            qs = qs.filter(created_at__gte=date_from)
        if date_to:
            qs = qs.filter(created_at__lte=date_to)

        return qs


class AdminOrderDetailView(generics.RetrieveAPIView):
    """Full order detail. Staff only."""
    queryset = Order.objects.select_related(
        "buyer", "seller", "offer", "buyer_request", "escrow"
    ).prefetch_related("timeline_events").all()
    serializer_class = AdminOrderDetailSerializer
    permission_classes = (permissions.IsAuthenticated, HasStaffPermission)
    required_staff_permission = "view_demands"


class AdminOrderAnalyticsView(views.APIView):
    """Order dashboard metrics. Staff only."""
    permission_classes = (permissions.IsAuthenticated, HasStaffPermission)
    required_staff_permission = "view_demands"

    def get(self, request):
        base = Order.objects
        total = base.count()
        active = base.filter(~Q(status__in=(
            OrderStatus.COMPLETED, OrderStatus.CANCELLED,
            OrderStatus.REFUNDED, OrderStatus.DISPUTED,
        ))).count()
        pending = base.filter(status=OrderStatus.PENDING_PAYMENT).count()
        shipped = OrderTimelineEvent.objects.filter(event_type="shipped").values("order").distinct().count()
        in_escrow = base.exclude(escrow__isnull=True).exclude(
            escrow__status__in=["pending", "cancelled", "refunded"]
        ).count()
        delivered = OrderTimelineEvent.objects.filter(event_type="delivered").values("order").distinct().count()
        completed = base.filter(status=OrderStatus.COMPLETED).count()
        cancelled = base.filter(status=OrderStatus.CANCELLED).count()
        disputed = Dispute.objects.values("order").distinct().count()

        return Response({
            "total_orders": total,
            "active_orders": active,
            "pending_payment": pending,
            "shipped": shipped,
            "in_escrow": in_escrow,
            "delivered": delivered,
            "completed": completed,
            "cancelled": cancelled,
            "disputed": disputed,
        })


# ── Base action view ──────────────────────────────────────────

class _BaseAdminOrderActionView(views.APIView):
    """Abstract base for admin order actions."""
    permission_classes = (permissions.IsAuthenticated, HasStaffPermission)
    required_staff_permission = "manage_demands"
    valid_from_statuses: list = []
    target_status: str = ""
    action_name: str = ""
    action_group = "order"

    def validate_status(self, order):
        if self.valid_from_statuses and order.status not in self.valid_from_statuses:
            return False
        return True

    def perform_action(self, order, request, reason, note):
        """Side effects that must run while the order row is locked."""

    def post(self, request, pk):
        try:
            order = Order.objects.select_related("buyer", "seller").get(pk=pk)
        except Order.DoesNotExist:
            return Response({"error": "Order not found"}, status=status.HTTP_404_NOT_FOUND)

        serializer = AdminOrderActionSerializer(data=request.data)
        if not serializer.is_valid():
            return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

        if not self.validate_status(order):
            return Response({
                "error": f"Order status '{order.status}' does not allow '{self.action_name}'",
            }, status=status.HTTP_409_CONFLICT)

        reason = serializer.validated_data["reason"]
        note = serializer.validated_data.get("note", "")

        with transaction.atomic():
            # Lock and re-check: a concurrent action (or a payment landing)
            # must not slip in between the validation above and the change.
            order = Order.objects.select_for_update(of=("self",)).select_related(
                "buyer", "seller"
            ).get(pk=order.pk)
            if not self.validate_status(order):
                return Response({
                    "error": f"Order status '{order.status}' does not allow '{self.action_name}'",
                }, status=status.HTTP_409_CONFLICT)
            previous_status = order.status

            self.perform_action(order, request, reason, note)

            order.status = self.target_status
            order.save(update_fields=("status", "refund_amount", "updated_at"))

            OrderTimelineEvent.objects.create(
                order=order,
                event_type=self.action_name,
                description=reason,
                triggered_by=request.user,
            )

            log_audit(
                actor=request.user,
                action=self.action_name,
                action_group=self.action_group,
                target_user=order.seller,
                resource_type="order",
                resource_id=order.pk,
                resource_ref=order.order_number,
                description=f"Order {order.order_number}: {self.action_name} — {reason}",
                details={
                    "previous_status": previous_status,
                    "new_status": self.target_status,
                    "reason": reason,
                    "note": note,
                },
                request=request,
            )

            return Response({
                "message": f"Order {self.action_name} successful",
                "order_id": order.pk,
                "previous_status": previous_status,
                "new_status": self.target_status,
            })


# ── Action views ──────────────────────────────────────────────

class AdminOrderFreezeView(_BaseAdminOrderActionView):
    valid_from_statuses = [
        OrderStatus.PENDING_PAYMENT, OrderStatus.ESCROW_FUNDED,
        OrderStatus.PROCESSING, OrderStatus.READY_FOR_DELIVERY,
        OrderStatus.SHIPPED, OrderStatus.DELIVERED,
        OrderStatus.AWAITING_BUYER_CONFIRMATION, OrderStatus.PAUSED,
    ]
    target_status = OrderStatus.FROZEN
    action_name = "admin_frozen"


class AdminOrderCancelView(_BaseAdminOrderActionView):
    permission_classes = (permissions.IsAuthenticated, IsSuperuser)
    valid_from_statuses = [
        OrderStatus.PENDING_PAYMENT, OrderStatus.ESCROW_FUNDED,
        OrderStatus.PROCESSING, OrderStatus.READY_FOR_DELIVERY,
        OrderStatus.SHIPPED, OrderStatus.DELIVERED,
        OrderStatus.AWAITING_BUYER_CONFIRMATION, OrderStatus.PAUSED,
        OrderStatus.FROZEN,
    ]
    target_status = OrderStatus.CANCELLED
    action_name = "order_cancelled"

    def perform_action(self, order, request, reason, note):
        """Cancelling an order must not strand the buyer's escrowed money."""
        escrow = getattr(order, "escrow", None)
        if escrow is None:
            return
        escrow = Escrow.objects.select_for_update().get(pk=escrow.pk)
        if escrow.status in (
            EscrowStatus.RELEASED, EscrowStatus.REFUNDED,
            EscrowStatus.SETTLED, EscrowStatus.CANCELLED,
        ):
            return

        from_status = escrow.status
        if escrow.funded_at:
            from disputes.services import lock_open_disputes_for_escrow

            lock_open_disputes_for_escrow(escrow)
            refunded = refund_to_buyer(
                escrow, description=f"Admin cancelled Order #{order.id} — refund",
            )
            order.refund_amount = refunded

            from disputes.services import resolve_open_disputes_for_escrow
            resolve_open_disputes_for_escrow(
                escrow,
                resolution_type=Dispute.ResolutionType.FULL_REFUND,
                performed_by=request.user,
                note=f"Order #{order.id} cancelled by an admin; escrow refunded.",
                action="refund",
            )
            create_audit_log(
                escrow, "Admin cancelled order (escrow refunded)",
                from_status, escrow.status, request.user,
                {"reason": reason, "admin_action": True},
            )
            notify(
                order.buyer, Notification.Type.ESCROW_REFUNDED,
                title="Order Cancelled",
                message=(
                    f"'{order.buyer_request.title}' was cancelled by an admin. "
                    f"₦{refunded:,.2f} has been returned to your wallet."
                ),
                reference_id=order.id,
            )
            notify(
                order.seller, Notification.Type.ESCROW_REFUNDED,
                title="Order Cancelled",
                message=(
                    f"'{order.buyer_request.title}' was cancelled by an admin. "
                    "The escrowed funds were refunded to the buyer."
                ),
                reference_id=order.id,
            )
            return

        escrow.status = EscrowStatus.CANCELLED
        escrow.cancelled_at = timezone.now()
        escrow.save(update_fields=("status", "cancelled_at", "updated_at"))
        create_audit_log(
            escrow, "Admin cancelled order (unfunded escrow)",
            from_status, escrow.status, request.user,
            {"reason": reason, "admin_action": True},
        )


class AdminOrderPauseView(_BaseAdminOrderActionView):
    valid_from_statuses = [
        OrderStatus.ESCROW_FUNDED, OrderStatus.PROCESSING,
        OrderStatus.READY_FOR_DELIVERY,
    ]
    target_status = OrderStatus.PAUSED
    action_name = "admin_paused"


class AdminOrderResumeView(_BaseAdminOrderActionView):
    permission_classes = (IsSuperuser,)
    valid_from_statuses = [OrderStatus.PAUSED, OrderStatus.FROZEN]
    target_status = OrderStatus.PROCESSING
    action_name = "admin_resumed"

    def perform_action(self, order, request, reason, note):
        escrow = Escrow.objects.select_for_update().filter(order_id=order.pk).first()
        if escrow is None:
            raise serializers.ValidationError(
                {"detail": "Cannot resume an order without an escrow."}
            )
        if Dispute.objects.filter(
            order_id=order.pk,
            status__in=(Dispute.Status.OPEN, Dispute.Status.REVIEWING),
        ).exists():
            raise serializers.ValidationError(
                {"detail": "Resolve the open dispute before resuming this order."}
            )
        if not escrow.funded_at or escrow.status not in (
            EscrowStatus.FUNDED,
            EscrowStatus.LOCKED,
            EscrowStatus.UNDER_REVIEW,
        ):
            raise serializers.ValidationError(
                {"detail": f"Escrow status '{escrow.status}' does not allow this order to resume."}
            )

        if escrow.status != EscrowStatus.LOCKED:
            from_status = escrow.status
            escrow.status = EscrowStatus.LOCKED
            escrow.locked_at = timezone.now()
            escrow.save(update_fields=("status", "locked_at", "updated_at"))
            create_audit_log(
                escrow, "Admin resumed order and locked escrow",
                from_status, EscrowStatus.LOCKED, request.user,
                {"reason": reason, "note": note},
            )


class AdminOrderEscalateView(_BaseAdminOrderActionView):
    permission_classes = (IsSuperuser,)
    valid_from_statuses = [
        OrderStatus.PENDING_PAYMENT, OrderStatus.ESCROW_FUNDED,
        OrderStatus.PROCESSING, OrderStatus.READY_FOR_DELIVERY,
        OrderStatus.SHIPPED, OrderStatus.DELIVERED,
        OrderStatus.AWAITING_BUYER_CONFIRMATION,
        OrderStatus.PAUSED, OrderStatus.FROZEN,
    ]
    target_status = OrderStatus.DISPUTED
    action_name = "dispute_opened"

    def perform_action(self, order, request, reason, note):
        escrow = Escrow.objects.select_for_update().filter(order_id=order.pk).first()
        if escrow is None:
            raise serializers.ValidationError(
                {"detail": "Cannot escalate an order without an escrow."}
            )
        if escrow.status in (
            EscrowStatus.RELEASED,
            EscrowStatus.REFUNDED,
            EscrowStatus.SETTLED,
            EscrowStatus.CANCELLED,
        ):
            raise serializers.ValidationError(
                {"detail": "Cannot escalate an order after its escrow has been settled."}
            )

        dispute = Dispute.objects.filter(
            order_id=order.pk,
            status__in=(Dispute.Status.OPEN, Dispute.Status.REVIEWING),
        ).first()
        now = timezone.now()
        created_dispute = dispute is None
        if dispute is None:
            dispute = Dispute.objects.create(
                order=order,
                raised_by=request.user,
                reason=reason[:200],
                description=note or reason,
            )
        if escrow.status not in (EscrowStatus.DISPUTED, EscrowStatus.UNDER_REVIEW):
            from_status = escrow.status
            escrow.status = EscrowStatus.DISPUTED
            escrow.disputed_at = now
            escrow.save(update_fields=("status", "disputed_at", "updated_at"))
            create_audit_log(
                escrow, "Admin escalated order to dispute",
                from_status, EscrowStatus.DISPUTED, request.user,
                {"reason": reason, "note": note},
            )

        if order.disputed_at is None:
            order.disputed_at = now
            order.save(update_fields=("disputed_at", "updated_at"))

        if created_dispute:
            notify(
                order.buyer, Notification.Type.DISPUTE_OPENED,
                title="Order Escalated to Dispute",
                message=f"An admin opened a dispute for '{order.buyer_request.title}'.",
                reference_id=order.id,
            )
            notify(
                order.seller, Notification.Type.DISPUTE_OPENED,
                title="Order Escalated to Dispute",
                message=f"An admin opened a dispute for '{order.buyer_request.title}'.",
                reference_id=order.id,
            )


class AdminOrderExportView(AdminExportMixin, views.APIView):
    permission_classes = (permissions.IsAuthenticated, HasStaffPermission)
    required_staff_permission = "view_demands"
    export_model = Order
    export_fields = ["id", "order_number", "buyer__email", "seller__email", "buyer_request__title", "total_amount", "status", "created_at", "updated_at"]
    export_headers = ["ID", "Order Number", "Buyer Email", "Seller Email", "Demand Title", "Total Amount", "Status", "Created", "Updated"]
    export_filename = "orders"

    def filter_export_queryset(self, qs, request):
        search = request.query_params.get("search", "").strip()
        if search:
            qs = qs.filter(
                Q(order_number__icontains=search) |
                Q(buyer__email__icontains=search) |
                Q(seller__email__icontains=search) |
                Q(buyer_request__title__icontains=search)
            )
        status_filter = request.query_params.get("status", "").strip()
        if status_filter:
            qs = qs.filter(status=status_filter)
        return qs.order_by("-created_at")
