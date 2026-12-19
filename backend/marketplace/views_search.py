from django.db.models import Count
from rest_framework import generics
from rest_framework.permissions import AllowAny
from rest_framework.throttling import ScopedRateThrottle
from .models import BuyerRequest
from .serializers import BuyerRequestSerializer, DemandSuggestionSerializer
from .filters import BuyerRequestFilter
from .search import search_buyer_requests, get_search_suggestions


class DemandSearchView(generics.ListAPIView):
    serializer_class = BuyerRequestSerializer
    permission_classes = (AllowAny,)
    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = "public_search"

    def list(self, request, *args, **kwargs):
        response = super().list(request, *args, **kwargs)
        self._track_search(request)
        return response

    @staticmethod
    def _track_search(request):
        # Reuses the search request the user already made; no extra client
        # call and no duplicate event model for category browsing.
        from discovery.models import DiscoveryEvent
        from discovery.scoring import record_event, record_search
        from marketplace.models import Category

        query = request.query_params.get("q", "").strip()
        category_raw = request.query_params.get("category", "").strip()
        category_id = int(category_raw) if category_raw.isdigit() else None
        if category_id and Category.objects.filter(
            pk=category_id, is_active=True
        ).exists():
            record_event(
                DiscoveryEvent.Type.CATEGORY_SELECTION,
                DiscoveryEvent.ObjectType.CATEGORY,
                category_id,
                request=request,
            )
        record_search(request, query, category_id)

    def get_queryset(self):
        qs = (
            BuyerRequest.objects.select_related("buyer", "category")
            .prefetch_related("images")
            .annotate(offer_count=Count("offers"))
            .filter(
                status=BuyerRequest.Status.OPEN,
                is_public=True,
                moderation_status=BuyerRequest.ModerationStatus.APPROVED,
            )
        )

        query = self.request.query_params.get("q", "").strip()

        filterset = BuyerRequestFilter(self.request.query_params, queryset=qs)
        qs = filterset.qs

        ordering = self.request.query_params.get("ordering", "")
        if ordering in ("created_at", "-created_at", "offer_count", "-offer_count",
                        "budget", "-budget", "total_views", "-total_views"):
            return qs.order_by(ordering)

        if query:
            return search_buyer_requests(qs, query)

        return qs.order_by("-created_at")


class DemandSuggestionsView(generics.ListAPIView):
    serializer_class = DemandSuggestionSerializer
    permission_classes = (AllowAny,)
    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = "public_search"

    def get_queryset(self):
        query = self.request.query_params.get("q", "").strip()
        if len(query) < 1:
            return BuyerRequest.objects.none()

        qs = BuyerRequest.objects.select_related("category").filter(
            status=BuyerRequest.Status.OPEN,
            is_public=True,
            moderation_status=BuyerRequest.ModerationStatus.APPROVED,
        )
        return get_search_suggestions(qs, query, limit=10)
