from datetime import timedelta
from decimal import Decimal

from django.core.cache import cache
from django.db import transaction
from django.db.models import Avg, Count, F, Q, Sum
from django.db.models.functions import Lower, TruncMonth
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import generics, permissions, status
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.filters import OrderingFilter
from rest_framework.parsers import FormParser, MultiPartParser
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from accounts.models import BuyerProfile, SellerProfile
from accounts.permissions import has_staff_permission
from messaging.models import Conversation
from transactions.models import EscrowLedger, Transaction, Wallet
from transactions.serializers import EscrowLedgerSerializer

from .models import (
    BuyerRequest,
    BuyerRequestImage,
    BuyerReview,
    Category,
    CategoryAttribute,
    Escrow,
    EscrowAuditLog,
    EscrowStatus,
    Notification,
    Offer,
    OfferAttachment,
    Order,
    OrderStatus,
    OrderTimelineEvent,
    ReviewReport,
    SellerReport,
    SellerReview,
)
from .category_tree import get_visible_active_category_ids
from .serializers import (
    BuyerPublicProfileSerializer,
    BuyerReviewListSerializer,
    BuyerReviewSerializer,
    BuyerRequestImageSerializer,
    BuyerRequestSerializer,
    CategoryAttributeSerializer,
    CategorySerializer,
    ReviewReportSerializer,
    SellerPublicProfileSerializer,
    SellerReportSerializer,
    SellerReviewSerializer,
    SellerReviewListSerializer,
    EscrowAuditLogSerializer,
    EscrowSerializer,
    NotificationSerializer,
    OfferAttachmentSerializer,
    OfferSerializer,
    OrderSerializer,
    OrderWriteSerializer,
)
from .signals import queue_notification_pushes
# Escrow money helpers are shared with the admin and dispute flows.
from .escrow import (  # noqa: F401 — create_audit_log/create_ledger_entry are re-exported
    create_audit_log,
    create_ledger_entry,
    ensure_wallet,
    get_commission_fee,
    get_platform_wallet,
    net_after_commission,
    notify,
    refund_to_buyer,
    release_to_seller,
)


# ── Escrow money helpers live in marketplace.escrow (shared with the
#    admin escrow and dispute flows). The imports above are re-exported
#    for backwards compatibility (management commands / disputes app).
from accounts.permissions import HasStaffPermission

from .permissions import BUYER_REQUEST_CREATE_ERROR, IsBuyerOrReadOnly, can_create_buyer_requests
from .rounds import (
    MAX_OFFERS_PER_SELLER,
    MAX_SELLERS_PER_ROUND,
    pending_offer_count,
    seller_attempt_count,
    update_marketplace_round_state,
)


# ── Helper functions ────────────────────────────────────────────────
# create_audit_log and create_ledger_entry now live in marketplace.escrow
# (imported above) so that the client, admin and dispute flows share the
# exact same money movement code.


class CategoryListCreateView(generics.ListCreateAPIView):
    queryset = Category.objects.all()
    serializer_class = CategorySerializer
    pagination_class = None
    required_staff_permission = "manage_demands"

    def get_permissions(self):
        if self.request.method == "GET":
            return [permissions.AllowAny()]
        return [permissions.IsAuthenticated(), HasStaffPermission()]

    def get_queryset(self):
        qs = Category.objects.select_related(
            "parent__parent__parent__parent"
        ).prefetch_related("attributes")
        can_manage = HasStaffPermission().has_permission(self.request, self)
        if self.request.method == "GET" and not can_manage:
            qs = qs.filter(pk__in=get_visible_active_category_ids())
        parent_id = self.request.query_params.get("parent_id")
        if parent_id == "null":
            qs = qs.filter(parent__isnull=True)
        elif parent_id is not None:
            if not parent_id.isdecimal():
                raise ValidationError({"parent_id": "Provide a category ID or 'null' for root categories."})
            qs = qs.filter(parent_id=int(parent_id))
        return qs.order_by(Lower("name").asc(), "id")


class CategoryDetailView(generics.RetrieveUpdateDestroyAPIView):
    queryset = Category.objects.all()
    serializer_class = CategorySerializer
    lookup_field = "slug"
    required_staff_permission = "manage_demands"

    def get_permissions(self):
        if self.request.method == "GET":
            return [permissions.AllowAny()]
        return [permissions.IsAuthenticated(), HasStaffPermission()]

    def perform_destroy(self, instance):
        if instance.has_marketplace_references():
            instance.is_active = False
            instance.save(update_fields=("is_active", "updated_at"))
            return
        if instance.children.exists():
            raise ValidationError("Move or deactivate child categories before deleting this category.")
        instance.delete()


class CategoryAttributeListCreateView(generics.ListCreateAPIView):
    serializer_class = CategoryAttributeSerializer
    pagination_class = None
    required_staff_permission = "manage_demands"

    def get_permissions(self):
        if self.request.method == "GET":
            return [permissions.AllowAny()]
        return [permissions.IsAuthenticated(), HasStaffPermission()]

    def get_category(self):
        return get_object_or_404(Category, slug=self.kwargs["slug"])

    def get_queryset(self):
        queryset = CategoryAttribute.objects.filter(category__slug=self.kwargs["slug"])
        if not HasStaffPermission().has_permission(self.request, self):
            queryset = queryset.filter(is_active=True, category__is_active=True)
        return queryset

    def perform_create(self, serializer):
        serializer.save(category=self.get_category())


class CategoryAttributeDetailView(generics.RetrieveUpdateDestroyAPIView):
    serializer_class = CategoryAttributeSerializer
    required_staff_permission = "manage_demands"

    def get_permissions(self):
        if self.request.method == "GET":
            return [permissions.AllowAny()]
        return [permissions.IsAuthenticated(), HasStaffPermission()]

    def get_queryset(self):
        queryset = CategoryAttribute.objects.filter(category__slug=self.kwargs["slug"])
        if self.request.method == "GET":
            queryset = queryset.filter(is_active=True, category__is_active=True)
        return queryset

    def perform_destroy(self, instance):
        instance.is_active = False
        instance.save(update_fields=("is_active", "updated_at"))


class BuyerRequestListCreateView(generics.ListCreateAPIView):
    serializer_class = BuyerRequestSerializer
    # Public read access; non-buyers without demand-management permission are
    # blocked before validation, not only when saving the object.
    permission_classes = (IsBuyerOrReadOnly,)
    filter_backends = (OrderingFilter,)
    # `updated_at` lets the public feed surface demands that were just approved
    # by moderation: approval bumps `updated_at`, not `created_at`, so ordering
    # by `-created_at` hides older demands that become public later.
    ordering_fields = ("created_at", "updated_at", "budget", "offer_count")
    ordering = ("-created_at",)

    def get_queryset(self):
        user = self.request.user
        active_statuses = (Offer.Status.PENDING, Offer.Status.ACCEPTED)
        qs = BuyerRequest.objects.select_related("buyer", "category").prefetch_related("images").annotate(
            offer_count=Count("offers", filter=Q(**{"offers__status__in": active_statuses})),
            current_round_pending_count=Count(
                "offers",
                filter=Q(offers__status=Offer.Status.PENDING, offers__marketplace_round=F("marketplace_round")),
                distinct=True,
            ),
            accepted_offer_count=Count("offers", filter=Q(offers__status=Offer.Status.ACCEPTED)),
        )

        if self.request.query_params.get("my_offers") and user.is_authenticated:
            return qs.filter(offers__seller=user).distinct()

        if self.request.query_params.get("buyer") == "me" and user.is_authenticated:
            return qs.filter(buyer=user)

        # Public marketplace feed: only demands that moderation approved AND
        # that the matching engine can actually accept offers on. Otherwise a
        # seller sees an "open" demand but every offer is rejected with
        # "no longer accepting offers" (see eligibility.assert_seller_can_offer).
        return qs.filter(
            status=BuyerRequest.Status.OPEN,
            is_public=True,
            moderation_status=BuyerRequest.ModerationStatus.APPROVED,
        )

    def perform_create(self, serializer):
        if not can_create_buyer_requests(self.request.user):
            raise PermissionDenied(BUYER_REQUEST_CREATE_ERROR)
        serializer.save(buyer=self.request.user)


