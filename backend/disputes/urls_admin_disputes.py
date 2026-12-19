from django.urls import path

from . import views_admin_disputes

urlpatterns = [
    path("", views_admin_disputes.AdminDisputeListView.as_view(), name="admin-dispute-list"),
    path("export/", views_admin_disputes.AdminDisputeExportView.as_view(), name="admin-dispute-export"),
    path("analytics/", views_admin_disputes.AdminDisputeAnalyticsView.as_view(), name="admin-dispute-analytics"),
    path("<int:pk>/", views_admin_disputes.AdminDisputeDetailView.as_view(), name="admin-dispute-detail"),
    path("<int:pk>/release/", views_admin_disputes.AdminDisputeReleaseView.as_view(), name="admin-dispute-release"),
    path("<int:pk>/refund/", views_admin_disputes.AdminDisputeRefundView.as_view(), name="admin-dispute-refund"),
    path("<int:pk>/partial-refund/", views_admin_disputes.AdminDisputePartialRefundView.as_view(), name="admin-dispute-partial-refund"),
    path("<int:pk>/escalate/", views_admin_disputes.AdminDisputeEscalateView.as_view(), name="admin-dispute-escalate"),
]
