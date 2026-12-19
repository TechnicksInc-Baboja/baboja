from django.db import transaction
from django.db.models import Count, Q, Sum
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import generics, status, views
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response

from common.export_mixin import AdminExportMixin
from discovery import ranking

from .models import BuyerRequest, DemandModerationAction, Notification
from accounts.permissions import HasStaffPermission
from .serializers import (
    AdminDemandActionSerializer,
    AdminDemandDetailSerializer,
    AdminDemandListSerializer,
    BulkModerationSerializer,
)


class AdminDemandListView(generics.ListAPIView):
    serializer_class = AdminDemandListSerializer
    permission_classes = (HasStaffPermission,)
    required_staff_permission = "view_demands"

    def get_queryset(self):
        qs = BuyerRequest.objects.select_related("buyer", "category").all().order_by("-created_at")

        search = self.request.query_params.get("search", "").strip()
        if search:
            qs = qs.filter(
                Q(title__icontains=search) |
                Q(buyer__email__icontains=search) |
                Q(buyer__first_name__icontains=search) |
                Q(buyer__last_name__icontains=search)
            )

        moderation_status = self.request.query_params.get("moderation_status", "").strip()
        if moderation_status:
            qs = qs.filter(moderation_status=moderation_status)

        demand_status = self.request.query_params.get("status", "").strip()
        if demand_status:
            qs = qs.filter(status=demand_status)

        return qs


class AdminDemandDetailView(generics.RetrieveAPIView):
    queryset = BuyerRequest.objects.select_related(
        "buyer", "category", "reviewed_by"
    ).prefetch_related("moderation_actions", "images")
    serializer_class = AdminDemandDetailSerializer
    permission_classes = (HasStaffPermission,)
    required_staff_permission = "view_demands"


class AdminDemandAnalyticsView(generics.GenericAPIView):
    permission_classes = (HasStaffPermission,)
    required_staff_permission = "view_demands"

    def get(self, request, *args, **kwargs):
        total = BuyerRequest.objects.count()
        moderation_counts = (
            BuyerRequest.objects.values("moderation_status")
            .annotate(count=Count("id"))
            .order_by("moderation_status")
        )
        status_counts = (
            BuyerRequest.objects.values("status")
            .annotate(count=Count("id"))
            .order_by("status")
        )

        return Response({
            "total_demands": total,
            "moderation_distribution": {m["moderation_status"]: m["count"] for m in moderation_counts},
            "status_distribution": {s["status"]: s["count"] for s in status_counts},
        })