class BuyerRequestDetailView(generics.RetrieveUpdateDestroyAPIView):
    serializer_class = BuyerRequestSerializer
    permission_classes = (permissions.IsAuthenticatedOrReadOnly,)

    def get_queryset(self):
        active_statuses = (Offer.Status.PENDING, Offer.Status.ACCEPTED)
        queryset = BuyerRequest.objects.select_related("buyer", "category").prefetch_related("images").annotate(
            offer_count=Count("offers", filter=Q(**{"offers__status__in": active_statuses})),
            current_round_pending_count=Count(
                "offers",
                filter=Q(offers__status=Offer.Status.PENDING, offers__marketplace_round=F("marketplace_round")),
                distinct=True,
            ),
            accepted_offer_count=Count("offers", filter=Q(offers__status=Offer.Status.ACCEPTED)),
        )
        user = self.request.user
        if user.is_authenticated:
            if has_staff_permission(user, "view_demands"):
                return queryset
            return queryset.filter(
                Q(is_public=True, status=BuyerRequest.Status.OPEN,
                  moderation_status=BuyerRequest.ModerationStatus.APPROVED)
                | Q(buyer=user)
                | Q(offers__seller=user)
            ).distinct()
        return queryset.filter(
            is_public=True,
            status=BuyerRequest.Status.OPEN,
            moderation_status=BuyerRequest.ModerationStatus.APPROVED,
        )

    def retrieve(self, request, *args, **kwargs):
        instance = self.get_object()
        if request.user != instance.buyer:
            # Deduplicate in the shared cache instead of the session. Session
            # bookkeeping turned every anonymous detail view into a DB write
            # and grew a per-session list without bound.
            forwarded = request.META.get("HTTP_X_FORWARDED_FOR", "")
            ip = forwarded.split(",")[0].strip() or request.META.get("REMOTE_ADDR", "")
            view_key = f"br_view:{instance.pk}:{ip or 'anon'}"
            if cache.add(view_key, 1, 60 * 60 * 24):
                BuyerRequest.objects.filter(pk=instance.pk).update(
                    total_views=F("total_views") + 1
                )
                instance.total_views += 1
                # Discovery signal only: daily-deduped like the view counter,
                # and it never feeds matching eligibility.
                from discovery.models import DemandInteraction
                from discovery.scoring import record_interaction

                record_interaction(
                    instance, DemandInteraction.Kind.DETAIL_VIEW, request=request
                )
        serializer = self.get_serializer(instance)
        return Response(serializer.data)

    def update(self, request, *args, **kwargs):
        buyer_request = self.get_object()
        if buyer_request.buyer != request.user:
            raise PermissionDenied("Only the owner can update this buyer request.")
        if buyer_request.status != BuyerRequest.Status.OPEN:
            raise ValidationError({"status": "Only open buyer requests can be updated."})
        return super().update(request, *args, **kwargs)

    def destroy(self, request, *args, **kwargs):
        buyer_request = self.get_object()
        if buyer_request.buyer != request.user:
            raise PermissionDenied("Only the owner can delete this buyer request.")
        if buyer_request.status != BuyerRequest.Status.OPEN:
            raise ValidationError({"detail": "Only open buyer requests can be deleted."})
        if buyer_request.offers.exists():
            raise ValidationError({"detail": "Cannot delete a request that has received offers."})
        return super().destroy(request, *args, **kwargs)


class BuyerRequestAIRequirementsView(APIView):
    """Buyer confirmation for AI-interpreted requirement suggestions.

    POST body (optional): {"fields": ["quantity", "subcategory", ...]}
    Without `fields`, the action applies to ALL pending suggestions.
    Only the demand's owner (buyer) may act on it — other users get 404.
    """
    permission_classes = (permissions.IsAuthenticated,)

    def post(self, request, pk, action):
        from apps.matching_engine.services import demand_intelligence

        if action not in ("accept", "reject"):
            raise ValidationError({"detail": "Unknown ai-requirements action."})

        buyer_request = get_object_or_404(BuyerRequest, pk=pk, buyer=request.user)

        if buyer_request.ai_interpretation != BuyerRequest.AIInterpretation.PENDING_CONFIRMATION:
            return Response(
                {"detail": "This request has no AI suggestions awaiting confirmation.",
                 "ai_interpretation": buyer_request.ai_interpretation},
                status=status.HTTP_400_BAD_REQUEST,
            )

        requested_fields = request.data.get("fields")
        if requested_fields is not None and not isinstance(requested_fields, list):
            raise ValidationError({"fields": "Must be a list of field names."})

        if action == "accept":
            req, handled = demand_intelligence.accept_pending_requirements(
                request.user, pk, fields=requested_fields,
            )
        else:
            req, handled = demand_intelligence.reject_pending_requirements(
                request.user, pk, fields=requested_fields,
            )

        if req is None:
            return Response({"detail": "Not found."}, status=status.HTTP_404_NOT_FOUND)

        return Response(BuyerRequestSerializer(req, context={"request": request}).data)


class BuyerRequestImageCreateView(generics.CreateAPIView):
    serializer_class = BuyerRequestImageSerializer
    permission_classes = (permissions.IsAuthenticated,)
    parser_classes = (MultiPartParser, FormParser)

    def perform_create(self, serializer):
        buyer_request = get_object_or_404(BuyerRequest, pk=self.kwargs["pk"])
        if buyer_request.buyer != self.request.user:
            raise PermissionDenied("Only the buyer request owner can upload images.")
        if buyer_request.status != BuyerRequest.Status.OPEN:
            raise ValidationError({"detail": "Only open buyer requests can receive images."})
        serializer.save(buyer_request=buyer_request)


class BuyerRequestImageDeleteView(generics.DestroyAPIView):
    serializer_class = BuyerRequestImageSerializer
    permission_classes = (permissions.IsAuthenticated,)

    def get_queryset(self):
        return BuyerRequestImage.objects.select_related("buyer_request", "buyer_request__buyer")

    def destroy(self, request, *args, **kwargs):
        image = self.get_object()
        if image.buyer_request.buyer != request.user:
            raise PermissionDenied("Only the buyer request owner can delete images.")
        return super().destroy(request, *args, **kwargs)


