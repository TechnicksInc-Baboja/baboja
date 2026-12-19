from django.db import transaction as db_transaction
from django.db.models import Count, Q
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import generics, status, views
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response

from common.export_mixin import AdminExportMixin

from accounts.audit import log_audit
from marketplace.models import Escrow, EscrowStatus, Notification, Order, OrderStatus
from marketplace.views import create_audit_log
from accounts.permissions import HasStaffPermission, IsSuperuser

from marketplace.escrow import (
    notify,
    refund_to_buyer,
    release_to_seller,
    split_settlement,
)

from .models import Dispute, DisputeAuditLog
from .serializers import (
    AdminDisputeActionSerializer,
    AdminDisputeDetailSerializer,
    AdminDisputeListSerializer,
)


class AdminDisputeListView(generics.ListAPIView):
    serializer_class = AdminDisputeListSerializer
    permission_classes = (HasStaffPermission,)
    required_staff_permission = "view_disputes"

    def get_queryset(self):
        qs = Dispute.objects.select_related(
            "order", "order__buyer", "order__seller", "order__escrow",
        ).all().order_by("-created_at")

        search = self.request.query_params.get("search", "").strip()
        if search:
            qs = qs.filter(
                Q(id__icontains=search) |
                Q(order__order_number__icontains=search) |
                Q(order__buyer__email__icontains=search) |
                Q(order__seller__email__icontains=search) |
                Q(reason__icontains=search)
            )

        status = self.request.query_params.get("status", "").strip()
        if status:
            qs = qs.filter(status=status)

        priority = self.request.query_params.get("priority", "").strip()
        if priority:
            qs = qs.filter(priority=priority)

        return qs


class AdminDisputeDetailView(generics.RetrieveAPIView):
    permission_classes = (HasStaffPermission,)
    required_staff_permission = "view_disputes"

    def get_queryset(self):
        return Dispute.objects.select_related(
            "order", "order__buyer", "order__seller", "order__escrow",
        ).prefetch_related(
            "audit_logs", "evidence",
        )

    serializer_class = AdminDisputeDetailSerializer


class AdminDisputeAnalyticsView(generics.GenericAPIView):
    permission_classes = (HasStaffPermission,)
    required_staff_permission = "view_disputes"

    def get(self, request, *args, **kwargs):
        total = Dispute.objects.count()
        status_counts = (
            Dispute.objects.values("status")
            .annotate(count=Count("id"))
            .order_by("status")
        )
        priority_counts = (
            Dispute.objects.values("priority")
            .annotate(count=Count("id"))
            .order_by("priority")
        )
        return Response({
            "total_disputes": total,
            "status_distribution": {s["status"]: s["count"] for s in status_counts},
            "priority_distribution": {p["priority"]: p["count"] for p in priority_counts},
        })


