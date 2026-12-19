from rest_framework import generics, permissions
from rest_framework.throttling import ScopedRateThrottle

from .models import SellerSubscription, SubscriptionPlan
from .serializers import SellerSubscriptionSerializer, SubscriptionPlanSerializer


class SubscriptionPlanListView(generics.ListAPIView):
    queryset = SubscriptionPlan.objects.all()
    serializer_class = SubscriptionPlanSerializer
    permission_classes = (permissions.AllowAny,)


class SellerSubscriptionListCreateView(generics.ListCreateAPIView):
    serializer_class = SellerSubscriptionSerializer
    permission_classes = (permissions.IsAuthenticated,)
    throttle_scope = "subscription_create"

    def get_throttles(self):
        if self.request.method == "POST":
            return [ScopedRateThrottle()]
        return super().get_throttles()

    def get_queryset(self):
        return SellerSubscription.objects.filter(seller=self.request.user).select_related("plan")

    def perform_create(self, serializer):
        serializer.save(seller=self.request.user)
