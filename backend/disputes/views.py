import mimetypes
import os

from django.core import signing
from django.db import transaction as db_transaction
from django.db.models import Q
from django.http import FileResponse, Http404
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import generics, permissions, status
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.parsers import FormParser, MultiPartParser
from rest_framework.response import Response

from marketplace.escrow import notify, refund_to_buyer, release_to_seller, split_settlement
from marketplace.models import (
    Escrow,
    EscrowStatus,
    Notification,
    Order,
    OrderStatus,
    OrderTimelineEvent,
)
from accounts.permissions import HasStaffPermission, IsSuperuser
from marketplace.views import create_audit_log

from .attachments import read_dispute_evidence_token
from .models import Dispute, DisputeEvidence
from .serializers import (
    DisputeCreateSerializer,
    DisputeEvidenceSerializer,
    DisputeResolveSerializer,
    DisputeSerializer,
)


class _DisputeStaffAccessMixin:
    required_staff_permission = "view_disputes"

    def can_view_all_disputes(self):
        return (
            self.request.user.is_staff
            and HasStaffPermission().has_permission(self.request, self)
        )


class DisputeListCreateView(_DisputeStaffAccessMixin, generics.ListCreateAPIView):
    permission_classes = (permissions.IsAuthenticated,)

    def get_serializer_class(self):
        if self.request.method == "POST":
            return DisputeCreateSerializer
        return DisputeSerializer

    def get_queryset(self):
        user = self.request.user
        if self.can_view_all_disputes():
            return Dispute.objects.select_related("order", "raised_by").prefetch_related("evidence").all()
        return (
            Dispute.objects.filter(order__buyer=user) | Dispute.objects.filter(order__seller=user)
        ).select_related("order", "raised_by").prefetch_related("evidence")

    def perform_create(self, serializer):
        user = self.request.user
        # Locking the order row serialises dispute creation: two concurrent
        # requests can no longer both pass the "already open" check below.
        with db_transaction.atomic():
            order = get_object_or_404(
                Order.objects.select_for_update(),
                pk=serializer.validated_data["order"].id,
            )
            if user != order.buyer and user != order.seller:
                raise PermissionDenied("Only the buyer or seller of this order can raise a dispute.")
            if order.status in (OrderStatus.COMPLETED, OrderStatus.CANCELLED):
                raise ValidationError({"order": "Cannot dispute a completed or cancelled order."})
            if Dispute.objects.filter(order=order, status__in=(Dispute.Status.OPEN, Dispute.Status.REVIEWING)).exists():
                raise ValidationError({"order": "An open or reviewing dispute already exists for this order."})
            escrow = Escrow.objects.select_for_update().filter(order_id=order.pk).first()
            allowed_dispute_statuses = (EscrowStatus.FUNDED, EscrowStatus.LOCKED, EscrowStatus.VERIFICATION_PENDING)
            if not escrow or escrow.status not in allowed_dispute_statuses:
                raise ValidationError({"detail": f"Escrow must be funded, locked, or in verification to open a dispute. Current status: {escrow.status if escrow else 'none'}"})

            dispute = serializer.save(raised_by=user)
            from_status = escrow.status
            escrow.status = EscrowStatus.DISPUTED
            now = timezone.now()
            escrow.disputed_at = now
            escrow.save(update_fields=("status", "disputed_at", "updated_at"))
            order.status = OrderStatus.DISPUTED
            order.disputed_at = now
            order.save(update_fields=("status", "disputed_at", "updated_at"))
            OrderTimelineEvent.objects.create(
                order=order,
                event_type=OrderTimelineEvent.EventType.DISPUTE_OPENED,
                description=f"Dispute opened by {'buyer' if user == order.buyer else 'seller'}",
                triggered_by=user,
            )
            create_audit_log(escrow, f"Dispute opened by {'buyer' if user == order.buyer else 'seller'}", from_status, EscrowStatus.DISPUTED, user)
        other = order.seller if user == order.buyer else order.buyer
        Notification.objects.create(
            recipient=other, type=Notification.Type.DISPUTE_OPENED,
            title="Dispute Opened",
            message=f"A dispute has been opened for '{order.buyer_request.title}'.",
            reference_id=order.id,
        )


