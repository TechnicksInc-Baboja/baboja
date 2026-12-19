from django.urls import path

from .api import views

app_name = "matching_engine"

urlpatterns = [
    # Rules
    path("admin/rules/", views.RuleListCreateView.as_view(), name="rule-list"),
    path("admin/rules/<int:pk>/", views.RuleDetailView.as_view(), name="rule-detail"),
    # Scores
    path("admin/scores/", views.ScoreListView.as_view(), name="score-list"),
    path("admin/scores/<int:pk>/", views.ScoreDetailView.as_view(), name="score-detail"),
    # Waves
    path("admin/waves/", views.NotificationWaveListCreateView.as_view(), name="wave-list"),
    path("admin/waves/<int:pk>/", views.NotificationWaveDetailView.as_view(), name="wave-detail"),
    path("admin/wave-logs/", views.NotificationWaveLogListView.as_view(), name="wave-log-list"),
    # Trust
    path("admin/trust/", views.TrustSnapshotListView.as_view(), name="trust-list"),
    path("admin/trust/recalculate/", views.TrustRecalculateView.as_view(), name="trust-recalculate"),
    path("admin/trust/recalculate/<int:seller_id>/", views.TrustRecalculateView.as_view(), name="trust-recalculate-seller"),
    # Demand logs
    path("admin/demand-logs/", views.DemandStateLogListView.as_view(), name="demand-log-list"),
    # Config
    path("admin/config/", views.MatchingConfigView.as_view(), name="config"),
    # Actions
    path("admin/run-matching/<int:demand_id>/", views.RunMatchingView.as_view(), name="run-matching"),
    path("admin/run-wave/<int:wave_id>/", views.RunWaveView.as_view(), name="run-wave"),
    path("admin/demand-health/<int:demand_id>/", views.DemandHealthView.as_view(), name="demand-health"),
    path("admin/summary/", views.SummaryView.as_view(), name="summary"),
    # Matching global status / pause / resume
    path("admin/matching-status/", views.MatchingGlobalStatusView.as_view(), name="matching-status"),
    path("admin/matching/pause/", views.MatchingPauseView.as_view(), name="matching-pause"),
    path("admin/matching/resume/", views.MatchingResumeView.as_view(), name="matching-resume"),
    # Admin: SellerMatchingStatus
    path("admin/seller-status/", views.AdminSellerMatchingStatusListView.as_view(), name="admin-seller-status-list"),
    path("admin/seller-status/<int:pk>/", views.AdminSellerMatchingStatusDetailView.as_view(), name="admin-seller-status-detail"),
    path("admin/seller-status/<int:seller_id>/<str:action>/", views.AdminSellerMatchingStatusActionView.as_view(), name="admin-seller-status-action"),
    # Admin: Demand controls
    path("admin/demands/<int:demand_id>/force-restart/", views.AdminDemandForceRestartView.as_view(), name="admin-demand-force-restart"),
    path("admin/demands/<int:demand_id>/override-threshold/", views.AdminDemandOverrideThresholdView.as_view(), name="admin-demand-override-threshold"),
    # Demand match state
    path("state/<int:demand_id>/", views.DemandMatchStateDetailView.as_view(), name="demand-match-state"),
    # Admin: SellerTrustScore
    path("admin/seller-trust/", views.AdminSellerTrustScoreListView.as_view(), name="admin-seller-trust-list"),
    path("admin/seller-trust/<int:pk>/", views.AdminSellerTrustScoreDetailView.as_view(), name="admin-seller-trust-detail"),
    # Admin: MatchNotificationLog
    path("admin/notification-logs/", views.AdminMatchNotificationLogListView.as_view(), name="admin-notification-log-list"),
    path("admin/notification-logs/<int:pk>/", views.AdminMatchNotificationLogDetailView.as_view(), name="admin-notification-log-detail"),
    # Admin: MatchOfferTracking
    path("admin/offer-tracking/", views.AdminMatchOfferTrackingListView.as_view(), name="admin-offer-tracking-list"),
    path("admin/offer-tracking/<int:pk>/", views.AdminMatchOfferTrackingDetailView.as_view(), name="admin-offer-tracking-detail"),
    # Seller-owned read-only
    path("me/trust-score/", views.MySellerTrustScoreView.as_view(), name="my-seller-trust-score"),
    path("me/notification-logs/", views.MyMatchNotificationLogsView.as_view(), name="my-notification-logs"),
    path("me/offer-tracking/", views.MyMatchOfferTrackingView.as_view(), name="my-offer-tracking"),
]
