from django.urls import path

from .views_admin import (
    AdminBulkActionView,
    AdminUserBanView,
    AdminUserDetailView,
    AdminUserExportView,
    AdminUserListView,
    AdminUserReactivateView,
    AdminUserSuspendView,
    AdminUserVerifyView,
)

urlpatterns = [
    path("", AdminUserListView.as_view(), name="admin-user-list"),
    path("export/", AdminUserExportView.as_view(), name="admin-user-export"),
    path("<int:pk>/", AdminUserDetailView.as_view(), name="admin-user-detail"),
    path("<int:pk>/verify/", AdminUserVerifyView.as_view(), name="admin-user-verify"),
    path("<int:pk>/suspend/", AdminUserSuspendView.as_view(), name="admin-user-suspend"),
    path("<int:pk>/ban/", AdminUserBanView.as_view(), name="admin-user-ban"),
    path("<int:pk>/reactivate/", AdminUserReactivateView.as_view(), name="admin-user-reactivate"),
    path("bulk-actions/", AdminBulkActionView.as_view(), name="admin-user-bulk-actions"),
]