class DisputeDetailView(_DisputeStaffAccessMixin, generics.RetrieveUpdateAPIView):
    http_method_names = ("get", "patch", "head", "options")
    permission_classes = (permissions.IsAuthenticated,)

    def get_serializer_class(self):
        if self.request.method == "PATCH":
            return DisputeResolveSerializer
        return DisputeSerializer

    def get_queryset(self):
        user = self.request.user
        base = Dispute.objects.select_related("order", "raised_by", "resolved_by", "reviewed_by").prefetch_related("evidence")
        if self.can_view_all_disputes():
            return base.all()
        return base.filter(
            Q(order__buyer=user) | Q(order__seller=user) | Q(raised_by=user)
        )

    def update(self, request, *args, **kwargs):
        if not IsSuperuser().has_permission(request, self):
            raise PermissionDenied(
                "Only super administrators can resolve disputes with a financial outcome."
            )

        dispute = self.get_object()
        if dispute.status in (Dispute.Status.RESOLVED, Dispute.Status.REJECTED):
            raise ValidationError({"status": "This dispute is already resolved."})
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        resolution_type = serializer.validated_data["resolution_type"]

        with db_transaction.atomic():
            Order.objects.select_for_update().get(pk=dispute.order_id)
            escrow = self._get_locked_escrow(dispute)
            dispute = Dispute.objects.select_for_update(of=("self",)).select_related(
                "order", "order__buyer", "order__seller"
            ).get(pk=dispute.pk)
            if dispute.status in (Dispute.Status.RESOLVED, Dispute.Status.REJECTED):
                raise ValidationError({"status": "This dispute is already resolved."})
            self._validate_escrow_for_resolution(escrow)

            if resolution_type == Dispute.ResolutionType.SPLIT:
                self._handle_split(dispute, escrow, request, serializer.validated_data)
            elif resolution_type == Dispute.ResolutionType.FULL_RELEASE:
                self._handle_release(dispute, escrow, request)
            elif resolution_type == Dispute.ResolutionType.FULL_REFUND:
                self._handle_refund(dispute, escrow, request)
            else:
                raise ValidationError({"detail": "Invalid resolution type."})
        return Response(DisputeSerializer(dispute).data, status=status.HTTP_200_OK)

    # ── shared resolution helpers ────────────────────────────────────

    def _get_locked_escrow(self, dispute):
        return Escrow.objects.select_for_update().filter(order_id=dispute.order_id).first()

    def _validate_escrow_for_resolution(self, escrow):
        if escrow is None:
            raise ValidationError({"detail": "No escrow found for this order."})
        if escrow.status not in (EscrowStatus.DISPUTED, EscrowStatus.UNDER_REVIEW):
            raise ValidationError({"detail": f"Escrow status '{escrow.status}' does not allow resolution. Use the escrow admin actions instead."})

    def _cancel_unfunded(self, dispute, escrow, request, action_label, notes):
        if escrow:
            from_status = escrow.status
            escrow.status = EscrowStatus.CANCELLED
            escrow.cancelled_at = timezone.now()
            escrow.save(update_fields=("status", "cancelled_at", "updated_at"))
            create_audit_log(escrow, action_label, from_status, EscrowStatus.CANCELLED, request.user)
        dispute.status = Dispute.Status.RESOLVED
        dispute.resolution_type = Dispute.ResolutionType.FULL_REFUND
        dispute.resolved_at = timezone.now()
        dispute.resolved_by = request.user
        dispute.admin_notes = notes
        dispute.save(update_fields=("status", "resolution_type", "resolved_at", "resolved_by", "admin_notes", "updated_at"))
        order = Order.objects.select_for_update().get(pk=dispute.order_id)
        order.status = OrderStatus.CANCELLED
        order.save(update_fields=("status", "updated_at"))
        return dispute

    def _handle_release(self, dispute, escrow, request):
        if not escrow.funded_at:
            self._cancel_unfunded(dispute, escrow, request, "Admin cancelled order (unfunded escrow)", "Order cancelled — no funds were deposited.")
            return
        from_status = escrow.status
        net, fee = release_to_seller(escrow, settle=True, description=f"Dispute release for Order #{dispute.order_id}")
        order = Order.objects.select_for_update().get(pk=dispute.order_id)
        order.status = OrderStatus.COMPLETED
        order.platform_commission = fee
        order.seller_payout = net
        order.save(update_fields=("status", "platform_commission", "seller_payout", "updated_at"))
        dispute.status = Dispute.Status.RESOLVED
        dispute.resolution_type = Dispute.ResolutionType.FULL_RELEASE
        dispute.resolved_at = timezone.now()
        dispute.resolved_by = request.user
        dispute.admin_notes = request.data.get("admin_notes", "")
        dispute.save(update_fields=("status", "resolution_type", "resolved_at", "resolved_by", "admin_notes", "updated_at"))
        create_audit_log(escrow, "Admin released escrow to seller (dispute resolved)", from_status, escrow.status, request.user)
        notify(
            dispute.raised_by, Notification.Type.ESCROW_RELEASED,
            title="Dispute Resolved",
            message=f"Dispute for '{dispute.order.buyer_request.title}' resolved. ₦{net:,.2f} released to the seller.",
            reference_id=dispute.order.id,
        )

    def _handle_refund(self, dispute, escrow, request):
        if not escrow.funded_at:
            self._cancel_unfunded(dispute, escrow, request, "Admin cancelled order (unfunded escrow)", "Order cancelled — no funds were deposited.")
            return
        from_status = escrow.status
        refunded = refund_to_buyer(escrow, description=f"Dispute refund for Order #{dispute.order_id}")
        order = Order.objects.select_for_update().get(pk=dispute.order_id)
        order.status = OrderStatus.CANCELLED
        order.refund_amount = refunded
        order.save(update_fields=("status", "refund_amount", "updated_at"))
        dispute.status = Dispute.Status.RESOLVED
        dispute.resolution_type = Dispute.ResolutionType.FULL_REFUND
        dispute.resolved_at = timezone.now()
        dispute.resolved_by = request.user
        dispute.admin_notes = request.data.get("admin_notes", "")
        dispute.save(update_fields=("status", "resolution_type", "resolved_at", "resolved_by", "admin_notes", "updated_at"))
        create_audit_log(escrow, "Admin refunded escrow to buyer (dispute resolved)", from_status, escrow.status, request.user)
        notify(
            dispute.raised_by, Notification.Type.ESCROW_REFUNDED,
            title="Dispute Resolved",
            message=f"Dispute for '{dispute.order.buyer_request.title}' resolved. ₦{refunded:,.2f} refunded to the buyer.",
            reference_id=dispute.order.id,
        )

    def _handle_split(self, dispute, escrow, request, data):
        if not escrow.funded_at:
            self._cancel_unfunded(dispute, escrow, request, "Admin cancelled order (unfunded escrow)", "Order cancelled — no funds were deposited. Split not applicable.")
            return
        buyer_amt = data["settled_amount_buyer"]
        seller_amt = data["settled_amount_seller"]
        total = buyer_amt + seller_amt
        if total != escrow.amount:
            raise ValidationError({"detail": f"Settlement amounts (₦{total}) must equal escrow amount (₦{escrow.amount})."})
        from_status = escrow.status
        buyer_paid, seller_net, fee = split_settlement(
            escrow, buyer_amt, seller_amt,
            description=f"Dispute settlement for Order #{dispute.order_id}",
        )
        order = Order.objects.select_for_update().get(pk=dispute.order_id)
        order.status = OrderStatus.COMPLETED
        order.platform_commission = fee
        order.seller_payout = seller_net
        order.refund_amount = buyer_paid
        order.save(update_fields=(
            "status", "platform_commission", "seller_payout", "refund_amount",
            "updated_at",
        ))
        dispute.status = Dispute.Status.RESOLVED
        dispute.resolution_type = Dispute.ResolutionType.SPLIT
        dispute.settled_amount_buyer = buyer_paid
        dispute.settled_amount_seller = seller_net
        dispute.resolved_at = timezone.now()
        dispute.resolved_by = request.user
        dispute.admin_notes = request.data.get("admin_notes", "")
        dispute.save(update_fields=(
            "status", "resolution_type", "settled_amount_buyer", "settled_amount_seller",
            "resolved_at", "resolved_by", "admin_notes", "updated_at",
        ))
        create_audit_log(escrow, f"Admin split escrow (buyer: ₦{buyer_paid}, seller: ₦{seller_net})", from_status, escrow.status, request.user)
        notify(
            dispute.order.buyer, Notification.Type.ESCROW_SETTLED,
            title="Dispute Settled", message=f"Dispute for '{dispute.order.buyer_request.title}' settled. ₦{buyer_paid:,.2f} returned to you.",
            reference_id=dispute.order.id,
        )
        notify(
            dispute.order.seller, Notification.Type.ESCROW_SETTLED,
            title="Dispute Settled", message=f"Dispute for '{dispute.order.buyer_request.title}' settled. ₦{seller_net:,.2f} released to you.",
            reference_id=dispute.order.id,
        )