class BuyerRequestOfferListCreateView(generics.ListCreateAPIView):
    serializer_class = OfferSerializer
    permission_classes = (permissions.IsAuthenticated,)
    throttle_scope = "offer_create"

    def get_throttles(self):
        # Only submissions are throttled; browsing offers stays unthrottled.
        if self.request.method == "POST":
            return [ScopedRateThrottle()]
        return super().get_throttles()

    def get_buyer_request(self):
        user = self.request.user
        qs = BuyerRequest.objects.select_related("buyer", "category")
        if user.is_authenticated:
            if has_staff_permission(user, "view_offers"):
                pass
            else:
                qs = qs.filter(Q(is_public=True) | Q(buyer=user) | Q(offers__seller=user)).distinct()
        else:
            qs = qs.filter(is_public=True)
        return get_object_or_404(qs, pk=self.kwargs["pk"])

    def get_queryset(self):
        buyer_request = self.get_buyer_request()
        user = self.request.user
        qs = (
            Offer.objects.filter(buyer_request=buyer_request)
            .select_related("buyer_request", "buyer_request__buyer", "seller", "seller__seller_profile")
            .prefetch_related("attachments")
            # Serialized per row by OfferSerializer.get_seller_profile; annotate
            # so listing N offers does not run N review-count/avg queries.
            .annotate(
                seller_review_count=Count("seller__reviews_received"),
                seller_review_avg=Avg("seller__reviews_received__rating"),
            )
        )
        if buyer_request.buyer == user:
            return qs.exclude(status=Offer.Status.WITHDRAWN)
        return qs.filter(seller=user)

    def perform_create(self, serializer):
        buyer_request = self.get_buyer_request()
        user = self.request.user
        if not user.is_seller:
            raise PermissionDenied("Only seller accounts can submit offers.")
        if buyer_request.buyer == user:
            raise PermissionDenied("Sellers cannot offer on their own buyer requests.")

        from apps.matching_engine.services.eligibility import assert_seller_can_offer
        from transactions.utils import ensure_contact_access_for_relationship

        with transaction.atomic():
            buyer_request = BuyerRequest.objects.select_for_update().get(pk=buyer_request.pk)
            if buyer_request.status != BuyerRequest.Status.OPEN:
                raise ValidationError({"buyer_request": "Offers can only be submitted to open buyer requests."})
            if not buyer_request.is_public:
                raise ValidationError({"buyer_request": "This listing is currently in a private negotiation."})
            if Offer.objects.filter(
                buyer_request=buyer_request,
                seller=user,
                status=Offer.Status.PENDING,
            ).exists():
                raise ValidationError({"buyer_request": "You already have a pending offer for this request."})
            attempts = seller_attempt_count(buyer_request, user)
            if attempts >= MAX_OFFERS_PER_SELLER:
                raise ValidationError({
                    "buyer_request": f"You have exhausted your offer attempts (max {MAX_OFFERS_PER_SELLER}) for this request."
                })
            if pending_offer_count(buyer_request) >= MAX_SELLERS_PER_ROUND:
                raise ValidationError({
                    "buyer_request": "This demand already has five seller offers. No more offers can be submitted right now."
                })
            assert_seller_can_offer(user, buyer_request)

            access = ensure_contact_access_for_relationship(
                buyer_request.buyer, user, user,
            )
            if not access["has_access"]:
                raise ValidationError({
                    "wallet": access.get("error", "Please fund your wallet to contact buyers.")
                })
            serializer.save(
                buyer_request=buyer_request,
                seller=user,
                marketplace_round=buyer_request.marketplace_round,
            )
            update_marketplace_round_state(buyer_request)
            from discovery.models import DemandInteraction
            from discovery.scoring import record_interaction

            record_interaction(
                buyer_request, DemandInteraction.Kind.OFFER, request=self.request
            )
            Notification.objects.create(
                recipient=buyer_request.buyer, type=Notification.Type.OFFER_RECEIVED,
                title="New Offer",
                message=f"You received a new offer for '{buyer_request.title}'",
                reference_id=buyer_request.id,
            )
            Notification.objects.create(
                recipient=buyer_request.buyer, type=Notification.Type.MATCH_FOUND,
                title="Match Found!",
                message=f"A seller has matched your request '{buyer_request.title}'",
                reference_id=buyer_request.id,
            )


class ReturnToMarketplaceView(generics.GenericAPIView):
    serializer_class = BuyerRequestSerializer
    permission_classes = (permissions.IsAuthenticated,)

    def get_queryset(self):
        return BuyerRequest.objects.filter(buyer=self.request.user)

    def post(self, request, *args, **kwargs):
        from .rounds import maybe_return_to_marketplace, sync_marketplace_state

        with transaction.atomic():
            buyer_request = BuyerRequest.objects.select_for_update().get(pk=self.kwargs["pk"])
            if buyer_request.buyer != request.user:
                raise PermissionDenied("Only the buyer request owner can return it to the marketplace.")
            if buyer_request.status != BuyerRequest.Status.OPEN:
                raise ValidationError({"detail": "Only open requests can be returned to marketplace."})
            if not maybe_return_to_marketplace(buyer_request):
                raise ValidationError({
                    "detail": "A demand returns automatically only after five different sellers are rejected and no offer is accepted."
                })
            sync_marketplace_state(buyer_request)
        return Response(BuyerRequestSerializer(buyer_request, context=self.get_serializer_context()).data, status=status.HTTP_200_OK)


class OfferDetailView(generics.RetrieveUpdateAPIView):
    http_method_names = ["get", "patch", "head", "options"]
    serializer_class = OfferSerializer
    permission_classes = (permissions.IsAuthenticated,)

    def get_queryset(self):
        user = self.request.user
        return (
            Offer.objects.filter(Q(seller=user) | Q(buyer_request__buyer=user) | Q(procurement_request__buyer=user))
            .select_related("buyer_request", "buyer_request__buyer", "procurement_request__buyer", "seller")
            .prefetch_related("attachments")
        )

    def update(self, request, *args, **kwargs):
        offer = self.get_object()
        if offer.seller != request.user:
            raise PermissionDenied("Only the seller who submitted the offer can update it.")
        if offer.status != Offer.Status.PENDING:
            raise ValidationError({"status": "Only pending offers can be updated."})
        if offer.buyer_request and offer.buyer_request.status not in (BuyerRequest.Status.OPEN, BuyerRequest.Status.ACCEPTED):
            raise ValidationError({"buyer_request": "Offers can only be updated while the buyer request is accepting decisions."})
        if offer.procurement_request and offer.procurement_request.status != "open":
            raise ValidationError({"procurement_request": "Offers can only be updated while the procurement request is open."})
        return super().update(request, *args, **kwargs)


class OfferAcceptView(generics.GenericAPIView):
    serializer_class = OfferSerializer
    permission_classes = (permissions.IsAuthenticated,)

    def post(self, request, *args, **kwargs):
        with transaction.atomic():
            offer = get_object_or_404(
                Offer.objects.select_for_update().select_related("buyer_request", "buyer_request__buyer", "seller"),
                pk=self.kwargs["pk"],
            )
            if not offer.buyer_request:
                raise ValidationError({"detail": "Only buyer request offers can be accepted through this endpoint."})
            buyer_request = offer.buyer_request
            buyer_request = BuyerRequest.objects.select_for_update().get(pk=buyer_request.pk)
            if buyer_request.buyer != request.user:
                raise PermissionDenied("Only the buyer request owner can accept an offer.")
            if offer.status != Offer.Status.PENDING:
                raise ValidationError({"status": "Only pending offers can be accepted."})
            if buyer_request.status not in (BuyerRequest.Status.OPEN, BuyerRequest.Status.ACCEPTED):
                raise ValidationError({"buyer_request": "Offers can only be accepted while the buyer request is open or already has accepted offers."})
            offer.status = Offer.Status.ACCEPTED
            offer.save(update_fields=("status", "updated_at"))
            update_marketplace_round_state(buyer_request)
            order = Order.objects.create(
                buyer=buyer_request.buyer, seller=offer.seller, offer=offer, buyer_request=buyer_request,
                total_amount=offer.offered_price,
            )
            escrow = Escrow.objects.create(order=order, amount=offer.offered_price)
            escrow.status = EscrowStatus.VERIFICATION_PENDING
            escrow.verification_pending_at = timezone.now()
            escrow.save(update_fields=("status", "verification_pending_at", "updated_at"))
            create_audit_log(escrow, "Escrow created, verification phase started", EscrowStatus.PENDING, EscrowStatus.VERIFICATION_PENDING)
            conversation, _ = Conversation.objects.get_or_create(
                seller=offer.seller, buyer_request=buyer_request,
                defaults={"buyer": buyer_request.buyer, "order": order, "status": Conversation.Status.ACTIVE},
            )
            if conversation.order is None:
                conversation.order = order
                conversation.status = Conversation.Status.ACTIVE
                conversation.save(update_fields=("order", "status", "updated_at"))

        Notification.objects.create(
            recipient=offer.seller, type=Notification.Type.OFFER_ACCEPTED,
            title="Offer Accepted",
            message=f"Your offer for '{buyer_request.title}' has been accepted.",
            reference_id=order.id,
        )
        Notification.objects.create(
            recipient=buyer_request.buyer, type=Notification.Type.ESCROW_VERIFY_PENDING,
            title="Verification Required",
            message=f"Verification phase started for '{buyer_request.title}'. Please review and verify the transaction.",
            reference_id=order.id,
        )
        Notification.objects.create(
            recipient=offer.seller, type=Notification.Type.ESCROW_VERIFY_PENDING,
            title="Verification Required",
            message=f"Verification phase started for '{buyer_request.title}'. Please review and verify the transaction.",
            reference_id=order.id,
        )

        offer = (
            Offer.objects.select_related("buyer_request", "buyer_request__buyer", "seller")
            .prefetch_related("attachments").get(pk=offer.pk)
        )
        return Response(self.get_serializer(offer).data, status=status.HTTP_200_OK)


