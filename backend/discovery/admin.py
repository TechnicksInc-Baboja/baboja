from django.contrib import admin

from .models import (
    DemandInteraction,
    DiscoveryConfig,
    DiscoveryEvent,
    RecommendationPreference,
)


@admin.register(DiscoveryConfig)
class DiscoveryConfigAdmin(admin.ModelAdmin):
    list_display = (
        "id",
        "recent_window_hours",
        "growth_window_hours",
        "freshness_half_life_hours",
        "diversity_enabled",
        "diversity_exploration_ratio",
        "notifications_enabled",
        "notification_daily_cap",
        "feed_enabled",
        "ranking_enabled",
        "ranking_rollout_percent",
        "explore_enabled",
        "stories_enabled",
        "reels_enabled",
        "behavioural_personalisation_enabled",
        "trending_demands_enabled",
        "reel_max_upload_mb",
        "reel_max_duration_seconds",
        "visibility_min_budget",
        "visibility_max_demand_age_days",
        "updated_at",
    )
    readonly_fields = ("updated_at",)
    fieldsets = (
        ("Trending", {"fields": (
            "trending_engagement_weight", "trending_unique_weight",
            "trending_offer_weight", "trending_growth_weight",
            "trending_freshness_weight", "recent_window_hours",
            "growth_window_hours", "freshness_half_life_hours",
            "max_trending_candidates", "min_trending_engagement",
        )}),
        ("Ranking weights", {"fields": (
            "feed_buyer_weights", "feed_buyer_cold_weights",
            "feed_seller_weights", "feed_anonymous_weights",
            "explore_weights", "story_weights", "reel_weights",
            "story_freshness_half_life_hours",
            "reel_freshness_half_life_hours",
        )}),
        ("Diversity", {"fields": (
            "diversity_enabled", "diversity_soft_cap", "diversity_penalty",
            "diversity_exploration_ratio",
        )}),
        ("Feature flags and rollout", {"fields": (
            "feed_enabled", "ranking_enabled", "ranking_rollout_percent",
            "explore_enabled", "stories_enabled", "reels_enabled",
            "behavioural_personalisation_enabled", "trending_demands_enabled",
        )}),
        ("Availability and uploads", {"fields": (
            "reel_max_upload_mb", "reel_max_duration_seconds",
            "reel_allowed_video_formats",
        )}),
        ("Visibility", {"fields": (
            "visibility_min_budget", "visibility_max_demand_age_days",
        )}),
        ("Retention", {"fields": (
            "interaction_retention_days", "event_retention_days",
        )}),
        ("Notifications", {"fields": (
            "notifications_enabled", "notification_daily_cap",
            "notification_recipient_limit", "notify_new_demand",
            "notify_new_story", "notify_new_reel", "notify_demand_activity",
            "notify_demand_updates",
        )}),
        ("Timestamps", {"fields": ("updated_at",)}),
    )


@admin.register(DemandInteraction)
class DemandInteractionAdmin(admin.ModelAdmin):
    list_display = ("demand", "kind", "actor_key", "created_at")
    list_filter = ("kind",)
    search_fields = ("demand__title", "actor_key")
    readonly_fields = ("actor_key", "day_bucket", "created_at")


@admin.register(DiscoveryEvent)
class DiscoveryEventAdmin(admin.ModelAdmin):
    list_display = ("event_type", "object_type", "object_id", "user", "created_at")
    list_filter = ("event_type", "object_type")
    readonly_fields = ("actor_key", "dedupe_key", "created_at")


@admin.register(RecommendationPreference)
class RecommendationPreferenceAdmin(admin.ModelAdmin):
    list_display = ("user", "personalisation_enabled", "reset_at", "updated_at")
    list_filter = ("personalisation_enabled",)
    search_fields = ("user__email",)
    readonly_fields = ("updated_at",)