class DisputeAssignView(generics.GenericAPIView):
    permission_classes = (permissions.IsAuthenticated, HasStaffPermission)
    required_staff_permission = "manage_disputes"

    def post(self, request, *args, **kwargs):
        order_id = get_object_or_404(
            Dispute.objects.only("order_id"),
            pk=self.kwargs["pk"],
        ).order_id
        with db_transaction.atomic():
            Order.objects.select_for_update().get(pk=order_id)
            escrow = Escrow.objects.select_for_update(of=("self",)).filter(
                order_id=order_id,
            ).first()
            dispute = get_object_or_404(
                Dispute.objects.select_for_update(of=("self",)),
                pk=self.kwargs["pk"],
            )
            if dispute.status not in (Dispute.Status.OPEN, Dispute.Status.REVIEWING):
                raise ValidationError({"detail": "Dispute is not open or reviewing."})
            if escrow is None or escrow.status not in (
                EscrowStatus.DISPUTED,
                EscrowStatus.UNDER_REVIEW,
            ):
                raise ValidationError({
                    "detail": "Escrow is no longer available for dispute review."
                })

            dispute.status = Dispute.Status.REVIEWING
            dispute.reviewed_by = request.user
            dispute.save(update_fields=("status", "reviewed_by", "updated_at"))
            if escrow.status == EscrowStatus.DISPUTED:
                from_status = escrow.status
                escrow.status = EscrowStatus.UNDER_REVIEW
                escrow.under_review_at = timezone.now()
                escrow.save(update_fields=("status", "under_review_at", "updated_at"))
                create_audit_log(escrow, "Admin assigned to review dispute", from_status, EscrowStatus.UNDER_REVIEW, request.user)
        Notification.objects.create(
            recipient=dispute.order.buyer, type=Notification.Type.ESCROW_UNDER_REVIEW,
            title="Dispute Under Review",
            message=f"Your dispute for '{dispute.order.buyer_request.title}' is now under review by an admin.",
            reference_id=dispute.order.id,
        )
        Notification.objects.create(
            recipient=dispute.order.seller, type=Notification.Type.ESCROW_UNDER_REVIEW,
            title="Dispute Under Review",
            message=f"The dispute for '{dispute.order.buyer_request.title}' is now under review by an admin.",
            reference_id=dispute.order.id,
        )
        return Response(DisputeSerializer(dispute).data, status=status.HTTP_200_OK)


