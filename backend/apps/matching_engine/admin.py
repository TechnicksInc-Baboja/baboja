from django.contrib import admin

from .models import (DemandMatchState, DemandStateLog, MatchingConfig,
                      MatchNotificationLog, MatchOfferTracking,
                      NotificationWave, NotificationWaveLog, Rule,
                      ScoreRecord, SellerMatchingStatus,
                      SellerTrustScore, TrustSnapshot)


@admin.register(Rule)
class RuleAdmin(admin.ModelAdmin):
    list_display = ("name", "metric", "weight", "is_active", "created_at")
    list_filter = ("metric", "is_active")
    ordering = ("-weight",)


@admin.register(ScoreRecord)
class ScoreRecordAdmin(admin.ModelAdmin):
    list_display = ("demand_id", "seller_id", "total_score", "is_notified", "created_at")
    list_filter = ("is_notified",)
    ordering = ("-total_score",)


@admin.register(NotificationWave)
class NotificationWaveAdmin(admin.ModelAdmin):
    list_display = ("demand_id", "wave_number", "status", "scheduled_at", "sent_count")
    list_filter = ("status",)
    ordering = ("-created_at",)


@admin.register(NotificationWaveLog)
class NotificationWaveLogAdmin(admin.ModelAdmin):
    list_display = ("wave", "seller_id", "delivered", "created_at")
    list_filter = ("delivered",)


@admin.register(TrustSnapshot)
class TrustSnapshotAdmin(admin.ModelAdmin):
    list_display = ("seller_id", "total_score", "completed_orders", "computed_at")
    ordering = ("-total_score",)


@admin.register(DemandStateLog)
class DemandStateLogAdmin(admin.ModelAdmin):
    list_display = ("demand_id", "event", "created_at")
    list_filter = ("event",)
    ordering = ("-created_at",)


@admin.register(DemandMatchState)
class DemandMatchStateAdmin(admin.ModelAdmin):
    list_display = ("demand_id", "status", "current_threshold", "cycle_count", "is_active", "last_run_at")
    list_filter = ("status", "is_active")


@admin.register(SellerTrustScore)
class SellerTrustScoreAdmin(admin.ModelAdmin):
    list_display = ("seller_id", "trust_score", "completed_orders", "dispute_count", "last_updated")
    ordering = ("-trust_score",)


@admin.register(SellerMatchingStatus)
class SellerMatchingStatusAdmin(admin.ModelAdmin):
    list_display = ("seller_id", "suspended", "banned", "under_investigation", "whitelisted", "updated_at")
    list_filter = ("suspended", "banned", "under_investigation", "whitelisted")
    search_fields = ("seller_id",)


@admin.register(MatchNotificationLog)
class MatchNotificationLogAdmin(admin.ModelAdmin):
    list_display = ("demand_id", "seller_id", "status", "threshold_used", "sent_at")
    list_filter = ("status",)


@admin.register(MatchOfferTracking)
class MatchOfferTrackingAdmin(admin.ModelAdmin):
    list_display = ("demand_id", "seller_id", "offer_status", "created_at")
    list_filter = ("offer_status",)


@admin.register(MatchingConfig)
class MatchingConfigAdmin(admin.ModelAdmin):
    list_display = ("id", "enable_ai_matching", "max_waves_per_demand", "sellers_per_wave")
