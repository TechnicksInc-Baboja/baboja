from django.urls import path

from .views_admin_analytics import (
    AdminAnalyticsConversion,
    AdminAnalyticsDemands,
    AdminAnalyticsDrillDown,
    AdminAnalyticsEscrows,
    AdminAnalyticsExport,
    AdminAnalyticsOffers,
    AdminAnalyticsOverview,
    AdminAnalyticsRevenue,
    AdminAnalyticsUsers,
    AdminAnalyticsWallets,
)

urlpatterns = [
    path("", AdminAnalyticsOverview.as_view(), name="admin-analytics-overview"),
    path("demands/", AdminAnalyticsDemands.as_view(), name="admin-analytics-demands"),
    path("offers/", AdminAnalyticsOffers.as_view(), name="admin-analytics-offers"),
    path("escrows/", AdminAnalyticsEscrows.as_view(), name="admin-analytics-escrows"),
    path("wallets/", AdminAnalyticsWallets.as_view(), name="admin-analytics-wallets"),
    path("users/", AdminAnalyticsUsers.as_view(), name="admin-analytics-users"),
    path("revenue/", AdminAnalyticsRevenue.as_view(), name="admin-analytics-revenue"),
    path("conversion/", AdminAnalyticsConversion.as_view(), name="admin-analytics-conversion"),
    path("drilldown/", AdminAnalyticsDrillDown.as_view(), name="admin-analytics-drilldown"),
    path("export/", AdminAnalyticsExport.as_view(), name="admin-analytics-export"),
]