class _BaseAdminDemandActionView(generics.GenericAPIView):
    permission_classes = (HasStaffPermission,)
    required_staff_permission = "manage_demands"
    serializer_class = AdminDemandActionSerializer
    allowed_statuses = []
    target_status = None

    def get_demand(self, for_update=False):
        queryset = BuyerRequest.objects.select_related("buyer")
        if for_update:
            # Serialise concurrent moderation actions (the row lock is a
            # no-op on SQLite, where IMMEDIATE transactions already
            # serialise writers).
            queryset = queryset.select_for_update()
        return get_object_or_404(queryset, pk=self.kwargs["pk"])

    def validate_status(self, demand):
        if demand.moderation_status not in self.allowed_statuses:
            raise ValidationError({
                "detail": f"Demand moderation status '{demand.moderation_status}' does not allow this action."
            })

    def post(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        with transaction.atomic():
            # Lock + re-read inside the transaction: a duplicate or
            # concurrent request must see the committed status (e.g.
            # "approved") and get a 400 instead of writing twice.
            demand = self.get_demand(for_update=True)
            self.validate_status(demand)
            self.perform_action(demand, request, serializer.validated_data)
            transaction.on_commit(ranking.invalidate_feed_cache)
        return Response(
            AdminDemandDetailSerializer(demand, context={"request": request}).data,
            status=status.HTTP_200_OK,
        )

    def perform_action(self, demand, request, data):
        raise NotImplementedError


class AdminDemandApproveView(_BaseAdminDemandActionView):
    allowed_statuses = ["pending_review", "revision_requested", "flagged"]
    target_status = "approved"

    def perform_action(self, demand, request, data):
        from_status = demand.moderation_status
        demand.moderation_status = self.target_status
        demand.reviewed_by = request.user
        demand.reviewed_at = timezone.now()
        demand.moderation_note = data.get("note", "")
        demand.save(update_fields=["moderation_status", "reviewed_by", "reviewed_at", "moderation_note", "updated_at"])
        DemandModerationAction.objects.create(
            buyer_request=demand, action=self.target_status,
            from_status=from_status, to_status=self.target_status,
            note=data.get("note", ""), performed_by=request.user,
        )
        Notification.objects.create(
            recipient=demand.buyer,
            type=Notification.Type.DEMAND_APPROVED,
            title="Demand Approved",
            message=data.get("note", "") or "Your demand has been approved and is now public.",
            reference_id=demand.id,
        )


class AdminDemandRejectView(_BaseAdminDemandActionView):
    allowed_statuses = ["pending_review", "revision_requested", "flagged"]
    target_status = "rejected"

    def perform_action(self, demand, request, data):
        from_status = demand.moderation_status
        demand.moderation_status = self.target_status
        demand.is_public = False
        demand.reviewed_by = request.user
        demand.reviewed_at = timezone.now()
        demand.moderation_note = data.get("note", "")
        demand.save(update_fields=["moderation_status", "is_public", "reviewed_by", "reviewed_at", "moderation_note", "updated_at"])
        DemandModerationAction.objects.create(
            buyer_request=demand, action=self.target_status,
            from_status=from_status, to_status=self.target_status,
            note=data.get("note", ""), performed_by=request.user,
        )
        Notification.objects.create(
            recipient=demand.buyer,
            type=Notification.Type.DEMAND_REJECTED,
            title="Demand Rejected",
            message=data.get("note", "") or "Your demand has been rejected.",
            reference_id=demand.id,
        )


class AdminDemandRequestRevisionView(_BaseAdminDemandActionView):
    allowed_statuses = ["pending_review", "flagged"]
    target_status = "revision_requested"

    def perform_action(self, demand, request, data):
        from_status = demand.moderation_status
        demand.moderation_status = self.target_status
        demand.reviewed_by = request.user
        demand.reviewed_at = timezone.now()
        demand.moderation_note = data.get("note", "")
        demand.save(update_fields=["moderation_status", "reviewed_by", "reviewed_at", "moderation_note", "updated_at"])
        DemandModerationAction.objects.create(
            buyer_request=demand, action=self.target_status,
            from_status=from_status, to_status=self.target_status,
            note=data.get("note", ""), performed_by=request.user,
        )
        Notification.objects.create(
            recipient=demand.buyer,
            type=Notification.Type.DEMAND_REVISION_REQUESTED,
            title="Revision Requested",
            message=data.get("note", "") or f"Your demand \"{demand.title}\" needs revision.",
            reference_id=demand.id,
        )


class AdminDemandFlagView(_BaseAdminDemandActionView):
    allowed_statuses = ["pending_review", "approved", "revision_requested"]
    target_status = "flagged"

    def perform_action(self, demand, request, data):
        from_status = demand.moderation_status
        demand.moderation_status = self.target_status
        demand.reviewed_by = request.user
        demand.reviewed_at = timezone.now()
        demand.moderation_note = data.get("note", "")
        demand.save(update_fields=["moderation_status", "reviewed_by", "reviewed_at", "moderation_note", "updated_at"])
        DemandModerationAction.objects.create(
            buyer_request=demand, action=self.target_status,
            from_status=from_status, to_status=self.target_status,
            note=data.get("note", ""), performed_by=request.user,
        )
        Notification.objects.create(
            recipient=demand.buyer,
            type=Notification.Type.DEMAND_FLAGGED,
            title="Demand Flagged",
            message=data.get("note", "") or "Your demand has been flagged for review.",
            reference_id=demand.id,
        )


class AdminDemandHideView(_BaseAdminDemandActionView):
    allowed_statuses = ["pending_review", "approved", "revision_requested", "flagged"]
    target_status = "hidden"

    def perform_action(self, demand, request, data):
        from_status = demand.moderation_status
        demand.moderation_status = self.target_status
        demand.is_public = False
        demand.reviewed_by = request.user
        demand.reviewed_at = timezone.now()
        demand.moderation_note = data.get("note", "")
        demand.save(update_fields=["moderation_status", "is_public", "reviewed_by", "reviewed_at", "moderation_note", "updated_at"])
        DemandModerationAction.objects.create(
            buyer_request=demand, action=self.target_status,
            from_status=from_status, to_status=self.target_status,
            note=data.get("note", ""), performed_by=request.user,
        )
        Notification.objects.create(
            recipient=demand.buyer,
            type=Notification.Type.DEMAND_HIDDEN,
            title="Demand Hidden",
            message=data.get("note", "") or "Your demand has been hidden.",
            reference_id=demand.id,
        )


class AdminDemandBulkActionView(generics.GenericAPIView):
    permission_classes = (HasStaffPermission,)
    required_staff_permission = "manage_demands"
    serializer_class = BulkModerationSerializer

    def post(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        demand_ids = data["demand_ids"]
        action = data["action"]
        note = data.get("note", "")

        target_status_map = {
            "approve": "approved",
            "reject": "rejected",
            "request_revision": "revision_requested",
            "flag": "flagged",
            "hide": "hidden",
        }

        target_status = target_status_map.get(action)
        if not target_status:
            raise ValidationError({"detail": f"Unknown action: {action}"})

        notif_type_map = {
            "approved": Notification.Type.DEMAND_APPROVED,
            "rejected": Notification.Type.DEMAND_REJECTED,
            "request_revision": Notification.Type.DEMAND_REVISION_REQUESTED,
            "flag": Notification.Type.DEMAND_FLAGGED,
            "hide": Notification.Type.DEMAND_HIDDEN,
        }
        notif_title_map = {
            "approved": "Demand Approved",
            "rejected": "Demand Rejected",
            "request_revision": "Revision Requested",
            "flag": "Demand Flagged",
            "hide": "Demand Hidden",
        }
        notif_msg_map = {
            "approved": "Your demand has been approved and is now public.",
            "rejected": "Your demand has been rejected.",
            "request_revision": "Your demand needs revision.",
            "flag": "Your demand has been flagged for review.",
            "hide": "Your demand has been hidden.",
        }

        demands = BuyerRequest.objects.filter(pk__in=demand_ids)
        updated = 0

        with transaction.atomic():
            for demand in demands:
                from_status = demand.moderation_status
                demand.moderation_status = target_status
                demand.reviewed_by = request.user
                demand.reviewed_at = timezone.now()
                demand.moderation_note = note
                if target_status in ("rejected", "hidden"):
                    demand.is_public = False
                demand.save(update_fields=["moderation_status", "is_public", "reviewed_by", "reviewed_at", "moderation_note", "updated_at"])
                DemandModerationAction.objects.create(
                    buyer_request=demand, action=target_status,
                    from_status=from_status, to_status=target_status,
                    note=note, performed_by=request.user,
                )
                Notification.objects.create(
                    recipient=demand.buyer,
                    type=notif_type_map[action],
                    title=notif_title_map[action],
                    message=note or notif_msg_map[action],
                    reference_id=demand.id,
                )
                updated += 1

            if updated:
                transaction.on_commit(ranking.invalidate_feed_cache)

        return Response({"updated": updated, "total": len(demand_ids)}, status=status.HTTP_200_OK)


class AdminDemandExportView(AdminExportMixin, views.APIView):
    permission_classes = (HasStaffPermission,)
    required_staff_permission = "view_demands"
    export_model = BuyerRequest
    export_fields = ["id", "title", "buyer__email", "budget", "quantity", "status", "moderation_status", "is_public", "created_at"]
    export_headers = ["ID", "Title", "Buyer Email", "Budget", "Quantity", "Status", "Moderation", "Public", "Created"]
    export_filename = "demands"

    def filter_export_queryset(self, qs, request):
        search = request.query_params.get("search", "").strip()
        if search:
            qs = qs.filter(
                Q(title__icontains=search) |
                Q(buyer__email__icontains=search)
            )
        moderation = request.query_params.get("moderation_status", "").strip()
        if moderation:
            qs = qs.filter(moderation_status=moderation)
        demand_status = request.query_params.get("status", "").strip()
        if demand_status:
            qs = qs.filter(status=demand_status)
        return qs.order_by("-created_at")
