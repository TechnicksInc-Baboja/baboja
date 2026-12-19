from django.urls import path

from .views import TrustScoreDetailView

urlpatterns = [
    path("trust-score/", TrustScoreDetailView.as_view(), name="trust-score-my"),
    path("trust-score/<int:user_id>/", TrustScoreDetailView.as_view(), name="trust-score-user"),
]
