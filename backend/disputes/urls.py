from django.urls import path

from .views import (
    DisputeAssignView,
    DisputeDetailView,
    DisputeEvidenceCreateView,
    DisputeEvidenceDeleteView,
    DisputeEvidenceDownloadView,
    DisputeListCreateView,
)

urlpatterns = [
    path("disputes/", DisputeListCreateView.as_view(), name="dispute-list"),
    path("disputes/<int:pk>/", DisputeDetailView.as_view(), name="dispute-detail"),
    path("disputes/<int:pk>/evidence/", DisputeEvidenceCreateView.as_view(), name="dispute-evidence-create"),
    path("disputes/<int:pk>/assign/", DisputeAssignView.as_view(), name="dispute-assign"),
    path("dispute-evidence/<int:pk>/", DisputeEvidenceDeleteView.as_view(), name="dispute-evidence-delete"),
    path("dispute-evidence/<int:pk>/download/", DisputeEvidenceDownloadView.as_view(), name="dispute-evidence-download"),
]
