from django.urls import path

from .api import views

app_name = "matching_engine"

urlpatterns = [
    path("start/", views.MatchingStartView.as_view(), name="matching-start"),
    path("pause/", views.MatchingPauseView.as_view(), name="matching-pause"),
    path("resume/", views.MatchingResumeView.as_view(), name="matching-resume"),
    path("status/<int:demand_id>/", views.MatchingStatusView.as_view(), name="matching-status"),
    path("offers/<int:demand_id>/", views.MatchingOffersView.as_view(), name="matching-offers"),
    path("state/<int:demand_id>/", views.DemandMatchStateDetailView.as_view(), name="demand-match-state"),
    path("me/trust-score/", views.MySellerTrustScoreView.as_view(), name="my-seller-trust-score"),
    path("me/notification-logs/", views.MyMatchNotificationLogsView.as_view(), name="my-notification-logs"),
    path("me/offer-tracking/", views.MyMatchOfferTrackingView.as_view(), name="my-offer-tracking"),
]
