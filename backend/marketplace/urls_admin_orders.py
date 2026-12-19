from django.urls import path

from . import views_admin_orders

urlpatterns = [
    path("", views_admin_orders.AdminOrderListView.as_view(), name="admin-order-list"),
    path("export/", views_admin_orders.AdminOrderExportView.as_view(), name="admin-order-export"),
    path("analytics/", views_admin_orders.AdminOrderAnalyticsView.as_view(), name="admin-order-analytics"),
    path("<int:pk>/", views_admin_orders.AdminOrderDetailView.as_view(), name="admin-order-detail"),
    path("<int:pk>/freeze/", views_admin_orders.AdminOrderFreezeView.as_view(), name="admin-order-freeze"),
    path("<int:pk>/cancel/", views_admin_orders.AdminOrderCancelView.as_view(), name="admin-order-cancel"),
    path("<int:pk>/pause/", views_admin_orders.AdminOrderPauseView.as_view(), name="admin-order-pause"),
    path("<int:pk>/resume/", views_admin_orders.AdminOrderResumeView.as_view(), name="admin-order-resume"),
    path("<int:pk>/escalate/", views_admin_orders.AdminOrderEscalateView.as_view(), name="admin-order-escalate"),
]
