from django.urls import path

from . import views_admin_offers

urlpatterns = [
    path("", views_admin_offers.AdminOfferView.as_view(), name="admin-offer-list"),
    path("export/", views_admin_offers.AdminOfferExportView.as_view(), name="admin-offer-export"),
    path("analytics/", views_admin_offers.AdminOfferAnalyticsView.as_view(), name="admin-offer-analytics"),
    path("bulk-actions/", views_admin_offers.AdminOfferBulkActionView.as_view(), name="admin-offer-bulk-actions"),
    path("<int:pk>/", views_admin_offers.AdminOfferDetailView.as_view(), name="admin-offer-detail"),
    path("<int:pk>/approve/", views_admin_offers.AdminOfferApproveView.as_view(), name="admin-offer-approve"),
    path("<int:pk>/reject/", views_admin_offers.AdminOfferRejectView.as_view(), name="admin-offer-reject"),
    path("<int:pk>/flag/", views_admin_offers.AdminOfferFlagView.as_view(), name="admin-offer-flag"),
    path("<int:pk>/escalate/", views_admin_offers.AdminOfferEscalateView.as_view(), name="admin-offer-escalate"),
]
