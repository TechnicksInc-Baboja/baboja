from django.contrib.auth import get_user_model
from rest_framework import serializers

from ..models import (AdminActionLog, AiEmbeddingError,
                      BuyerMatchingStatus, DemandMatchState, DemandSellerExclusion,
                      DemandStateLog, MatchingConfig, MatchNotificationLog,
                      MatchOfferTracking, NotificationWave,
                      NotificationWaveLog, Rule, ScoreRecord,
                      SellerMatchingStatus, SellerTrustScore,
                      TrustSnapshot)


class RuleSerializer(serializers.ModelSerializer):
    class Meta:
        model = Rule
        fields = ("id", "name", "metric", "weight", "is_active", "created_at", "updated_at")
        read_only_fields = ("id", "created_at", "updated_at")


class ScoreRecordSerializer(serializers.ModelSerializer):
    class Meta:
        model = ScoreRecord
        fields = (
            "id", "demand_id", "seller_id", "buyer_id",
            "total_score", "ai_score", "rule_scores",
            "is_notified", "notified_at", "created_at",
        )
        read_only_fields = ("id", "created_at", "updated_at")


class NotificationWaveSerializer(serializers.ModelSerializer):
    class Meta:
        model = NotificationWave
        fields = (
            "id", "demand_id", "wave_number", "status",
            "min_score", "max_sellers", "delay_minutes",
            "sent_count", "scheduled_at", "sent_at", "created_at",
        )
        read_only_fields = ("id", "sent_count", "scheduled_at", "sent_at", "created_at")


class NotificationWaveLogSerializer(serializers.ModelSerializer):
    class Meta:
        model = NotificationWaveLog
        fields = (
            "id", "wave", "seller_id", "score_record",
            "notification_id", "delivered", "error_message", "created_at",
        )
        read_only_fields = ("id", "created_at")


class TrustSnapshotSerializer(serializers.ModelSerializer):
    class Meta:
        model = TrustSnapshot
        fields = (
            "id", "seller_id", "total_score",
            "completed_orders", "on_time_delivery_rate",
            "avg_response_time_hours", "dispute_rate",
            "factors", "computed_at",
        )
        read_only_fields = ("id", "computed_at")


class DemandMatchStateSerializer(serializers.ModelSerializer):
    class Meta:
        model = DemandMatchState
        fields = "__all__"
        read_only_fields = ("id", "created_at", "updated_at", "cycle_count", "is_active")


class DemandStateLogSerializer(serializers.ModelSerializer):
    class Meta:
        model = DemandStateLog
        fields = ("id", "demand_id", "event", "metadata", "created_at")
        read_only_fields = ("id", "created_at")


class SellerTrustScoreSerializer(serializers.ModelSerializer):
    class Meta:
        model = SellerTrustScore
        fields = "__all__"
        read_only_fields = ("id", "last_updated")


class MatchNotificationLogSerializer(serializers.ModelSerializer):
    class Meta:
        model = MatchNotificationLog
        fields = "__all__"
        read_only_fields = ("id", "sent_at")


class MatchOfferTrackingSerializer(serializers.ModelSerializer):
    class Meta:
        model = MatchOfferTracking
        fields = "__all__"
        read_only_fields = ("id", "created_at", "updated_at")


class SellerMatchingStatusSerializer(serializers.ModelSerializer):
    class Meta:
        model = SellerMatchingStatus
        fields = "__all__"
        read_only_fields = ("id", "created_at", "updated_at")

    def validate_seller_id(self, value):
        if not get_user_model().objects.filter(pk=value).exists():
            raise serializers.ValidationError("No user exists with this ID.")
        return value


class AdminActionLogSerializer(serializers.ModelSerializer):
    admin_email = serializers.EmailField(source="admin.email", read_only=True)

    class Meta:
        model = AdminActionLog
        fields = (
            "id", "admin", "admin_email", "action", "target_type",
            "target_id", "reason", "metadata", "created_at",
        )
        read_only_fields = ("id", "created_at")


