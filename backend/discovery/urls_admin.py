from django.urls import path

from .views_admin import (
    AdminDiscoveryAnalyticsView,
    AdminDiscoveryContentActionView,
    AdminDiscoveryRankingComparisonView,
    AdminDiscoveryReportListView,
    AdminDiscoveryReportReviewView,
    AdminDiscoverySettingsView,
    AdminDiscoverySuspiciousEngagementView,
    AdminDiscoveryUnavailableContentView,
)

urlpatterns = [
    path("discovery/settings/", AdminDiscoverySettingsView.as_view(), name="admin-discovery-settings"),
    path("discovery/analytics/", AdminDiscoveryAnalyticsView.as_view(), name="admin-discovery-analytics"),
    path(
        "discovery/ranking/comparison/",
        AdminDiscoveryRankingComparisonView.as_view(),
        name="admin-discovery-ranking-comparison",
    ),
    path(
        "discovery/moderation/reports/",
        AdminDiscoveryReportListView.as_view(),
        name="admin-discovery-reports",
    ),
    path(
        "discovery/moderation/reports/<str:content>/<int:pk>/",
        AdminDiscoveryReportReviewView.as_view(),
        name="admin-discovery-report-review",
    ),
    path(
        "discovery/moderation/content/<str:content>/<int:pk>/",
        AdminDiscoveryContentActionView.as_view(),
        name="admin-discovery-content",
    ),
    path(
        "discovery/moderation/unavailable/",
        AdminDiscoveryUnavailableContentView.as_view(),
        name="admin-discovery-unavailable",
    ),
    path(
        "discovery/moderation/suspicious-engagement/",
        AdminDiscoverySuspiciousEngagementView.as_view(),
        name="admin-discovery-suspicious",
    ),
]
