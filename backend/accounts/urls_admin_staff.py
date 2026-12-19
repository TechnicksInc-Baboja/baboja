from django.urls import path

from . import views_admin_staff

urlpatterns = [
    path("", views_admin_staff.AdminStaffListView.as_view(), name="admin-staff-list"),
    path("export/", views_admin_staff.AdminStaffExportView.as_view(), name="admin-staff-export"),
    path("stats/", views_admin_staff.AdminStaffStatsView.as_view(), name="admin-staff-stats"),
    path("permissions/", views_admin_staff.AdminStaffPermissionListView.as_view(), name="admin-staff-permissions"),
    path("activity-log/", views_admin_staff.AdminStaffActivityLogView.as_view(), name="admin-staff-activity-log"),
    path("<int:pk>/", views_admin_staff.AdminStaffDetailView.as_view(), name="admin-staff-detail"),
    path("<int:pk>/toggle-active/", views_admin_staff.AdminStaffToggleActiveView.as_view(), name="admin-staff-toggle-active"),
    path("<int:pk>/permissions/", views_admin_staff.AdminStaffAssignPermissionsView.as_view(), name="admin-staff-assign-permissions"),
]