class OfferRejectView(generics.GenericAPIView):
    serializer_class = OfferSerializer
    permission_classes = (permissions.IsAuthenticated,)

    def post(self, request, *args, **kwargs):
        with transaction.atomic():
            offer = get_object_or_404(
                Offer.objects.select_for_update().select_related("buyer_request", "buyer_request__buyer", "seller"),
                pk=self.kwargs["pk"],
            )
            if not offer.buyer_request:
                raise ValidationError({"detail": "Only buyer request offers can be rejected through this endpoint."})
            buyer_request = BuyerRequest.objects.select_for_update().get(pk=offer.buyer_request_id)
            if buyer_request.buyer != request.user:
                raise PermissionDenied("Only the buyer request owner can reject an offer.")
            if offer.status != Offer.Status.PENDING:
                raise ValidationError({"status": "Only pending offers can be rejected."})

            offer.status = Offer.Status.REJECTED
            offer.save(update_fields=("status", "updated_at"))
            update_marketplace_round_state(buyer_request)

        Notification.objects.create(
            recipient=offer.seller, type=Notification.Type.OFFER_REJECTED,
            title="Offer Rejected",
            message=f"Your offer for '{offer.buyer_request.title}' has been rejected.",
            reference_id=offer.buyer_request.id,
        )
        return Response(self.get_serializer(offer).data, status=status.HTTP_200_OK)


class OfferWithdrawView(generics.GenericAPIView):
    serializer_class = OfferSerializer
    permission_classes = (permissions.IsAuthenticated,)

    def post(self, request, *args, **kwargs):
        with transaction.atomic():
            offer = get_object_or_404(
                Offer.objects.select_for_update().select_related("buyer_request", "buyer_request__buyer", "seller"),
                pk=self.kwargs["pk"],
            )
            if offer.seller != request.user:
                raise PermissionDenied("Only the seller who submitted the offer can withdraw it.")
            if offer.status != Offer.Status.PENDING:
                raise ValidationError({"status": "Only pending offers can be withdrawn."})

            buyer_request = None
            if offer.buyer_request_id:
                buyer_request = BuyerRequest.objects.select_for_update().get(pk=offer.buyer_request_id)
            offer.status = Offer.Status.WITHDRAWN
            offer.save(update_fields=("status", "updated_at"))
            if buyer_request:
                update_marketplace_round_state(buyer_request)

        return Response({
            "offer": self.get_serializer(offer).data,
            "buyer_request": BuyerRequestSerializer(buyer_request, context=self.get_serializer_context()).data if buyer_request else None,
        }, status=status.HTTP_200_OK)


class SellerReportCreateView(generics.CreateAPIView):
    serializer_class = SellerReportSerializer
    permission_classes = (permissions.IsAuthenticated,)
    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = "seller_report"

    def perform_create(self, serializer):
        offer = get_object_or_404(
            Offer.objects.select_related("buyer_request", "buyer_request__buyer", "seller"),
            pk=self.kwargs["pk"],
        )
        if not offer.buyer_request:
            raise ValidationError({"detail": "Only buyer request offers can be reported."})
        if offer.buyer_request.buyer != self.request.user:
            raise PermissionDenied("Only the buyer request owner can report an offer.")
        if offer.status != Offer.Status.REJECTED:
            raise ValidationError({"detail": "Only rejected offers can be reported."})
        serializer.save(reporter=self.request.user, seller=offer.seller, offer=offer)
        from django.utils import timezone as tz
        from datetime import timedelta
        report_count = SellerReport.objects.filter(seller=offer.seller).count()
        if report_count >= 5:
            offer.seller.suspended_until = tz.now() + timedelta(days=4)
            offer.seller.save(update_fields=["suspended_until"])


class OfferAttachmentCreateView(generics.CreateAPIView):
    serializer_class = OfferAttachmentSerializer
    permission_classes = (permissions.IsAuthenticated,)

    def perform_create(self, serializer):
        offer = get_object_or_404(Offer.objects.select_related("seller"), pk=self.kwargs["pk"])
        if offer.seller != self.request.user:
            raise PermissionDenied("Only the seller who submitted the offer can upload attachments.")
        if offer.status != Offer.Status.PENDING:
            raise ValidationError({"offer": "Attachments can only be added to pending offers."})
        serializer.save(offer=offer)


class OfferAttachmentDeleteView(generics.DestroyAPIView):
    serializer_class = OfferAttachmentSerializer
    permission_classes = (permissions.IsAuthenticated,)

    def get_queryset(self):
        return OfferAttachment.objects.select_related("offer", "offer__seller")

    def destroy(self, request, *args, **kwargs):
        attachment = self.get_object()
        if attachment.offer.seller != request.user:
            raise PermissionDenied("Only the seller who submitted the offer can delete attachments.")
        return super().destroy(request, *args, **kwargs)


class OfferListCreateView(generics.ListCreateAPIView):
    serializer_class = OfferSerializer
    permission_classes = (permissions.IsAuthenticated,)
    throttle_scope = "offer_create"

    def get_throttles(self):
        if self.request.method == "POST":
            return [ScopedRateThrottle()]
        return super().get_throttles()

    def get_queryset(self):
        qs = (
            Offer.objects.select_related("buyer_request", "seller", "seller__seller_profile")
            .prefetch_related("attachments")
            .annotate(
                seller_review_count=Count("seller__reviews_received"),
                seller_review_avg=Avg("seller__reviews_received__rating"),
            )
        )
        # `?role=buyer` returns the offers the viewer received on their own
        # requests, so the dashboard can load them in one call instead of one
        # request per buyer request.
        if self.request.query_params.get("role") == "buyer":
            # Same scope the mobile dashboard used when it fetched offers per
            # request: everything received, except on cancelled requests.
            return qs.filter(buyer_request__buyer=self.request.user).exclude(
                buyer_request__status="cancelled"
            )
        return qs.filter(seller=self.request.user)

    def perform_create(self, serializer):
        user = self.request.user
        if not user.is_seller:
            raise PermissionDenied("Only seller accounts can submit offers.")
        raise ValidationError({"detail": "Use /api/buyer-requests/{id}/offers/ or /api/procurement-requests/{id}/offers/ to submit offers."})


class OrderListView(generics.ListAPIView):
    serializer_class = OrderSerializer
    permission_classes = (permissions.IsAuthenticated,)

    def get_queryset(self):
        user = self.request.user
        return (
            Order.objects.filter(Q(buyer=user) | Q(seller=user))
            .select_related("buyer", "seller", "offer", "buyer_request", "escrow", "review", "buyer_review")
            .order_by("-created_at")
        )


class OrderDetailView(generics.RetrieveAPIView):
    serializer_class = OrderSerializer
    permission_classes = (permissions.IsAuthenticated,)

    def get_queryset(self):
        user = self.request.user
        return (
            Order.objects.filter(Q(buyer=user) | Q(seller=user))
            .select_related("buyer", "seller", "offer", "buyer_request", "escrow", "review", "buyer_review")
        )


class OrderUpdateView(generics.UpdateAPIView):
    http_method_names = ("patch",)
    serializer_class = OrderWriteSerializer
    permission_classes = (permissions.IsAuthenticated,)

    def get_queryset(self):
        return Order.objects.filter(buyer=self.request.user, status=OrderStatus.PENDING_PAYMENT)

    def perform_update(self, serializer):
        order = self.get_object()
        if order.status != OrderStatus.PENDING_PAYMENT:
            raise ValidationError({"status": "Shipping address can only be updated before escrow is funded."})
        serializer.save()