class AdminDisputeListView(generics.ListAPIView):
    serializer_class = DisputeSerializer
    permission_classes = (permissions.IsAuthenticated, HasStaffPermission)
    required_staff_permission = "view_disputes"

    def get_queryset(self):
        return Dispute.objects.select_related("order", "raised_by", "resolved_by", "reviewed_by").prefetch_related("evidence").all()


class DisputeEvidenceCreateView(generics.CreateAPIView):
    serializer_class = DisputeEvidenceSerializer
    permission_classes = (permissions.IsAuthenticated,)
    parser_classes = (MultiPartParser, FormParser)

    def perform_create(self, serializer):
        with db_transaction.atomic():
            dispute = get_object_or_404(
                Dispute.objects.select_related("order").select_for_update(of=("self",)),
                pk=self.kwargs["pk"],
            )
            if (
                dispute.raised_by != self.request.user
                and dispute.order.buyer != self.request.user
                and dispute.order.seller != self.request.user
            ):
                raise PermissionDenied("Only parties to the dispute can upload evidence.")
            if dispute.status in (Dispute.Status.RESOLVED, Dispute.Status.REJECTED):
                raise ValidationError({
                    "detail": "Cannot upload evidence to a resolved or rejected dispute."
                })
            existing_count = DisputeEvidence.objects.filter(
                dispute=dispute,
                submitted_by=self.request.user,
            ).count()
            if existing_count >= 5:
                raise ValidationError({"detail": "Maximum 5 evidence files per dispute."})
            serializer.save(dispute=dispute, submitted_by=self.request.user)


