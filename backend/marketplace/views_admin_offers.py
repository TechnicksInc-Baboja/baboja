from django.db import transaction
from django.db.models import Count, Q
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import generics, status, views
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response

from common.export_mixin import AdminExportMixin

from .models import Offer, OfferModerationAction
from accounts.permissions import HasStaffPermission
from .serializers import (
    AdminOfferActionSerializer,
    AdminOfferDetailSerializer,
    AdminOfferListSerializer,
    BulkOfferModerationSerializer,
)


class AdminOfferView(generics.ListAPIView):
    serializer_class = AdminOfferListSerializer
    permission_classes = (HasStaffPermission,)
    required_staff_permission = "view_offers"

    def get_queryset(self):
        qs = Offer.objects.select_related("seller", "buyer_request").all().order_by("-created_at")

        search = self.request.query_params.get("search", "").strip()
        if search:
            qs = qs.filter(
                Q(seller__email__icontains=search) |
                Q(seller__first_name__icontains=search) |
                Q(seller__last_name__icontains=search) |
                Q(buyer_request__title__icontains=search)
            )

        moderation_status = self.request.query_params.get("moderation_status", "").strip()
        if moderation_status:
            qs = qs.filter(moderation_status=moderation_status)

        offer_status = self.request.query_params.get("status", "").strip()
        if offer_status:
            qs = qs.filter(status=offer_status)

        return qs


class AdminOfferDetailView(generics.RetrieveAPIView):
    queryset = Offer.objects.select_related(
        "seller", "buyer_request", "reviewed_by"
    ).prefetch_related("moderation_actions")
    serializer_class = AdminOfferDetailSerializer
    permission_classes = (HasStaffPermission,)
    required_staff_permission = "view_offers"


class AdminOfferAnalyticsView(generics.GenericAPIView):
    permission_classes = (HasStaffPermission,)
    required_staff_permission = "view_offers"

    def get(self, request, *args, **kwargs):
        total = Offer.objects.count()
        moderation_counts = (
            Offer.objects.values("moderation_status")
            .annotate(count=Count("id"))
            .order_by("moderation_status")
        )
        status_counts = (
            Offer.objects.values("status")
            .annotate(count=Count("id"))
            .order_by("status")
        )

        return Response({
            "total_offers": total,
            "moderation_distribution": {m["moderation_status"]: m["count"] for m in moderation_counts},
            "status_distribution": {s["status"]: s["count"] for s in status_counts},
        })