class OrderVerifyEscrowView(generics.GenericAPIView):
    permission_classes = (permissions.IsAuthenticated,)

    def post(self, request, *args, **kwargs):
        order = get_object_or_404(
            Order.objects.select_related("escrow", "buyer", "seller"),
            pk=self.kwargs["pk"],
        )
        user = request.user
        if user != order.buyer and user != order.seller:
            raise PermissionDenied("Only the buyer or seller can verify escrow.")

        with transaction.atomic():
            order = Order.objects.select_for_update().get(pk=order.pk)
            escrow = getattr(order, "escrow", None)
            if escrow is None:
                raise ValidationError({"detail": "No escrow found for this order."})
            escrow = Escrow.objects.select_for_update().get(pk=escrow.pk)
            if escrow.status != EscrowStatus.VERIFICATION_PENDING:
                raise ValidationError({"detail": "Escrow is not in verification phase."})

            from_status = escrow.status
            if user == order.buyer:
                if escrow.buyer_verified_at:
                    raise ValidationError({"detail": "Buyer has already verified."})
                escrow.buyer_verified_at = timezone.now()
                create_audit_log(escrow, "Buyer verified escrow", from_status, escrow.status, user)
                notify(
                    order.seller, Notification.Type.BUYER_VERIFIED,
                    title="Buyer Verified",
                    message=f"Buyer has verified the transaction for '{order.buyer_request.title}'.",
                    reference_id=order.id,
                )
            elif user == order.seller:
                if escrow.seller_verified_at:
                    raise ValidationError({"detail": "Seller has already verified."})
                escrow.seller_verified_at = timezone.now()
                create_audit_log(escrow, "Seller verified escrow", from_status, escrow.status, user)
                notify(
                    order.buyer, Notification.Type.SELLER_VERIFIED,
                    title="Seller Verified",
                    message=f"Seller has verified the transaction for '{order.buyer_request.title}'.",
                    reference_id=order.id,
                )

            if escrow.buyer_verified_at and escrow.seller_verified_at:
                escrow.status = EscrowStatus.VERIFIED
                create_audit_log(escrow, "Both parties verified, escrow ready for funding", from_status, EscrowStatus.VERIFIED, user)
                for recipient in (order.buyer, order.seller):
                    notify(
                        recipient, Notification.Type.ESCROW_VERIFIED,
                        title="Escrow Ready",
                        message=f"Both parties have verified. Escrow for '{order.buyer_request.title}' is ready to fund.",
                        reference_id=order.id,
                    )

            escrow.save(update_fields=("status", "buyer_verified_at", "seller_verified_at", "updated_at"))

        order = Order.objects.select_related("escrow", "buyer", "seller").get(pk=order.pk)
        return Response(OrderSerializer(order, context={"request": request}).data, status=status.HTTP_200_OK)


class OrderCancelEscrowView(generics.GenericAPIView):
    permission_classes = (permissions.IsAuthenticated,)

    def post(self, request, *args, **kwargs):
        order = get_object_or_404(
            Order.objects.select_related("escrow", "buyer", "seller"),
            pk=self.kwargs["pk"],
        )
        if order.buyer != request.user:
            raise PermissionDenied("Only the order buyer can cancel this escrow.")
        escrow = getattr(order, "escrow", None)
        if escrow is None:
            raise ValidationError({"detail": "No escrow found for this order."})
        if escrow.status not in (EscrowStatus.PENDING, EscrowStatus.VERIFICATION_PENDING):
            raise ValidationError({"detail": "Escrow can only be cancelled before verification is complete."})
        if escrow.buyer_verified_at:
            raise ValidationError({"detail": "You have already verified this transaction. Cancellation is no longer available. Open a dispute instead."})

        with transaction.atomic():
            order_locked = Order.objects.select_for_update().get(pk=order.pk)
            escrow = Escrow.objects.select_for_update().get(pk=escrow.pk)
            # Re-check under the lock so a concurrent verify/fund cannot slip in.
            if escrow.status not in (EscrowStatus.PENDING, EscrowStatus.VERIFICATION_PENDING):
                raise ValidationError({"detail": "Escrow can only be cancelled before verification is complete."})
            if escrow.buyer_verified_at:
                raise ValidationError({"detail": "You have already verified this transaction. Cancellation is no longer available. Open a dispute instead."})

            from_status = escrow.status
            escrow.status = EscrowStatus.CANCELLED
            escrow.cancelled_at = timezone.now()
            escrow.save(update_fields=("status", "cancelled_at", "updated_at"))
            order_locked.status = OrderStatus.CANCELLED
            order_locked.save(update_fields=("status", "updated_at"))
            create_audit_log(escrow, "Buyer cancelled escrow", from_status, EscrowStatus.CANCELLED, request.user)
            from .nonpayment import record_buyer_nonpayment_strike

            record_buyer_nonpayment_strike(
                escrow,
                reason="buyer_cancelled_before_verification",
            )

        notify(
            order.seller, Notification.Type.ESCROW_CANCELLED,
            title="Transaction Cancelled",
            message=f"The transaction '{order.buyer_request.title}' has been cancelled.",
            reference_id=order.id,
        )
        order = Order.objects.select_related("escrow", "buyer", "seller").get(pk=order.pk)
        return Response(OrderSerializer(order, context={"request": request}).data, status=status.HTTP_200_OK)


class OrderFundEscrowView(generics.GenericAPIView):
    permission_classes = (permissions.IsAuthenticated,)

    def post(self, request, *args, **kwargs):
        order = get_object_or_404(
            Order.objects.select_related("escrow", "buyer"),
            pk=self.kwargs["pk"], status=OrderStatus.PENDING_PAYMENT,
        )
        if order.buyer != request.user:
            raise PermissionDenied("Only the order buyer can fund this escrow.")
        # `escrow` is a reverse OneToOne: accessing it raises
        # RelatedObjectDoesNotExist when absent, so `getattr` is required.
        escrow = getattr(order, "escrow", None)
        if escrow is None:
            raise ValidationError({"detail": "No escrow found for this order."})
        if escrow.status != EscrowStatus.VERIFIED:
            raise ValidationError({"detail": "Escrow is not verified. Both parties must verify before funding."})
        wallet = get_object_or_404(Wallet, user=request.user)
        if wallet.status != Wallet.Status.ACTIVE:
            raise ValidationError({"detail": "Your wallet must be active to fund escrow."})
        if wallet.balance < escrow.amount:
            raise ValidationError({
                "detail": "Insufficient wallet balance.",
                "balance": str(wallet.balance),
                "required": str(escrow.amount),
                "shortfall": str(escrow.amount - wallet.balance),
            })

        with transaction.atomic():
            # Order-scoped operations consistently lock Order before Escrow
            # and wallet rows to avoid cross-flow lock cycles.
            order_locked = Order.objects.select_for_update().get(pk=order.pk)
            if order_locked.status != OrderStatus.PENDING_PAYMENT:
                raise ValidationError({"status": "Order is no longer awaiting payment."})
            escrow = Escrow.objects.select_for_update().get(pk=escrow.pk)
            if escrow.status != EscrowStatus.VERIFIED:
                raise ValidationError({"detail": "Escrow is not verified. Both parties must verify before funding."})
            wallet = Wallet.objects.select_for_update().get(pk=wallet.pk)
            if wallet.status != Wallet.Status.ACTIVE:
                raise ValidationError({"detail": "Your wallet must be active to fund escrow."})
            if wallet.balance < escrow.amount:
                raise ValidationError({
                    "detail": "Insufficient wallet balance.",
                    "balance": str(wallet.balance),
                    "required": str(escrow.amount),
                    "shortfall": str(escrow.amount - wallet.balance),
                })

            wallet.balance -= escrow.amount
            wallet.save(update_fields=("balance", "updated_at"))
            Transaction.objects.create(
                wallet=wallet, type=Transaction.Type.ESCROW_LOCK, amount=escrow.amount,
                reference=order.order_number, status=Transaction.Status.COMPLETED,
            )
            create_ledger_entry(escrow, "debit", "buyer", escrow.amount, wallet, f"Escrow funding for Order #{order.id}")
            escrow.status = EscrowStatus.FUNDED
            escrow.funded_at = timezone.now()
            escrow.save(update_fields=("status", "funded_at", "updated_at"))

            order_locked.status = OrderStatus.ESCROW_FUNDED
            order_locked.escrow_funded_at = timezone.now()
            order_locked.save(update_fields=("status", "escrow_funded_at", "updated_at"))
            create_audit_log(escrow, "Buyer funded escrow", EscrowStatus.VERIFIED, EscrowStatus.FUNDED, request.user)
            from .nonpayment import reset_buyer_nonpayment_strikes

            reset_buyer_nonpayment_strikes(order.buyer_id)

        notify(
            order.buyer, Notification.Type.ESCROW_FUNDED,
            title="Escrow Funded",
            message=f"₦{escrow.amount:,.2f} has been deducted from your wallet for '{order.buyer_request.title}'.",
            reference_id=order.id,
        )
        notify(
            order.seller, Notification.Type.ESCROW_FUNDED,
            title="Escrow Funded",
            message=f"₦{escrow.amount:,.2f} has been locked in escrow for '{order.buyer_request.title}'. Funds will be released once delivery is confirmed.",
            reference_id=order.id,
        )
        order = Order.objects.select_related("escrow", "buyer").get(pk=order.pk)
        return Response(OrderSerializer(order, context={"request": request}).data, status=status.HTTP_200_OK)


