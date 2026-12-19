from django.urls import path

from . import views_admin_escrow

urlpatterns = [
    path("", views_admin_escrow.AdminEscrowListView.as_view(), name="admin-escrow-list"),
    path("export/", views_admin_escrow.AdminEscrowExportView.as_view(), name="admin-escrow-export"),
    path("analytics/", views_admin_escrow.AdminEscrowAnalyticsView.as_view(), name="admin-escrow-analytics"),
    path("<int:pk>/", views_admin_escrow.AdminEscrowDetailView.as_view(), name="admin-escrow-detail"),
    path("<int:pk>/release/", views_admin_escrow.AdminEscrowReleaseView.as_view(), name="admin-escrow-release"),
    path("<int:pk>/refund/", views_admin_escrow.AdminEscrowRefundView.as_view(), name="admin-escrow-refund"),
    path("<int:pk>/freeze/", views_admin_escrow.AdminEscrowFreezeView.as_view(), name="admin-escrow-freeze"),
    path("<int:pk>/cancel/", views_admin_escrow.AdminEscrowCancelView.as_view(), name="admin-escrow-cancel"),
    path("<int:pk>/escalate/", views_admin_escrow.AdminEscrowEscalateView.as_view(), name="admin-escrow-escalate"),
]
