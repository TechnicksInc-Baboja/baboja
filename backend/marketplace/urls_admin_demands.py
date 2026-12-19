from django.urls import path

from . import views_admin_demands

urlpatterns = [
    path("", views_admin_demands.AdminDemandListView.as_view(), name="admin-demand-list"),
    path("export/", views_admin_demands.AdminDemandExportView.as_view(), name="admin-demand-export"),
    path("analytics/", views_admin_demands.AdminDemandAnalyticsView.as_view(), name="admin-demand-analytics"),
    path("bulk-actions/", views_admin_demands.AdminDemandBulkActionView.as_view(), name="admin-demand-bulk-actions"),
    path("<int:pk>/", views_admin_demands.AdminDemandDetailView.as_view(), name="admin-demand-detail"),
    path("<int:pk>/approve/", views_admin_demands.AdminDemandApproveView.as_view(), name="admin-demand-approve"),
    path("<int:pk>/reject/", views_admin_demands.AdminDemandRejectView.as_view(), name="admin-demand-reject"),
    path("<int:pk>/request_revision/", views_admin_demands.AdminDemandRequestRevisionView.as_view(), name="admin-demand-request-revision"),
    path("<int:pk>/flag/", views_admin_demands.AdminDemandFlagView.as_view(), name="admin-demand-flag"),
    path("<int:pk>/hide/", views_admin_demands.AdminDemandHideView.as_view(), name="admin-demand-hide"),
]
