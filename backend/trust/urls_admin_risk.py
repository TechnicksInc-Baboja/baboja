from django.urls import path

from . import views_admin_risk

urlpatterns = [
    path("overview/", views_admin_risk.AdminRiskOverviewView.as_view(), name="admin-risk-overview"),
    path("export/", views_admin_risk.AdminUserRiskExportView.as_view(), name="admin-risk-export"),
    path("users/", views_admin_risk.AdminUserRiskListView.as_view(), name="admin-risk-user-list"),
    path("users/<int:user_id>/", views_admin_risk.AdminUserRiskDetailView.as_view(), name="admin-risk-user-detail"),
    path("users/<int:pk>/action/", views_admin_risk.AdminUserRiskActionView.as_view(), name="admin-risk-user-action"),
    path("alerts/", views_admin_risk.AdminAlertListView.as_view(), name="admin-risk-alert-list"),
    path("alerts/<int:pk>/action/", views_admin_risk.AdminAlertActionView.as_view(), name="admin-risk-alert-action"),
    path("activity-log/", views_admin_risk.AdminActivityLogListView.as_view(), name="admin-risk-activity-log"),
]