class OrderLockEscrowView(generics.GenericAPIView):
    permission_classes = (permissions.IsAuthenticated,)

    def post(self, request, *args, **kwargs):
        order = get_object_or_404(
            Order.objects.select_related("escrow"),
            pk=self.kwargs["pk"], status__in=[OrderStatus.PENDING_PAYMENT, OrderStatus.ESCROW_FUNDED],
        )
        if order.seller != request.user:
            raise PermissionDenied("Only the order seller can lock this escrow.")
        escrow = order.escrow
        if escrow.status != EscrowStatus.FUNDED:
            raise ValidationError({"detail": "Escrow is not funded."})
        with transaction.atomic():
            order_locked = Order.objects.select_for_update().get(pk=order.pk)
            if order_locked.status not in (
                OrderStatus.PENDING_PAYMENT, OrderStatus.ESCROW_FUNDED,
            ):
                raise ValidationError({"status": "Order is no longer ready to be locked."})
            escrow = Escrow.objects.select_for_update().get(pk=escrow.pk)
            if escrow.status != EscrowStatus.FUNDED:
                raise ValidationError({"detail": "Escrow is not funded."})
            from_status = escrow.status
            escrow.status = EscrowStatus.LOCKED
            escrow.locked_at = timezone.now()
            escrow.save(update_fields=("status", "locked_at", "updated_at"))
            order_locked.status = OrderStatus.PROCESSING
            order_locked.processing_started_at = timezone.now()
            order_locked.save(update_fields=("status", "processing_started_at", "updated_at"))
            create_audit_log(escrow, "Seller locked escrow", from_status, EscrowStatus.LOCKED, request.user)
        order = Order.objects.select_related("escrow").get(pk=order.pk)
        return Response(OrderSerializer(order, context={"request": request}).data, status=status.HTTP_200_OK)


def _validate_escrow_allows_fulfillment(escrow):
    if escrow and escrow.status in (EscrowStatus.DISPUTED, EscrowStatus.UNDER_REVIEW):
        raise ValidationError({
            "detail": "Order fulfillment is paused while its escrow is disputed or under review."
        })


class OrderShipView(generics.GenericAPIView):
    permission_classes = (permissions.IsAuthenticated,)

    def post(self, request, *args, **kwargs):
        order = get_object_or_404(
            Order.objects.select_related("escrow"),
            pk=self.kwargs["pk"], status=OrderStatus.PROCESSING,
        )
        if order.seller != request.user:
            raise PermissionDenied("Only the order seller can ship this order.")
        with transaction.atomic():
            order = Order.objects.select_for_update().get(pk=order.pk)
            if order.status != OrderStatus.PROCESSING:
                raise ValidationError({"status": "Order is no longer ready to ship."})
            escrow = Escrow.objects.select_for_update().filter(order_id=order.pk).first()
            _validate_escrow_allows_fulfillment(escrow)
            order.status = OrderStatus.SHIPPED
            order.save(update_fields=("status", "updated_at"))
            OrderTimelineEvent.objects.create(
                order=order, event_type=OrderTimelineEvent.EventType.SHIPPED,
                description="Seller shipped the order",
                triggered_by=request.user,
            )
            if escrow:
                create_audit_log(escrow, "Seller shipped order", None, None, request.user)
            order.shipped_at = timezone.now()
            order.save(update_fields=("shipped_at", "updated_at"))
        Notification.objects.create(
            recipient=order.buyer, type=Notification.Type.ORDER_SHIPPED,
            title="Order Shipped", message=f"'{order.buyer_request.title}' has been shipped.",
            reference_id=order.id,
        )
        return Response(OrderSerializer(order, context={"request": request}).data, status=status.HTTP_200_OK)


class OrderDeliverView(generics.GenericAPIView):
    permission_classes = (permissions.IsAuthenticated,)

    def post(self, request, *args, **kwargs):
        order = get_object_or_404(
            Order.objects.select_related("escrow"),
            pk=self.kwargs["pk"], status=OrderStatus.SHIPPED,
        )
        if order.buyer != request.user:
            raise PermissionDenied("Only the order buyer can mark this order as delivered.")
        with transaction.atomic():
            order = Order.objects.select_for_update().get(pk=order.pk)
            if order.status != OrderStatus.SHIPPED:
                raise ValidationError({"status": "Order is no longer ready to be marked delivered."})
            escrow = Escrow.objects.select_for_update().filter(order_id=order.pk).first()
            _validate_escrow_allows_fulfillment(escrow)
            order.status = OrderStatus.DELIVERED
            order.save(update_fields=("status", "updated_at"))
            OrderTimelineEvent.objects.create(
                order=order, event_type=OrderTimelineEvent.EventType.DELIVERED,
                description="Buyer marked order as delivered",
                triggered_by=request.user,
            )
            if escrow:
                create_audit_log(escrow, "Buyer marked order as delivered", None, None, request.user)
            order.delivered_at = timezone.now()
            order.save(update_fields=("delivered_at", "updated_at"))
        Notification.objects.create(
            recipient=order.seller, type=Notification.Type.ORDER_DELIVERED,
            title="Order Delivered", message=f"'{order.buyer_request.title}' has been marked as delivered.",
            reference_id=order.id,
        )
        return Response(OrderSerializer(order).data, status=status.HTTP_200_OK)


class OrderReleaseEscrowView(generics.GenericAPIView):
    permission_classes = (permissions.IsAuthenticated,)

    def post(self, request, *args, **kwargs):
        order = get_object_or_404(
            Order.objects.select_related("escrow", "seller"),
            pk=self.kwargs["pk"], status=OrderStatus.DELIVERED,
        )
        if order.buyer != request.user:
            raise PermissionDenied("Only the order buyer can release this escrow.")
        escrow = order.escrow
        if escrow.status != EscrowStatus.LOCKED:
            raise ValidationError({"detail": "Escrow is not locked."})

        with transaction.atomic():
            order_locked = Order.objects.select_for_update().get(pk=order.pk)
            if order_locked.status != OrderStatus.DELIVERED:
                raise ValidationError({"status": "Order is no longer ready for escrow release."})
            escrow = Escrow.objects.select_for_update().get(pk=escrow.pk)
            if escrow.status != EscrowStatus.LOCKED:
                raise ValidationError({"detail": "Escrow is not locked."})
            from_status = escrow.status

            net, fee = release_to_seller(escrow, description=f"Escrow release for Order #{order.id}")
            order_locked.status = OrderStatus.RELEASED
            order_locked.platform_commission = fee
            order_locked.seller_payout = net
            order_locked.save(update_fields=("status", "platform_commission", "seller_payout", "updated_at"))
            create_audit_log(escrow, "Buyer released escrow to seller", from_status, escrow.status, request.user)

        notify(
            order.buyer, Notification.Type.ESCROW_RELEASED,
            title="Payment Released",
            message=f"₦{net:,.2f} has been released to the seller for '{order.buyer_request.title}'. Awaiting seller confirmation.",
            reference_id=order.id,
        )
        notify(
            order.seller, Notification.Type.ESCROW_RELEASED,
            title="Payment Received",
            message=f"₦{net:,.2f} has been credited to your wallet for '{order.buyer_request.title}'. Please confirm receipt to complete the order.",
            reference_id=order.id,
        )
        order = Order.objects.select_related("escrow", "seller").get(pk=order.pk)
        return Response(OrderSerializer(order, context={"request": request}).data, status=status.HTTP_200_OK)


