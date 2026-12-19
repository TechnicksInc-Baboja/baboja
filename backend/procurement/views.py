from django.db.models import Q
from django.shortcuts import get_object_or_404
from rest_framework import generics, permissions
from rest_framework.exceptions import PermissionDenied, ValidationError

from marketplace.models import Offer

from .models import ProcurementRequest
from .serializers import ProcurementOfferSerializer, ProcurementRequestSerializer


class ProcurementRequestListCreateView(generics.ListCreateAPIView):
    serializer_class = ProcurementRequestSerializer
    permission_classes = (permissions.IsAuthenticatedOrReadOnly,)

    def get_queryset(self):
        qs = ProcurementRequest.objects.select_related("buyer")
        user = self.request.user
        if user.is_authenticated:
            return qs.filter(Q(status=ProcurementRequest.Status.OPEN) | Q(buyer=user))
        return qs.filter(status=ProcurementRequest.Status.OPEN)

    def perform_create(self, serializer):
        if not self.request.user.is_buyer:
            raise PermissionDenied("Only buyer accounts can create procurement requests.")
        serializer.save(buyer=self.request.user)


class ProcurementRequestDetailView(generics.RetrieveUpdateDestroyAPIView):
    serializer_class = ProcurementRequestSerializer
    permission_classes = (permissions.IsAuthenticatedOrReadOnly,)

    def get_queryset(self):
        qs = ProcurementRequest.objects.select_related("buyer")
        user = self.request.user
        if self.request.method in permissions.SAFE_METHODS:
            if user.is_authenticated:
                return qs.filter(Q(status=ProcurementRequest.Status.OPEN) | Q(buyer=user))
            return qs.filter(status=ProcurementRequest.Status.OPEN)
        # Update/delete belong to the buyer who created the request; anyone
        # else gets 404 instead of editing someone else's open request.
        if user.is_authenticated:
            return qs.filter(buyer=user)
        return qs.none()


class ProcurementOfferListCreateView(generics.ListAPIView):
    serializer_class = ProcurementOfferSerializer
    permission_classes = (permissions.IsAuthenticated,)

    def get_procurement_request(self):
        return get_object_or_404(
            ProcurementRequest.objects.select_related("buyer"),
            pk=self.kwargs["pk"],
        )

    def get_queryset(self):
        procurement_request = self.get_procurement_request()
        user = self.request.user
        if procurement_request.buyer == user:
            return Offer.objects.filter(procurement_request=procurement_request).select_related("seller")
        return Offer.objects.filter(procurement_request=procurement_request, seller=user).select_related("seller")

    def post(self, request, *args, **kwargs):
        # Awards/orders are driven by buyer requests (Order requires a
        # buyer_request). Until procurement awarding is implemented, accepting
        # an offer here would be impossible, so don't let sellers create
        # offers that can never go anywhere.
        raise ValidationError({
            "detail": (
                "Procurement offers are not available yet. "
                "Submit offers on buyer requests instead."
            )
        })
