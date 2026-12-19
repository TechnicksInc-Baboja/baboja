from django.contrib.auth import get_user_model
from rest_framework import generics, permissions
from rest_framework.exceptions import NotFound

from .models import TrustScore
from .serializers import TrustScoreSerializer

User = get_user_model()


class TrustScoreDetailView(generics.RetrieveAPIView):
    serializer_class = TrustScoreSerializer
    permission_classes = (permissions.AllowAny,)

    def get_object(self):
        user_id = self.kwargs.get("user_id")
        if user_id:
            try:
                user = User.objects.get(pk=user_id)
            except User.DoesNotExist:
                raise NotFound("User not found.")
        else:
            if not self.request.user.is_authenticated:
                raise NotFound("User not found.")
            user = self.request.user
        trust, _ = TrustScore.objects.get_or_create(user=user)
        return trust