class OrderSellerConfirmReleaseView(generics.GenericAPIView):
    permission_classes = (permissions.IsAuthenticated,)

    def post(self, request, *args, **kwargs):
        order = get_object_or_404(
            Order.objects.select_related("escrow", "buyer"),
            pk=self.kwargs["pk"], status=OrderStatus.RELEASED,
        )
        if order.seller != request.user:
            raise PermissionDenied("Only the order seller can confirm this payment.")
        escrow = order.escrow
        if escrow.status != EscrowStatus.RELEASED:
            raise ValidationError({"detail": "Escrow has not been released yet."})
        with transaction.atomic():
            order = Order.objects.select_for_update().get(pk=order.pk)
            if order.status != OrderStatus.RELEASED:
                raise ValidationError({"status": "Order is no longer awaiting seller confirmation."})
            escrow = Escrow.objects.select_for_update().get(pk=escrow.pk)
            if escrow.status != EscrowStatus.RELEASED:
                raise ValidationError({"detail": "Escrow has not been released yet."})
            from_status = escrow.status
            net = net_after_commission(escrow.amount, order.platform_commission)
            escrow.status = EscrowStatus.SETTLED
            escrow.settled_at = timezone.now()
            escrow.settled_amount_seller = net
            escrow.save(update_fields=("status", "settled_at", "settled_amount_seller", "updated_at"))
            order.status = OrderStatus.COMPLETED
            order.completed_at = timezone.now()
            order.save(update_fields=("status", "completed_at", "updated_at"))
            create_audit_log(escrow, "Seller confirmed receipt of payment", from_status, EscrowStatus.SETTLED, request.user)
        notify(
            order.buyer, Notification.Type.ESCROW_SETTLED,
            title="Order Completed",
            message=f"Seller confirmed receipt of payment for '{order.buyer_request.title}'. Order completed!",
            reference_id=order.id,
        )
        order = Order.objects.select_related("escrow", "buyer").get(pk=order.pk)
        return Response(OrderSerializer(order, context={"request": request}).data, status=status.HTTP_200_OK)


class OrderRefundEscrowView(generics.GenericAPIView):
    permission_classes = (permissions.IsAuthenticated,)

    def post(self, request, *args, **kwargs):
        order = get_object_or_404(
            Order.objects.select_related("escrow", "buyer"),
            pk=self.kwargs["pk"],
        )
        if order.buyer != request.user:
            raise PermissionDenied("Only the order buyer can refund this escrow.")
        escrow = order.escrow
        # FUNDED means both parties verified but the seller has not locked the
        # escrow yet — the buyer may cancel-and-refund at this point. Once the
        # seller locks, disputes are the only path.
        if escrow.status != EscrowStatus.FUNDED:
            raise ValidationError({"detail": "Escrow can only be refunded while it is funded and the seller has not locked it. Otherwise, open a dispute."})

        with transaction.atomic():
            order_locked = Order.objects.select_for_update().get(pk=order.pk)
            escrow = Escrow.objects.select_for_update().get(pk=escrow.pk)
            if escrow.status != EscrowStatus.FUNDED:
                raise ValidationError({"detail": "Escrow can only be refunded while it is funded and the seller has not locked it. Otherwise, open a dispute."})
            from_status = escrow.status

            refunded = refund_to_buyer(escrow, description=f"Escrow refund for Order #{order.id}")

            order_locked.status = OrderStatus.CANCELLED
            order_locked.refund_amount = refunded
            order_locked.save(update_fields=("status", "refund_amount", "updated_at"))
            create_audit_log(escrow, "Buyer refunded escrow", from_status, escrow.status, request.user)

        notify(
            order.seller, Notification.Type.ESCROW_REFUNDED,
            title="Escrow Refunded", message=f"Escrow for '{order.buyer_request.title}' has been refunded to the buyer.",
            reference_id=order.id,
        )
        order = Order.objects.select_related("escrow", "buyer").get(pk=order.pk)
        return Response(OrderSerializer(order, context={"request": request}).data, status=status.HTTP_200_OK)


class EscrowLedgerView(generics.ListAPIView):
    serializer_class = EscrowLedgerSerializer
    permission_classes = (permissions.IsAuthenticated,)

    def get_queryset(self):
        user = self.request.user
        escrow = get_object_or_404(
            Escrow.objects.filter(
                Q(order__buyer=user) | Q(order__seller=user)
            ).distinct(),
            pk=self.kwargs["pk"],
        )
        return EscrowLedger.objects.filter(escrow=escrow).order_by("-created_at")


class EscrowAuditLogView(generics.ListAPIView):
    serializer_class = EscrowAuditLogSerializer
    permission_classes = (permissions.IsAuthenticated,)

    def get_queryset(self):
        user = self.request.user
        escrow = get_object_or_404(
            Escrow.objects.filter(
                Q(order__buyer=user) | Q(order__seller=user)
            ).distinct(),
            pk=self.kwargs["pk"],
        )
        return EscrowAuditLog.objects.filter(escrow=escrow).order_by("-created_at")


class NotificationListView(generics.ListAPIView):
    serializer_class = NotificationSerializer
    permission_classes = (permissions.IsAuthenticated,)

    def get_queryset(self):
        return Notification.objects.filter(recipient=self.request.user).order_by("-created_at")


class NotificationUnreadCountView(generics.GenericAPIView):
    permission_classes = (permissions.IsAuthenticated,)

    def get(self, request, *args, **kwargs):
        count = Notification.objects.filter(
            recipient=request.user, is_read=False
        ).count()
        return Response({"count": count})


class NotificationMarkReadView(generics.GenericAPIView):
    permission_classes = (permissions.IsAuthenticated,)

    def post(self, request, *args, **kwargs):
        notification = get_object_or_404(Notification, pk=self.kwargs["pk"], recipient=request.user)
        notification.is_read = True
        notification.save(update_fields=("is_read",))
        return Response({"detail": "Notification marked as read."}, status=status.HTTP_200_OK)


class NotificationMarkAllReadView(generics.GenericAPIView):
    permission_classes = (permissions.IsAuthenticated,)

    def post(self, request, *args, **kwargs):
        updated = Notification.objects.filter(recipient=request.user, is_read=False).update(is_read=True)
        return Response({"detail": f"{updated} notification(s) marked as read."}, status=status.HTTP_200_OK)


class NotificationDetailView(generics.RetrieveAPIView):
    serializer_class = NotificationSerializer
    permission_classes = (permissions.IsAuthenticated,)

    def get_queryset(self):
        return Notification.objects.filter(recipient=self.request.user)


class NotificationDeleteView(generics.DestroyAPIView):
    serializer_class = NotificationSerializer
    permission_classes = (permissions.IsAuthenticated,)

    def get_queryset(self):
        return Notification.objects.filter(recipient=self.request.user)


class DashboardStatsView(generics.GenericAPIView):
    permission_classes = (permissions.IsAuthenticated,)

    def get(self, request, *args, **kwargs):
        user = request.user
        now = timezone.now()
        six_months_ago = now - timedelta(days=180)

        buyer_requests = BuyerRequest.objects.filter(buyer=user)
        active_requests = buyer_requests.filter(
            status__in=[BuyerRequest.Status.OPEN, BuyerRequest.Status.MATCHED]
        ).count()
        offers_received = Offer.objects.filter(buyer_request__buyer=user).count()

        seller_offers = Offer.objects.filter(seller=user)
        total_offers = seller_offers.count()
        accepted_offers = seller_offers.filter(status=Offer.Status.ACCEPTED).count()

        user_orders = Order.objects.filter(Q(buyer=user) | Q(seller=user))
        active_order_statuses = [OrderStatus.PENDING_PAYMENT, OrderStatus.ESCROW_FUNDED, OrderStatus.PROCESSING, OrderStatus.SHIPPED]
        active_orders = user_orders.filter(status__in=active_order_statuses).count()
        completed_orders = user_orders.filter(status=OrderStatus.COMPLETED).count()

        status_breakdown = {}
        for s in OrderStatus.values:
            cnt = user_orders.filter(status=s).count()
            if cnt > 0:
                status_breakdown[s] = cnt

        wallet, _ = Wallet.objects.get_or_create(user=user)
        wallet_balance = str(wallet.balance)

        txs = Transaction.objects.filter(wallet__user=user, status=Transaction.Status.COMPLETED)
        total_spent = (
            txs.filter(type=Transaction.Type.ESCROW_LOCK)
            .aggregate(total=Sum("amount"))["total"]
            or Decimal("0.00")
        )
        total_earned = (
            txs.filter(type__in=[Transaction.Type.ESCROW_RELEASE, Transaction.Type.REFUND])
            .aggregate(total=Sum("amount"))["total"]
            or Decimal("0.00")
        )

        pending_escrows = (
            Escrow.objects.filter(
                order__buyer=user,
                status__in=[EscrowStatus.FUNDED, EscrowStatus.LOCKED],
            ).aggregate(total=Sum("amount"))["total"]
            or Decimal("0.00")
        )

        monthly = (
            user_orders.filter(created_at__gte=six_months_ago)
            .annotate(month=TruncMonth("created_at"))
            .values("month")
            .annotate(count=Count("id"))
            .order_by("month")
        )
        monthly_activity = [
            {"month": entry["month"].strftime("%Y-%m"), "count": entry["count"]}
            for entry in monthly
        ]

        return Response({
            "buyer": {
                "active_requests": active_requests,
                "offers_received": offers_received,
            },
            "seller": {
                "total_offers": total_offers,
                "accepted_offers": accepted_offers,
            },
            "active_orders": active_orders,
            "completed_orders": completed_orders,
            "wallet_balance": wallet_balance,
            "total_spent": str(total_spent),
            "total_earned": str(total_earned),
            "pending_escrows": str(pending_escrows),
            "monthly_activity": monthly_activity,
            "order_status_breakdown": status_breakdown,
        })


