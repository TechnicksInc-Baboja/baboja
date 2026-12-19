from django.db.models import Q
from rest_framework import generics, permissions
from rest_framework.exceptions import PermissionDenied

from .models import LiveSession
from .serializers import LiveSessionSerializer


class LiveSessionListCreateView(generics.ListCreateAPIView):
    serializer_class = LiveSessionSerializer

    def get_permissions(self):
        if self.request.method == "POST":
            return (permissions.IsAuthenticated(),)
        return (permissions.AllowAny(),)

    def get_queryset(self):
        user = self.request.user
        if user.is_authenticated:
            return LiveSession.objects.filter(
                Q(status__in=(LiveSession.Status.LIVE, LiveSession.Status.SCHEDULED)) | Q(seller=user)
            ).select_related("seller")
        return LiveSession.objects.filter(
            status__in=(LiveSession.Status.LIVE, LiveSession.Status.SCHEDULED)
        ).select_related("seller")

    def perform_create(self, serializer):
        if not self.request.user.is_seller:
            raise PermissionDenied("Only seller accounts can start live sessions.")
        serializer.save(seller=self.request.user)


class LiveSessionDetailView(generics.RetrieveAPIView):
    serializer_class = LiveSessionSerializer
    queryset = LiveSession.objects.select_related("seller")
    permission_classes = (permissions.AllowAny,)
