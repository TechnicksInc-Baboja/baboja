from django.utils import timezone

from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from accounts.permissions import IsChief

from ..services.analytics_service import (
    compute_active_buyers,
    compute_avg_time_to_completion,
    compute_avg_time_to_first_offer,
    compute_buyer_engagement_rate,
    compute_buyer_repeat_rate,
    compute_match_success_rate,
    compute_matching_funnel,
    compute_offer_conversion_rate,
    compute_order_completion_rate,
    compute_seller_response_rate,
    compute_total_order_value,
    compute_trust_correlation,
)


class MatchingAnalyticsView(APIView):
    """Consolidated analytics endpoint for the matching engine.

    Returns all 9 metrics in a single response.
    Accepts `?period=7|30|90` (default 30, use `all` for no limit).
    """
    permission_classes = (IsChief,)
    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = "matching_admin"

    def get(self, request):
        period_param = request.query_params.get("period", "30")
        period_days = None if period_param in ("all", "0") else int(period_param)

        return Response({
            "period": period_param,
            "computed_at": timezone.now().isoformat(),
            "funnel": compute_matching_funnel(period_days),
            "success_rate": compute_match_success_rate(period_days),
            "offer_conversion": compute_offer_conversion_rate(period_days),
            "avg_time_to_offer": compute_avg_time_to_first_offer(period_days),
            "seller_response_rate": compute_seller_response_rate(period_days),
            "trust_correlation": compute_trust_correlation(period_days),
            "order_completion_rate": compute_order_completion_rate(period_days),
            "total_order_value": compute_total_order_value(period_days),
            "avg_time_to_completion": compute_avg_time_to_completion(period_days),
            "buyer_engagement_rate": compute_buyer_engagement_rate(period_days),
            "buyer_repeat_rate": compute_buyer_repeat_rate(period_days),
            "active_buyers": compute_active_buyers(period_days),
        })