class DisputeEvidenceDownloadView(generics.GenericAPIView):
    """Serve a private evidence file from a signed, expiring URL.

    The signature proves the link was issued by us; it does not prove the
    caller is allowed to read the file. A leaked link would otherwise expose
    a stranger's evidence for its full lifetime, so the caller must also be a
    party to the order or staff authorized to view disputes.
    """

    permission_classes = (permissions.IsAuthenticated,)
    required_staff_permission = "view_disputes"

    def get(self, request, pk, *args, **kwargs):
        token = request.query_params.get("token", "")
        try:
            payload = read_dispute_evidence_token(token)
        except signing.BadSignature as exc:
            raise PermissionDenied(
                "This evidence link is invalid or has expired."
            ) from exc
        if payload.get("evidence_id") != pk:
            raise PermissionDenied("This evidence link is invalid or has expired.")

        evidence = get_object_or_404(
            DisputeEvidence.objects.select_related("dispute__order"), pk=pk
        )
        user = request.user
        dispute = evidence.dispute
        is_party = (
            dispute.raised_by_id == user.id
            or dispute.order.buyer_id == user.id
            or dispute.order.seller_id == user.id
        )
        can_view_as_staff = (
            user.is_staff
            and HasStaffPermission().has_permission(request, self)
        )
        if not (is_party or can_view_as_staff):
            raise PermissionDenied("You don't have access to this evidence.")
        if not evidence.file:
            raise Http404("Evidence file not found.")

        content_type, _ = mimetypes.guess_type(evidence.file.name)
        return FileResponse(
            evidence.file.open("rb"),
            content_type=content_type or "application/octet-stream",
            filename=os.path.basename(evidence.file.name),
        )


class DisputeEvidenceDeleteView(generics.DestroyAPIView):
    permission_classes = (permissions.IsAuthenticated,)

    def get_queryset(self):
        return DisputeEvidence.objects.select_related("dispute")

    def destroy(self, request, *args, **kwargs):
        evidence = self.get_object()
        if evidence.submitted_by != request.user:
            raise PermissionDenied("Only the submitter can delete evidence.")
        if evidence.dispute.status in (Dispute.Status.RESOLVED, Dispute.Status.REJECTED):
            raise ValidationError({"detail": "Cannot delete evidence from a resolved or rejected dispute."})
        return super().destroy(request, *args, **kwargs)
