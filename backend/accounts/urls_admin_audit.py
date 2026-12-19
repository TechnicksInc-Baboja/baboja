from django.urls import path

from .views_admin_audit import AuditLogExportView, AuditLogListView, AuditLogStatsView

urlpatterns = [
    path("", AuditLogListView.as_view(), name="admin-audit-log-list"),
    path("stats/", AuditLogStatsView.as_view(), name="admin-audit-log-stats"),
    path("export/", AuditLogExportView.as_view(), name="admin-audit-log-export"),
]
