from django.urls import path

from .api import views
from .api.analytics_views import MatchingAnalyticsView

app_name = "matching_engine_admin"

urlpatterns = [
    # Settings
    path("matching/settings/", views.MatchingConfigView.as_view(), name="config"),
    path("matching/settings/update/", views.MatchingConfigView.as_view(), name="config-update"),
    # Rules
    path("matching/rules/", views.RuleListCreateView.as_view(), name="rule-list"),
    path("matching/rules/<int:pk>/", views.RuleDetailView.as_view(), name="rule-detail"),
    # Scores
    path("matching/scores/", views.ScoreListView.as_view(), name="score-list"),
    path("matching/scores/<int:pk>/", views.ScoreDetailView.as_view(), name="score-detail"),
    # Waves
    path("matching/waves/", views.NotificationWaveListCreateView.as_view(), name="wave-list"),
    path("matching/waves/<int:pk>/", views.NotificationWaveDetailView.as_view(), name="wave-detail"),
    path("matching/wave-logs/", views.NotificationWaveLogListView.as_view(), name="wave-log-list"),
    # Trust
    path("matching/trust/", views.TrustSnapshotListView.as_view(), name="trust-list"),
    path("matching/trust/recalculate/", views.TrustRecalculateView.as_view(), name="trust-recalculate"),
    path("matching/trust/recalculate/<int:seller_id>/", views.TrustRecalculateView.as_view(), name="trust-recalculate-seller"),
    # Seller trust
    path("matching/seller/trust/", views.AdminSellerTrustScoreListView.as_view(), name="admin-seller-trust-list"),
    path("matching/seller/trust/<int:pk>/", views.AdminSellerTrustScoreDetailView.as_view(), name="admin-seller-trust-detail"),
    path("matching/seller/trust/adjust/", views.AdminTrustAdjustView.as_view(), name="admin-trust-adjust"),
    # Seller matching status
    path("matching/seller-status/", views.AdminSellerMatchingStatusListView.as_view(), name="admin-seller-status-list"),
    path("matching/seller-status/<int:pk>/", views.AdminSellerMatchingStatusDetailView.as_view(), name="admin-seller-status-detail"),
    path("matching/seller-status/<int:seller_id>/<str:action>/", views.AdminSellerMatchingStatusActionView.as_view(), name="admin-seller-status-action"),
    # Buyer matching status
    path("matching/buyer-status/", views.AdminBuyerMatchingStatusListView.as_view(), name="admin-buyer-status-list"),
    path("matching/buyer-status/<int:pk>/", views.AdminBuyerMatchingStatusDetailView.as_view(), name="admin-buyer-status-detail"),
    path("matching/buyer-status/<int:buyer_id>/<str:action>/", views.AdminBuyerMatchingStatusActionView.as_view(), name="admin-buyer-status-action"),
    # Demand logs
    path("matching/demand-logs/", views.DemandStateLogListView.as_view(), name="demand-log-list"),
    # Demand controls
    path("matching/demands/<int:demand_id>/force-restart/", views.AdminDemandForceRestartView.as_view(), name="admin-demand-force-restart"),
    path("matching/demands/<int:demand_id>/override-threshold/", views.AdminDemandOverrideThresholdView.as_view(), name="admin-demand-override-threshold"),
    path("matching/demands/<int:demand_id>/pause/", views.AdminDemandPauseView.as_view(), name="admin-demand-pause"),
    path("matching/demands/<int:demand_id>/resume/", views.AdminDemandResumeView.as_view(), name="admin-demand-resume"),
    path("matching/demands/health/", views.AdminDemandHealthListView.as_view(), name="admin-demand-health-list"),
    # Actions
    path("matching/run-matching/<int:demand_id>/", views.RunMatchingView.as_view(), name="run-matching"),
    path("matching/run-wave/<int:wave_id>/", views.RunWaveView.as_view(), name="run-wave"),
    path("matching/demand-health/<int:demand_id>/", views.DemandHealthView.as_view(), name="demand-health"),
    path("matching/matching-status/", views.MatchingGlobalStatusView.as_view(), name="matching-status"),
    path("matching/summary/", views.SummaryView.as_view(), name="summary"),
    # Notification logs
    path("matching/notification-logs/", views.AdminMatchNotificationLogListView.as_view(), name="admin-notification-log-list"),
    path("matching/notification-logs/<int:pk>/", views.AdminMatchNotificationLogDetailView.as_view(), name="admin-notification-log-detail"),
    # Offer tracking
    path("matching/offer-tracking/", views.AdminMatchOfferTrackingListView.as_view(), name="admin-offer-tracking-list"),
    path("matching/offer-tracking/<int:pk>/", views.AdminMatchOfferTrackingDetailView.as_view(), name="admin-offer-tracking-detail"),
    # Phase 10 (A): global enable/disable controls
    path("matching/enable/<str:action>/", views.MatchingEnableDisableView.as_view(), name="matching-enable-disable"),
    # Phase 10 (E): AI configuration, embedding errors, regeneration
    path("matching/ai/config/", views.MatchingAIConfigView.as_view(), name="matching-ai-config"),
    path("matching/ai/errors/", views.MatchingAIErrorsView.as_view(), name="matching-ai-errors"),
    path("matching/ai/regenerate/", views.MatchingAIRegenerateView.as_view(), name="matching-ai-regenerate"),
    # Phase 10 (F): live monitoring snapshot
    path("matching/monitor/", views.MatchingMonitorView.as_view(), name="matching-monitor"),
    # Phase 10 (G): seller inspection aggregates
    path("matching/seller-inspection/", views.MatchingSellerInspectionListView.as_view(), name="matching-seller-inspection"),
    # Phase 10 (H): demand inspection
    path("matching/demands/<int:demand_id>/inspection/", views.MatchingDemandInspectionView.as_view(), name="matching-demand-inspection"),
    # Phase 10 (I): manual interventions + audit trail
    path("matching/demands/<int:demand_id>/exclude-seller/", views.MatchingDemandExcludeSellerView.as_view(), name="matching-demand-exclude-seller"),
    path("matching/demands/<int:demand_id>/reevaluate-eligibility/", views.MatchingDemandReevaluateView.as_view(), name="matching-demand-reevaluate"),
    path("matching/admin-action-logs/", views.MatchingAdminActionLogView.as_view(), name="matching-admin-action-logs"),
    # Analytics
    path("matching/analytics/", MatchingAnalyticsView.as_view(), name="matching-analytics"),
]
