from django.urls import path

from . import views

urlpatterns = [
    path("settings/", views.AdminSettingListView.as_view(), name="admin-settings"),
    path("fees/", views.AdminFeeSettingsView.as_view(), name="admin-fees"),
    path("public-settings/", views.PublicSettingListView.as_view(), name="public-settings"),
]
