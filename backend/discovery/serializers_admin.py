"""Admin input validation for discovery controls (Section 13)."""
import math

from rest_framework import serializers

from .config import WEIGHT_DEFAULTS

MAX_WEIGHT_VALUE = 1_000_000
SUPPORTED_REEL_FORMATS = {"mp4", "webm", "mov"}

TRENDING_WEIGHT_FIELDS = (
    "trending_engagement_weight",
    "trending_unique_weight",
    "trending_offer_weight",
    "trending_growth_weight",
    "trending_freshness_weight",
)


class DiscoverySettingsSerializer(serializers.Serializer):
    """Partial update validation; unknown fields are rejected upstream."""

    feed_enabled = serializers.BooleanField(required=False)
    explore_enabled = serializers.BooleanField(required=False)
    stories_enabled = serializers.BooleanField(required=False)
    reels_enabled = serializers.BooleanField(required=False)

    # Section 20 feature flags and controlled rollout.
    ranking_enabled = serializers.BooleanField(required=False)
    ranking_rollout_percent = serializers.IntegerField(
        required=False, min_value=0, max_value=100,
    )
    behavioural_personalisation_enabled = serializers.BooleanField(required=False)
    trending_demands_enabled = serializers.BooleanField(required=False)

    trending_engagement_weight = serializers.FloatField(required=False, min_value=0)
    trending_unique_weight = serializers.FloatField(required=False, min_value=0)
    trending_offer_weight = serializers.FloatField(required=False, min_value=0)
    trending_growth_weight = serializers.FloatField(required=False, min_value=0)
    trending_freshness_weight = serializers.FloatField(required=False, min_value=0)
    recent_window_hours = serializers.IntegerField(required=False, min_value=1, max_value=8760)
    growth_window_hours = serializers.IntegerField(required=False, min_value=1, max_value=8760)
    freshness_half_life_hours = serializers.IntegerField(required=False, min_value=1, max_value=8760)
    max_trending_candidates = serializers.IntegerField(required=False, min_value=1, max_value=10000)
    min_trending_engagement = serializers.IntegerField(required=False, min_value=0, max_value=1000)

    diversity_enabled = serializers.BooleanField(required=False)
    diversity_soft_cap = serializers.IntegerField(required=False, min_value=1, max_value=100)
    diversity_penalty = serializers.FloatField(required=False, min_value=0, max_value=1000)
    diversity_exploration_ratio = serializers.FloatField(required=False, min_value=0, max_value=1)

    notifications_enabled = serializers.BooleanField(required=False)
    notification_daily_cap = serializers.IntegerField(required=False, min_value=1, max_value=1000)
    notification_recipient_limit = serializers.IntegerField(required=False, min_value=1, max_value=10000)
    notify_new_demand = serializers.BooleanField(required=False)
    notify_new_story = serializers.BooleanField(required=False)
    notify_new_reel = serializers.BooleanField(required=False)
    notify_demand_activity = serializers.BooleanField(required=False)
    notify_demand_updates = serializers.BooleanField(required=False)

    feed_buyer_weights = serializers.JSONField(required=False)
    feed_buyer_cold_weights = serializers.JSONField(required=False)
    feed_seller_weights = serializers.JSONField(required=False)
    feed_anonymous_weights = serializers.JSONField(required=False)
    explore_weights = serializers.JSONField(required=False)
    story_weights = serializers.JSONField(required=False)
    reel_weights = serializers.JSONField(required=False)
    story_freshness_half_life_hours = serializers.FloatField(required=False, min_value=1, max_value=8760)
    reel_freshness_half_life_hours = serializers.FloatField(required=False, min_value=1, max_value=8760)

    reel_max_upload_mb = serializers.IntegerField(required=False, min_value=1, max_value=500)
    reel_max_duration_seconds = serializers.IntegerField(required=False, min_value=1, max_value=600)
    reel_allowed_video_formats = serializers.JSONField(required=False)

    visibility_min_budget = serializers.DecimalField(
        required=False, max_digits=12, decimal_places=2, min_value=0,
    )
    visibility_max_demand_age_days = serializers.IntegerField(
        required=False, min_value=0, max_value=3650,
    )

    # Never below the 30-day ranking window, so tuning retention can only
    # shrink history analytics reads, never recommendations.
    interaction_retention_days = serializers.IntegerField(
        required=False, min_value=31, max_value=3650,
    )
    event_retention_days = serializers.IntegerField(
        required=False, min_value=31, max_value=3650,
    )

    # Story duration lives in PlatformSetting, not DiscoveryConfig, but it is
    # part of the same administrative surface.
    story_expiry_hours = serializers.IntegerField(required=False, min_value=1, max_value=168)

    def validate(self, attrs):
        for field, allowed in WEIGHT_DEFAULTS.items():
            if field in attrs:
                attrs[field] = self._validate_weights(field, attrs[field], tuple(allowed))
        if "reel_allowed_video_formats" in attrs:
            attrs["reel_allowed_video_formats"] = self._validate_formats(
                attrs["reel_allowed_video_formats"],
            )
        return attrs

    @staticmethod
    def _validate_weights(field, raw, allowed):
        if not isinstance(raw, dict):
            raise serializers.ValidationError({
                field: "Send an object of weight names to numbers.",
            })
        unknown = sorted(set(raw) - set(allowed))
        if unknown:
            raise serializers.ValidationError({
                field: f"Unknown weight names: {', '.join(unknown)}.",
            })
        missing = sorted(set(allowed) - set(raw))
        if missing:
            raise serializers.ValidationError({
                field: (
                    "Send every weight in this group so the total can be "
                    f"normalised. Missing: {', '.join(missing)}."
                ),
            })
        cleaned = {}
        for key, value in raw.items():
            if isinstance(value, bool) or not isinstance(value, (int, float)):
                raise serializers.ValidationError({
                    field: f"Weight '{key}' must be a number.",
                })
            number = float(value)
            if not math.isfinite(number) or number < 0 or number > MAX_WEIGHT_VALUE:
                raise serializers.ValidationError({
                    field: f"Weight '{key}' must be between 0 and {MAX_WEIGHT_VALUE}.",
                })
            cleaned[key] = number
        total = sum(cleaned.values())
        if total <= 0:
            raise serializers.ValidationError({
                field: "At least one weight must be greater than zero.",
            })
        return {key: round(value / total, 6) for key, value in cleaned.items()}

    @staticmethod
    def _validate_formats(raw):
        if not isinstance(raw, (list, tuple)):
            raise serializers.ValidationError({
                "reel_allowed_video_formats": "Send a list of file extensions.",
            })
        cleaned = []
        for item in raw:
            extension = str(item).strip().lower().lstrip(".")
            if not extension:
                continue
            if extension not in SUPPORTED_REEL_FORMATS:
                supported = ", ".join(sorted(SUPPORTED_REEL_FORMATS))
                raise serializers.ValidationError({
                    "reel_allowed_video_formats": (
                        f"Unsupported format '{extension}'. Use: {supported}."
                    ),
                })
            if extension not in cleaned:
                cleaned.append(extension)
        if not cleaned:
            raise serializers.ValidationError({
                "reel_allowed_video_formats": "Allow at least one video format.",
            })
        return cleaned


class ReportReviewSerializer(serializers.Serializer):
    action = serializers.ChoiceField(choices=("dismiss", "remove"))
    note = serializers.CharField(required=False, allow_blank=True, max_length=500)


class ContentActionSerializer(serializers.Serializer):
    action = serializers.ChoiceField(choices=("suspend", "restore", "remove"))
    note = serializers.CharField(required=False, allow_blank=True, max_length=500)