from django.conf import settings
from .models import PushSubscription
from .serializers import PushSubscriptionSerializer


class PushSubscriptionSubscribeView(generics.GenericAPIView):
    serializer_class = PushSubscriptionSerializer
    permission_classes = (permissions.IsAuthenticated,)

    def post(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        PushSubscription.objects.update_or_create(
            user=request.user, endpoint=serializer.validated_data["endpoint"],
            defaults={
                "p256dh_key": serializer.validated_data["p256dh_key"],
                "auth_key": serializer.validated_data["auth_key"],
                "user_agent": request.META.get("HTTP_USER_AGENT", ""),
            },
        )
        return Response({"detail": "Subscribed"}, status=status.HTTP_201_CREATED)

    def delete(self, request, *args, **kwargs):
        endpoint = request.data.get("endpoint") or request.query_params.get("endpoint")
        if endpoint:
            PushSubscription.objects.filter(user=request.user, endpoint=endpoint).delete()
        return Response({"detail": "Unsubscribed"}, status=status.HTTP_204_NO_CONTENT)


class PushPublicKeyView(generics.GenericAPIView):
    permission_classes = (permissions.AllowAny,)

    def get(self, request, *args, **kwargs):
        return Response({"public_key": settings.VAPID_PUBLIC_KEY})


class NewOffersCountView(generics.GenericAPIView):
    permission_classes = (permissions.IsAuthenticated,)

    def get(self, request, *args, **kwargs):
        user = request.user
        requests = BuyerRequest.objects.filter(buyer=user)
        now = timezone.now()
        count = 0
        for br in requests:
            # Only actionable offers should light up the badge; withdrawn,
            # accepted or rejected ones are not "new offers".
            qs = Offer.objects.filter(
                buyer_request=br, status=Offer.Status.PENDING,
            )
            if br.offers_last_viewed_at:
                qs = qs.filter(created_at__gt=br.offers_last_viewed_at)
            if qs.exists():
                count += 1
        return Response({"count": count})


class MarkOffersViewedView(generics.GenericAPIView):
    permission_classes = (permissions.IsAuthenticated,)

    def post(self, request, *args, **kwargs):
        user = request.user
        buyer_request_id = request.data.get("buyer_request_id")
        qs = BuyerRequest.objects.filter(buyer=user)
        if buyer_request_id:
            qs = qs.filter(pk=buyer_request_id)
        now = timezone.now()
        qs.update(offers_last_viewed_at=now)
        return Response({"detail": "Marked as viewed."})


class SellerPublicProfileView(generics.GenericAPIView):
    permission_classes = (permissions.AllowAny,)

    def get(self, request, *args, **kwargs):
        seller_id = kwargs.get("pk")
        from django.contrib.auth import get_user_model
        UserModel = get_user_model()
        try:
            user = UserModel.objects.get(pk=seller_id, is_seller=True)
        except UserModel.DoesNotExist:
            return Response({"detail": "Seller not found."}, status=404)
        profile, _ = SellerProfile.objects.get_or_create(user=user)
        serializer = SellerPublicProfileSerializer(profile, context={"request": request})
        return Response(serializer.data)


class SellerReviewsListView(generics.ListAPIView):
    permission_classes = (permissions.AllowAny,)
    serializer_class = SellerReviewListSerializer

    def get_queryset(self):
        seller_id = self.kwargs.get("pk")
        return SellerReview.objects.filter(seller_id=seller_id).select_related("buyer").order_by("-created_at")


class ReviewCreateView(generics.CreateAPIView):
    permission_classes = (permissions.IsAuthenticated,)
    serializer_class = SellerReviewSerializer

    def get_serializer_context(self):
        context = super().get_serializer_context()
        context["request"] = self.request
        return context

    def perform_create(self, serializer):
        order = serializer.validated_data["order"]
        serializer.save(
            buyer=self.request.user,
            seller=order.seller,
        )


class ReviewDetailView(generics.RetrieveAPIView):
    permission_classes = (permissions.AllowAny,)
    queryset = SellerReview.objects.select_related("buyer", "seller", "order")
    serializer_class = SellerReviewSerializer


class ReviewDeleteView(generics.DestroyAPIView):
    permission_classes = (permissions.IsAuthenticated, HasStaffPermission)
    required_staff_permission = "manage_demands"
    queryset = SellerReview.objects.all()


class ReviewReportView(generics.CreateAPIView):
    permission_classes = (permissions.IsAuthenticated,)
    serializer_class = ReviewReportSerializer

    def get_serializer_context(self):
        context = super().get_serializer_context()
        context["request"] = self.request
        return context

    def perform_create(self, serializer):
        review_id = self.kwargs.get("pk")
        review = get_object_or_404(SellerReview, pk=review_id)
        serializer.save(
            review=review,
            reporter=self.request.user,
        )


class BuyerPublicProfileView(generics.GenericAPIView):
    permission_classes = (permissions.AllowAny,)

    def get(self, request, *args, **kwargs):
        buyer_id = kwargs.get("pk")
        from django.contrib.auth import get_user_model
        UserModel = get_user_model()
        try:
            user = UserModel.objects.get(pk=buyer_id)
        except UserModel.DoesNotExist:
            return Response({"detail": "Buyer not found."}, status=404)
        profile, _ = BuyerProfile.objects.get_or_create(user=user)
        serializer = BuyerPublicProfileSerializer(profile, context={"request": request})
        return Response(serializer.data)


class BuyerReviewsListView(generics.ListAPIView):
    permission_classes = (permissions.AllowAny,)
    serializer_class = BuyerReviewListSerializer

    def get_queryset(self):
        buyer_id = self.kwargs.get("pk")
        return BuyerReview.objects.filter(buyer_id=buyer_id).select_related("seller").order_by("-created_at")


class BuyerReviewCreateView(generics.CreateAPIView):
    permission_classes = (permissions.IsAuthenticated,)
    serializer_class = BuyerReviewSerializer

    def get_serializer_context(self):
        context = super().get_serializer_context()
        context["request"] = self.request
        return context

    def perform_create(self, serializer):
        order = serializer.validated_data["order"]
        serializer.save(
            seller=self.request.user,
            buyer=order.buyer,
        )


class SellerMyCategoriesView(generics.GenericAPIView):
    """Return category IDs the current seller has offers/orders in."""
    permission_classes = (permissions.IsAuthenticated,)

    def get(self, request):
        from .models import Offer, Order
        offer_cats = Offer.objects.filter(
            seller=request.user,
            buyer_request__category_id__isnull=False,
        ).values_list("buyer_request__category_id", flat=True).distinct()
        order_cats = Order.objects.filter(
            seller=request.user,
            buyer_request__category_id__isnull=False,
        ).values_list("buyer_request__category_id", flat=True).distinct()
        cat_ids = set(list(offer_cats) + list(order_cats))
        return Response({"category_ids": sorted(cat_ids)})
