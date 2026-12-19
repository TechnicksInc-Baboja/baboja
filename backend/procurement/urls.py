from django.urls import path

from .views import (
    ProcurementOfferListCreateView,
    ProcurementRequestDetailView,
    ProcurementRequestListCreateView,
)

urlpatterns = [
    path("procurement-requests/", ProcurementRequestListCreateView.as_view(), name="procurement-request-list"),
    path("procurement-requests/<int:pk>/", ProcurementRequestDetailView.as_view(), name="procurement-request-detail"),
    path("procurement-requests/<int:pk>/offers/", ProcurementOfferListCreateView.as_view(), name="procurement-request-offer-list"),
]