class DemandSellerExclusionSerializer(serializers.ModelSerializer):
    excluded_by_email = serializers.EmailField(
        source="excluded_by.email", read_only=True)

    class Meta:
        model = DemandSellerExclusion
        fields = (
            "id", "demand_id", "seller_id", "reason", "excluded_by",
            "excluded_by_email", "created_at",
        )
        read_only_fields = ("id", "created_at")


class AiEmbeddingErrorSerializer(serializers.ModelSerializer):
    class Meta:
        model = AiEmbeddingError
        fields = ("id", "backend", "context", "ref_id", "message", "created_at")
        read_only_fields = ("id", "created_at")


class BuyerMatchingStatusSerializer(serializers.ModelSerializer):
    buyer_email = serializers.EmailField(source="buyer.email", read_only=True)
    buyer_name = serializers.SerializerMethodField()

    class Meta:
        model = BuyerMatchingStatus
        fields = "__all__"
        read_only_fields = ("id", "created_at", "updated_at")

    def get_buyer_name(self, obj):
        first = obj.buyer.first_name
        last = obj.buyer.last_name
        if first or last:
            return f"{first} {last}".strip()
        return obj.buyer.email


class MatchingConfigSerializer(serializers.ModelSerializer):
    WEIGHT_FIELDS = (
        "weight_trust", "weight_feedback", "weight_delivery",
        "weight_response", "weight_subscription", "weight_category_fit",
        "weight_location", "weight_budget", "weight_completion",
        "weight_workload", "weight_availability",
    )

    class Meta:
        model = MatchingConfig
        fields = (
            "id", "enable_ai_matching", "enable_wave_notifications",
            "auto_match_enabled", "auto_match_min_score",
            "max_waves_per_demand", "wave_interval_minutes",
            "sellers_per_wave", "trust_score_decay_days",
            # Matching controls
            "matching_enabled", "matching_paused",
            "threshold_default", "threshold_min", "wave_interval_hours",
            # Trust weights
            "review_impact_weight", "dispute_penalty_weight",
            "fraud_penalty_weight",
            # AI controls
            "embedding_model", "similarity_weight",
            "semantic_matching_enabled",
            # Scoring v2 weights (supplier recommendation factors)
            "weight_trust", "weight_feedback", "weight_delivery",
            "weight_response", "weight_subscription", "weight_category_fit",
            "weight_location", "weight_budget", "weight_completion",
            "weight_workload", "weight_availability",
            # Phase 10: global evaluation switches
            "capacity_evaluation_enabled", "geographic_evaluation_enabled",
            "reputation_ranking_enabled",
            # Phase 10: progressive wave settings
            "threshold_reduction", "reminder_policy", "min_threshold_policy",
            # Phase 10: supplier eligibility controls
            "min_trust_score", "require_identity_verified",
            "require_active_subscription", "restricted_regions",
            "budget_tolerance_percent", "require_capacity_data",
            "partial_fulfilment_default",
            # Notification controls
            "notif_push_enabled", "notif_email_enabled",
            "notif_rate_limit_per_hour", "notif_spam_mode",
            "updated_at",
        )
        read_only_fields = (
            "id", "updated_at",
            # matching_paused is driven by the dedicated pause/resume
            # actions so pause reasons stay auditable.
            "matching_paused",
        )

    def _decimal(self, value, field):
        try:
            return float(value)
        except (TypeError, ValueError):
            self.fail_invalid(field, "must be a number")
            return 0.0

    def fail_invalid(self, field, message):
        raise serializers.ValidationError({field: message})

    # ── Field-level validation (phase 10 B/C/D) ─────────────────────────

    def validate_weight_trust(self, value):
        return self._validate_weight(value)

    def validate_weight_feedback(self, value):
        return self._validate_weight(value)

    def validate_weight_delivery(self, value):
        return self._validate_weight(value)

    def validate_weight_response(self, value):
        return self._validate_weight(value)

    def validate_weight_subscription(self, value):
        return self._validate_weight(value)

    def validate_weight_category_fit(self, value):
        return self._validate_weight(value)

    def validate_weight_location(self, value):
        return self._validate_weight(value)

    def validate_weight_budget(self, value):
        return self._validate_weight(value)

    def validate_weight_completion(self, value):
        return self._validate_weight(value)

    def validate_weight_workload(self, value):
        return self._validate_weight(value)

    def validate_weight_availability(self, value):
        return self._validate_weight(value)

    def _validate_weight(self, value):
        if value < 0 or value > 1:
            raise serializers.ValidationError(
                "Weight must be between 0 and 1 (fraction of 100%).")
        return value

    def validate_embedding_model(self, value):
        allowed = {m["value"] for m in SUPPORTED_EMBEDDING_MODELS}
        if value not in allowed:
            raise serializers.ValidationError(
                "Unsupported embedding model. Supported: "
                + ", ".join(sorted(allowed)))
        return value

    def validate_restricted_regions(self, value):
        value = (value or "").strip()
        if len(value) > 500:
            raise serializers.ValidationError(
                "restricted_regions must be at most 500 characters.")
        return value

    def validate(self, attrs):
        data = dict(attrs)
        if self.instance:
            for f in self.WEIGHT_FIELDS:
                if f not in data:
                    data[f] = getattr(self.instance, f)

        # ── Enabled weights must total 100% (phase 10 B) ────────────────
        weights = [self._decimal(data.get(f, 0), f) for f in self.WEIGHT_FIELDS]
        similarity = self._decimal(
            attrs.get("similarity_weight", getattr(self.instance, "similarity_weight", 0.4)),
            "similarity_weight",
        )
        total = similarity + sum(weights)
        if any(w > 0 or similarity > 0 for w in weights) and abs(total - 1.0) > 0.005:
            raise serializers.ValidationError({
                "weights": (
                    f"Enabled scoring weights must total 100% "
                    f"(1.00). Current total: {total:.2f}. Adjust the "
                    f"weights or set unused weights to 0."
                ),
                "weight_total": round(total, 4),
            })

        # ── Progressive wave settings coherence (phase 10 C) ────────────
        default_th = self._decimal(
            attrs.get("threshold_default", getattr(self.instance, "threshold_default", 0.90)),
            "threshold_default",
        )
        min_th = self._decimal(
            attrs.get("threshold_min", getattr(self.instance, "threshold_min", 0.50)),
            "threshold_min",
        )
        reduction = self._decimal(
            attrs.get("threshold_reduction", getattr(self.instance, "threshold_reduction", 0.05)),
            "threshold_reduction",
        )
        if not (0 < default_th <= 1):
            raise serializers.ValidationError({
                "threshold_default": "Must be between 0 and 1."})
        if not (0 < min_th <= 1):
            raise serializers.ValidationError({
                "threshold_min": "Must be between 0 and 1."})
        if min_th > default_th:
            raise serializers.ValidationError({
                "threshold_min": (
                    "Minimum threshold cannot exceed the initial "
                    "threshold.")})
        if not (0 < reduction <= 0.5):
            raise serializers.ValidationError({
                "threshold_reduction": (
                    "Reduction must be greater than 0 and at most 0.5 "
                    "(0.05 = 5 percentage points).")})
        if min_th and default_th - min_th < reduction:
            raise serializers.ValidationError({
                "threshold_reduction": (
                    "Threshold reduction is larger than the gap between "
                    "the initial and minimum thresholds.")})

        min_trust = attrs.get(
            "min_trust_score", getattr(self.instance, "min_trust_score", 0))
        if min_trust is not None and not (0 <= float(min_trust) <= 100):
            raise serializers.ValidationError({
                "min_trust_score": "Must be between 0 and 100."})
        return attrs


# Phase 10 (E): the only embedding models the admin UI may select.
# Provider secrets are NEVER part of any response — the AIClient reads
# keys from Django settings only.
SUPPORTED_EMBEDDING_MODELS = [
    {"value": "all-MiniLM-L6-v2", "label": "all-MiniLM-L6-v2 (384d, local)"},
    {"value": "intfloat/e5-small-v2", "label": "intfloat/e5-small-v2 (384d, local)"},
    {"value": "BAAI/bge-small-en-v1.5", "label": "BAAI/bge-small-en-v1.5 (384d, local)"},
]