class _BaseAdminDisputeActionView(generics.GenericAPIView):
    permission_classes = (HasStaffPermission,)
    required_staff_permission = "manage_disputes"
    serializer_class = AdminDisputeActionSerializer
    allowed_statuses = []
    # Escrow statuses a resolution may operate on. UNDER_REVIEW is included so
    # escalated disputes can still be resolved here.
    allowed_escrow_statuses = [EscrowStatus.DISPUTED, EscrowStatus.UNDER_REVIEW]

    def get_dispute(self):
        return get_object_or_404(
            Dispute.objects.select_for_update(of=("self",)).select_related(
                "order", "order__buyer", "order__seller", "order__escrow",
            ),
            pk=self.kwargs["pk"],
        )

    def get_escrow(self, dispute):
        # Locked so dispute resolutions cannot race deposite-side releases.
        return Escrow.objects.select_for_update().filter(order_id=dispute.order_id).first()

    def validate_status(self, dispute):
        if dispute.status not in self.allowed_statuses:
            raise ValidationError({
                "detail": f"Dispute status '{dispute.status}' does not allow this action."
            })

    def validate_escrow(self, escrow, require_funded=True):
        if escrow is None:
            raise ValidationError({"detail": "No escrow found for this order."})
        if escrow.status not in self.allowed_escrow_statuses:
            raise ValidationError({
                "detail": f"Escrow status '{escrow.status}' does not allow this action."
            })
        if require_funded and not escrow.funded_at:
            raise ValidationError({"detail": "Escrow was never funded. Use close case instead."})

    def post(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        order_id = get_object_or_404(
            Dispute.objects.only("order_id"),
            pk=self.kwargs["pk"],
        ).order_id
        with db_transaction.atomic():
            Order.objects.select_for_update().get(pk=order_id)
            Escrow.objects.select_for_update(of=("self",)).filter(
                order_id=order_id,
            ).first()
            dispute = self.get_dispute()
            self.validate_status(dispute)
            result = self.perform_action(dispute, request, serializer.validated_data)
        return Response(
            AdminDisputeDetailSerializer(dispute, context={"request": request}).data,
            status=status.HTTP_200_OK,
        )

    def perform_action(self, dispute, request, data):
        raise NotImplementedError


class AdminDisputeReleaseView(_BaseAdminDisputeActionView):
    permission_classes = (IsSuperuser,)
    allowed_statuses = ["open", "reviewing"]

    def perform_action(self, dispute, request, data):
        escrow = self.get_escrow(dispute)
        self.validate_escrow(escrow)
        from_status = escrow.status

        order = Order.objects.select_for_update().get(pk=dispute.order_id)
        net, fee = release_to_seller(escrow, settle=True, description=f"Dispute release for Order #{order.id}")

        order.status = OrderStatus.COMPLETED
        order.platform_commission = fee
        order.seller_payout = net
        order.save(update_fields=("status", "platform_commission", "seller_payout", "updated_at"))

        DisputeAuditLog.objects.create(
            dispute=dispute, action="release",
            from_status=dispute.status, to_status=Dispute.Status.RESOLVED,
            note=data.get("note", ""), performed_by=request.user,
        )
        dispute.status = Dispute.Status.RESOLVED
        dispute.resolution_type = Dispute.ResolutionType.FULL_RELEASE
        dispute.resolved_at = timezone.now()
        dispute.resolved_by = request.user
        dispute.admin_notes = data.get("note", "")
        dispute.save(update_fields=(
            "status", "resolution_type", "resolved_at", "resolved_by", "admin_notes", "updated_at",
        ))
        create_audit_log(escrow, "Admin released escrow to seller (dispute resolved)", from_status, escrow.status, request.user)
        log_audit(request.user, "released", "moderation", target_user=dispute.raised_by,
                   resource_type="dispute", resource_id=dispute.pk,
                   resource_ref=dispute.order.order_number,
                   description=f"Dispute #{dispute.pk} resolved — funds released to seller",
                   details={"resolution": "full_release", "amount": str(net), "fee": str(fee)}, request=request)
        notify(
            dispute.raised_by, Notification.Type.ESCROW_RELEASED,
            title="Dispute Resolved",
            message=f"Dispute for '{dispute.order.buyer_request.title}' resolved. ₦{net:,.2f} released to the seller.",
            reference_id=dispute.order.id,
        )


class AdminDisputeRefundView(_BaseAdminDisputeActionView):
    permission_classes = (IsSuperuser,)
    allowed_statuses = ["open", "reviewing"]

    def perform_action(self, dispute, request, data):
        escrow = self.get_escrow(dispute)
        self.validate_escrow(escrow)
        from_status = escrow.status

        order = Order.objects.select_for_update().get(pk=dispute.order_id)
        refunded = refund_to_buyer(escrow, description=f"Dispute refund for Order #{order.id}")

        order.status = OrderStatus.CANCELLED
        order.refund_amount = refunded
        order.save(update_fields=("status", "refund_amount", "updated_at"))

        DisputeAuditLog.objects.create(
            dispute=dispute, action="refund",
            from_status=dispute.status, to_status=Dispute.Status.RESOLVED,
            note=data.get("note", ""), performed_by=request.user,
        )
        dispute.status = Dispute.Status.RESOLVED
        dispute.resolution_type = Dispute.ResolutionType.FULL_REFUND
        dispute.resolved_at = timezone.now()
        dispute.resolved_by = request.user
        dispute.admin_notes = data.get("note", "")
        dispute.save(update_fields=(
            "status", "resolution_type", "resolved_at", "resolved_by", "admin_notes", "updated_at",
        ))
        create_audit_log(escrow, "Admin refunded escrow to buyer (dispute resolved)", from_status, escrow.status, request.user)
        log_audit(request.user, "refunded", "moderation", target_user=dispute.raised_by,
                   resource_type="dispute", resource_id=dispute.pk,
                   resource_ref=dispute.order.order_number,
                   description=f"Dispute #{dispute.pk} resolved — funds refunded to buyer",
                   details={"resolution": "full_refund", "amount": str(refunded)}, request=request)
        notify(
            dispute.raised_by, Notification.Type.ESCROW_REFUNDED,
            title="Dispute Resolved",
            message=f"Dispute for '{dispute.order.buyer_request.title}' resolved. ₦{refunded:,.2f} refunded to the buyer.",
            reference_id=dispute.order.id,
        )


class AdminDisputePartialRefundView(_BaseAdminDisputeActionView):
    permission_classes = (IsSuperuser,)
    allowed_statuses = ["open", "reviewing"]

    def perform_action(self, dispute, request, data):
        escrow = self.get_escrow(dispute)
        self.validate_escrow(escrow)
        buyer_amt = data.get("partial_refund_buyer")
        seller_amt = data.get("partial_refund_seller")
        if not buyer_amt or not seller_amt:
            raise ValidationError({"detail": "Partial refund requires both buyer and seller amounts."})
        if buyer_amt <= 0 or seller_amt <= 0:
            raise ValidationError({"detail": "Amounts must be positive."})
        total = buyer_amt + seller_amt
        if total != escrow.amount:
            raise ValidationError({"detail": f"Settlement amounts (₦{total}) must equal escrow amount (₦{escrow.amount})."})
        from_status = escrow.status

        order = Order.objects.select_for_update().get(pk=dispute.order_id)
        buyer_paid, seller_net, fee = split_settlement(
            escrow, buyer_amt, seller_amt,
            description=f"Dispute settlement for Order #{order.id}",
        )

        order.status = OrderStatus.COMPLETED
        order.platform_commission = fee
        order.seller_payout = seller_net
        order.refund_amount = buyer_paid
        order.save(update_fields=(
            "status", "platform_commission", "seller_payout", "refund_amount",
            "updated_at",
        ))

        DisputeAuditLog.objects.create(
            dispute=dispute, action="partial_refund",
            from_status=dispute.status, to_status=Dispute.Status.RESOLVED,
            note=data.get("note", ""), performed_by=request.user,
        )
        dispute.status = Dispute.Status.RESOLVED
        dispute.resolution_type = Dispute.ResolutionType.SPLIT
        dispute.settled_amount_buyer = buyer_paid
        dispute.settled_amount_seller = seller_net
        dispute.resolved_at = timezone.now()
        dispute.resolved_by = request.user
        dispute.admin_notes = data.get("note", "")
        dispute.save(update_fields=(
            "status", "resolution_type", "settled_amount_buyer", "settled_amount_seller",
            "resolved_at", "resolved_by", "admin_notes", "updated_at",
        ))
        create_audit_log(escrow, f"Admin split escrow (buyer: ₦{buyer_paid}, seller: ₦{seller_net})", from_status, escrow.status, request.user)
        log_audit(request.user, "partial_refund", "moderation",
                   resource_type="dispute", resource_id=dispute.pk,
                   resource_ref=dispute.order.order_number,
                   description=f"Dispute #{dispute.pk} settled — buyer ₦{buyer_paid}, seller ₦{seller_net}",
                   details={"buyer_amount": str(buyer_paid), "seller_amount": str(seller_net)}, request=request)
        notify(
            dispute.order.buyer, Notification.Type.ESCROW_SETTLED,
            title="Dispute Settled",
            message=f"Dispute for '{dispute.order.buyer_request.title}' settled. ₦{buyer_paid:,.2f} returned to you.",
            reference_id=dispute.order.id,
        )
        notify(
            dispute.order.seller, Notification.Type.ESCROW_SETTLED,
            title="Dispute Settled",
            message=f"Dispute for '{dispute.order.buyer_request.title}' settled. ₦{seller_net:,.2f} released to you.",
            reference_id=dispute.order.id,
        )


class AdminDisputeEscalateView(_BaseAdminDisputeActionView):
    allowed_statuses = ["open", "reviewing"]

    def perform_action(self, dispute, request, data):
        escrow = self.get_escrow(dispute)
        if escrow and escrow.status in (EscrowStatus.DISPUTED, EscrowStatus.UNDER_REVIEW):
            from_escrow_status = escrow.status
            escrow.status = EscrowStatus.UNDER_REVIEW
            escrow.under_review_at = timezone.now()
            escrow.save(update_fields=("status", "under_review_at", "updated_at"))
            create_audit_log(escrow, "Admin escalated dispute to senior review", from_escrow_status, EscrowStatus.UNDER_REVIEW, request.user)
        log_audit(request.user, "escalated", "moderation",
                   resource_type="dispute", resource_id=dispute.pk,
                   resource_ref=dispute.order.order_number,
                   description=f"Dispute #{dispute.pk} escalated to senior review",
                   details={"note": data.get("note")}, request=request)
        DisputeAuditLog.objects.create(
            dispute=dispute, action="escalate",
            from_status=dispute.status, to_status=Dispute.Status.REVIEWING,
            note=data.get("note", ""), performed_by=request.user,
        )
        dispute.status = Dispute.Status.REVIEWING
        dispute.admin_notes = data.get("note", "")
        dispute.save(update_fields=("status", "admin_notes", "updated_at"))
        Notification.objects.create(
            recipient=dispute.order.buyer, type=Notification.Type.ESCROW_UNDER_REVIEW,
            title="Dispute Escalated",
            message=f"Your dispute for '{dispute.order.buyer_request.title}' has been escalated to senior review.",
            reference_id=dispute.order.id,
        )
        Notification.objects.create(
            recipient=dispute.order.seller, type=Notification.Type.ESCROW_UNDER_REVIEW,
            title="Dispute Escalated",
            message=f"The dispute for '{dispute.order.buyer_request.title}' has been escalated to senior review.",
            reference_id=dispute.order.id,
        )


class AdminDisputeExportView(AdminExportMixin, views.APIView):
    permission_classes = (HasStaffPermission,)
    required_staff_permission = "view_disputes"
    export_model = Dispute
    export_fields = ["id", "order__order_number", "raised_by__email", "reason", "status", "priority", "created_at", "updated_at"]
    export_headers = ["ID", "Order Number", "Raised By", "Reason", "Status", "Priority", "Created", "Updated"]
    export_filename = "disputes"

    def filter_export_queryset(self, qs, request):
        search = request.query_params.get("search", "").strip()
        if search:
            qs = qs.filter(
                Q(order__order_number__icontains=search) |
                Q(raised_by__email__icontains=search) |
                Q(reason__icontains=search)
            )
        status_filter = request.query_params.get("status", "").strip()
        if status_filter:
            qs = qs.filter(status=status_filter)
        return qs.order_by("-created_at")