class _BaseAdminOfferActionView(generics.GenericAPIView):
    permission_classes = (HasStaffPermission,)
    required_staff_permission = "manage_offers"
    serializer_class = AdminOfferActionSerializer
    allowed_statuses = []
    target_status = None

    def get_offer(self):
        return get_object_or_404(
            Offer.objects.select_related("seller"),
            pk=self.kwargs["pk"],
        )

    def validate_status(self, offer):
        if offer.moderation_status not in self.allowed_statuses:
            raise ValidationError({
                "detail": f"Offer moderation status '{offer.moderation_status}' does not allow this action."
            })

    def post(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        offer = self.get_offer()
        self.validate_status(offer)
        with transaction.atomic():
            result = self.perform_action(offer, request, serializer.validated_data)
        return Response(
            AdminOfferDetailSerializer(offer, context={"request": request}).data,
            status=status.HTTP_200_OK,
        )

    def perform_action(self, offer, request, data):
        raise NotImplementedError


class AdminOfferApproveView(_BaseAdminOfferActionView):
    allowed_statuses = ["pending_review", "flagged"]
    target_status = "approved"

    def perform_action(self, offer, request, data):
        from_status = offer.moderation_status
        offer.moderation_status = self.target_status
        offer.reviewed_by = request.user
        offer.reviewed_at = timezone.now()
        offer.moderation_note = data.get("note", "")
        offer.save(update_fields=["moderation_status", "reviewed_by", "reviewed_at", "moderation_note", "updated_at"])
        OfferModerationAction.objects.create(
            offer=offer, action=self.target_status,
            from_status=from_status, to_status=self.target_status,
            note=data.get("note", ""), performed_by=request.user,
        )


class AdminOfferRejectView(_BaseAdminOfferActionView):
    allowed_statuses = ["pending_review", "flagged"]
    target_status = "rejected"

    def perform_action(self, offer, request, data):
        from_status = offer.moderation_status
        offer.moderation_status = self.target_status
        offer.reviewed_by = request.user
        offer.reviewed_at = timezone.now()
        offer.moderation_note = data.get("note", "")
        offer.save(update_fields=["moderation_status", "reviewed_by", "reviewed_at", "moderation_note", "updated_at"])
        OfferModerationAction.objects.create(
            offer=offer, action=self.target_status,
            from_status=from_status, to_status=self.target_status,
            note=data.get("note", ""), performed_by=request.user,
        )


class AdminOfferFlagView(_BaseAdminOfferActionView):
    allowed_statuses = ["pending_review", "approved"]
    target_status = "flagged"

    def perform_action(self, offer, request, data):
        from_status = offer.moderation_status
        offer.moderation_status = self.target_status
        offer.reviewed_by = request.user
        offer.reviewed_at = timezone.now()
        offer.moderation_note = data.get("note", "")
        offer.save(update_fields=["moderation_status", "reviewed_by", "reviewed_at", "moderation_note", "updated_at"])
        OfferModerationAction.objects.create(
            offer=offer, action=self.target_status,
            from_status=from_status, to_status=self.target_status,
            note=data.get("note", ""), performed_by=request.user,
        )


class AdminOfferEscalateView(_BaseAdminOfferActionView):
    allowed_statuses = ["pending_review", "flagged"]
    target_status = "escalated"

    def perform_action(self, offer, request, data):
        from_status = offer.moderation_status
        offer.moderation_status = self.target_status
        offer.reviewed_by = request.user
        offer.reviewed_at = timezone.now()
        offer.moderation_note = data.get("note", "")
        offer.save(update_fields=["moderation_status", "reviewed_by", "reviewed_at", "moderation_note", "updated_at"])
        OfferModerationAction.objects.create(
            offer=offer, action=self.target_status,
            from_status=from_status, to_status=self.target_status,
            note=data.get("note", ""), performed_by=request.user,
        )


class AdminOfferBulkActionView(generics.GenericAPIView):
    permission_classes = (HasStaffPermission,)
    required_staff_permission = "manage_offers"
    serializer_class = BulkOfferModerationSerializer

    def post(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        offer_ids = data["offer_ids"]
        action = data["action"]
        note = data.get("note", "")

        target_status_map = {
            "approve": "approved",
            "reject": "rejected",
            "flag": "flagged",
            "escalate": "escalated",
        }

        target_status = target_status_map.get(action)
        if not target_status:
            raise ValidationError({"detail": f"Unknown action: {action}"})

        offers = Offer.objects.filter(pk__in=offer_ids)
        updated = 0

        with transaction.atomic():
            for offer in offers:
                from_status = offer.moderation_status
                offer.moderation_status = target_status
                offer.reviewed_by = request.user
                offer.reviewed_at = timezone.now()
                offer.moderation_note = note
                offer.save(update_fields=["moderation_status", "reviewed_by", "reviewed_at", "moderation_note", "updated_at"])
                OfferModerationAction.objects.create(
                    offer=offer, action=target_status,
                    from_status=from_status, to_status=target_status,
                    note=note, performed_by=request.user,
                )
                updated += 1

        return Response({"updated": updated, "total": len(offer_ids)}, status=status.HTTP_200_OK)


class AdminOfferExportView(AdminExportMixin, views.APIView):
    permission_classes = (HasStaffPermission,)
    required_staff_permission = "view_offers"
    export_model = Offer
    export_fields = ["id", "buyer_request__title", "seller__email", "offered_price", "delivery_days", "status", "moderation_status", "created_at"]
    export_headers = ["ID", "Demand Title", "Seller Email", "Price", "Delivery Days", "Status", "Moderation", "Created"]
    export_filename = "offers"

    def filter_export_queryset(self, qs, request):
        search = request.query_params.get("search", "").strip()
        if search:
            qs = qs.filter(
                Q(seller__email__icontains=search) |
                Q(buyer_request__title__icontains=search)
            )
        moderation = request.query_params.get("moderation_status", "").strip()
        if moderation:
            qs = qs.filter(moderation_status=moderation)
        status_filter = request.query_params.get("status", "").strip()
        if status_filter:
            qs = qs.filter(status=status_filter)
        return qs.order_by("-created_at")
