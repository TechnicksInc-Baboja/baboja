from django.urls import path

from .views import (
    DiscoveryAnalyticsView,
    DiscoveryCategoriesView,
    DiscoveryEventCreateView,
    DiscoveryLocationsView,
    DiscoveryStatusView,
    ExploreOverviewView,
    ExploreSectionView,
    FeedView,
    InteractionCreateView,
    RecommendationPreferenceResetView,
    RecommendationPreferenceView,
)

urlpatterns = [
    path("feed/", FeedView.as_view(), name="discovery-feed"),
    path("status/", DiscoveryStatusView.as_view(), name="discovery-status"),
    path("explore/", ExploreOverviewView.as_view(), name="discovery-explore"),
    path("explore/<slug:section>/", ExploreSectionView.as_view(), name="discovery-explore-section"),
    path("categories/", DiscoveryCategoriesView.as_view(), name="discovery-categories"),
    path("locations/", DiscoveryLocationsView.as_view(), name="discovery-locations"),
    path("interactions/", InteractionCreateView.as_view(), name="discovery-interactions"),
    path("events/", DiscoveryEventCreateView.as_view(), name="discovery-events"),
    path("preferences/", RecommendationPreferenceView.as_view(), name="discovery-preferences"),
    path(
        "preferences/reset/",
        RecommendationPreferenceResetView.as_view(),
        name="discovery-preferences-reset",
    ),
    path("analytics/", DiscoveryAnalyticsView.as_view(), name="discovery-analytics"),
]
