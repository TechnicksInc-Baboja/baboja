from django.db import models
from rest_framework import serializers

from .models import LoginLog, RiskActivityLog, RiskAlert, TrustScore, UserRisk


class TrustScoreSerializer(serializers.ModelSerializer):
    class Meta:
        model = TrustScore
        fields = ("user", "score", "completed_orders", "disputes_count", "cancellations_count", "updated_at")
        read_only_fields = fields


class LoginLogSerializer(serializers.ModelSerializer):
    class Meta:
        model = LoginLog
        fields = ("id", "user", "email_used", "ip_address", "user_agent", "status", "created_at")
        read_only_fields = fields


class RiskActivityLogSerializer(serializers.ModelSerializer):
    performed_by_email = serializers.EmailField(source="performed_by.email", read_only=True, allow_null=True)

    class Meta:
        model = RiskActivityLog
        fields = ("id", "user", "action", "performed_by", "performed_by_email", "note", "created_at")
        read_only_fields = fields


class RiskAlertSerializer(serializers.ModelSerializer):
    user_email = serializers.EmailField(source="user.email", read_only=True, allow_null=True)
    user_name = serializers.SerializerMethodField()

    class Meta:
        model = RiskAlert
        fields = ("id", "user", "user_email", "user_name", "title", "description", "severity", "status", "resolved_by", "resolved_at", "created_at")
        read_only_fields = ("id", "user", "user_email", "user_name", "title", "description", "severity", "status", "created_at")

    def get_user_name(self, obj):
        if not obj.user:
            return None
        name = f"{obj.user.first_name} {obj.user.last_name}".strip()
        return name or obj.user.email


class AdminUserRiskListSerializer(serializers.ModelSerializer):
    user_id = serializers.IntegerField(source="user.id", read_only=True)
    user_email = serializers.EmailField(source="user.email", read_only=True)
    user_name = serializers.SerializerMethodField()
    user_avatar = serializers.SerializerMethodField()
    user_role = serializers.SerializerMethodField()
    user_is_verified = serializers.BooleanField(source="user.is_verified", read_only=True)
    user_account_status = serializers.CharField(source="user.account_status", read_only=True)
    user_last_login = serializers.DateTimeField(source="user.last_login", read_only=True)
    trust_score_value = serializers.SerializerMethodField()
    wallet_status = serializers.SerializerMethodField()
    wallet_balance = serializers.SerializerMethodField()

    class Meta:
        model = UserRisk
        fields = (
            "id", "user_id", "user_email", "user_name", "user_avatar",
            "user_role", "user_is_verified", "user_account_status", "user_last_login",
            "risk_score", "investigation_status", "flagged_at", "flagged_by",
            "multiple_accounts_detected", "excessive_disputes",
            "trust_score_value", "wallet_status", "wallet_balance",
            "created_at", "updated_at",
        )
        read_only_fields = fields

    def get_user_name(self, obj):
        name = f"{obj.user.first_name} {obj.user.last_name}".strip()
        return name or obj.user.email

    def get_user_avatar(self, obj):
        request = self.context.get("request")
        if obj.user.avatar:
            if request:
                return request.build_absolute_uri(obj.user.avatar.url)
            return obj.user.avatar.url
        return None

    def get_user_role(self, obj):
        if obj.user.is_buyer:
            return "buyer"
        if obj.user.is_seller:
            return "seller"
        return "admin"

    def get_trust_score_value(self, obj):
        try:
            return obj.user.trust_score.score
        except:
            return None

    def get_wallet_status(self, obj):
        try:
            return obj.user.wallet.status
        except:
            return None

    def get_wallet_balance(self, obj):
        try:
            return str(obj.user.wallet.balance)
        except:
            return None


class AdminUserRiskDetailSerializer(serializers.ModelSerializer):
    user_id = serializers.IntegerField(source="user.id", read_only=True)
    user_email = serializers.EmailField(source="user.email", read_only=True)
    user_name = serializers.SerializerMethodField()
    user_avatar = serializers.SerializerMethodField()
    user_role = serializers.SerializerMethodField()
    user_is_verified = serializers.BooleanField(source="user.is_verified", read_only=True)
    user_account_status = serializers.CharField(source="user.account_status", read_only=True)
    user_joined = serializers.DateTimeField(source="user.date_joined", read_only=True)
    user_last_login = serializers.DateTimeField(source="user.last_login", read_only=True)

    seller_business_name = serializers.SerializerMethodField()
    seller_verification_status = serializers.SerializerMethodField()

    trust_score_value = serializers.SerializerMethodField()
    trust_score_completed = serializers.SerializerMethodField()
    trust_score_disputes = serializers.SerializerMethodField()
    trust_score_cancellations = serializers.SerializerMethodField()

    wallet_status = serializers.SerializerMethodField()
    wallet_balance = serializers.SerializerMethodField()
    wallet_id = serializers.SerializerMethodField()
    wallet_audit_logs = serializers.SerializerMethodField()

    login_logs = serializers.SerializerMethodField()
    recent_transactions = serializers.SerializerMethodField()
    dispute_count = serializers.SerializerMethodField()
    alerts = RiskAlertSerializer(many=True, read_only=True, source="user.risk_alerts")
    activity_logs = RiskActivityLogSerializer(many=True, read_only=True, source="user.risk_activity_logs")

    class Meta:
        model = UserRisk
        fields = (
            "id", "user_id", "user_email", "user_name", "user_avatar",
            "user_role", "user_is_verified", "user_account_status",
            "user_joined", "user_last_login",
            "seller_business_name", "seller_verification_status",
            "risk_score", "investigation_status", "investigation_note",
            "flagged_at", "flagged_by", "last_reviewed_at", "last_reviewed_by",
            "multiple_accounts_detected", "excessive_disputes",
            "trust_score_value", "trust_score_completed", "trust_score_disputes", "trust_score_cancellations",
            "wallet_id", "wallet_status", "wallet_balance", "wallet_audit_logs",
            "login_logs", "recent_transactions", "dispute_count",
            "alerts", "activity_logs",
            "created_at", "updated_at",
        )
        read_only_fields = fields

    def get_user_name(self, obj):
        name = f"{obj.user.first_name} {obj.user.last_name}".strip()
        return name or obj.user.email

    def get_user_avatar(self, obj):
        request = self.context.get("request")
        if obj.user.avatar:
            if request:
                return request.build_absolute_uri(obj.user.avatar.url)
            return obj.user.avatar.url
        return None

    def get_user_role(self, obj):
        if obj.user.is_buyer:
            return "buyer"
        if obj.user.is_seller:
            return "seller"
        return "admin"

    def get_seller_business_name(self, obj):
        try:
            return obj.user.seller_profile.business_name
        except:
            return None

    def get_seller_verification_status(self, obj):
        try:
            return obj.user.seller_profile.verification_status
        except:
            return None

    def get_trust_score_value(self, obj):
        try:
            return obj.user.trust_score.score
        except:
            return None

    def get_trust_score_completed(self, obj):
        try:
            return obj.user.trust_score.completed_orders
        except:
            return None

    def get_trust_score_disputes(self, obj):
        try:
            return obj.user.trust_score.disputes_count
        except:
            return None

    def get_trust_score_cancellations(self, obj):
        try:
            return obj.user.trust_score.cancellations_count
        except:
            return None

    def get_wallet_id(self, obj):
        try:
            return obj.user.wallet.id
        except:
            return None

    def get_wallet_status(self, obj):
        try:
            return obj.user.wallet.status
        except:
            return None

    def get_wallet_balance(self, obj):
        try:
            return str(obj.user.wallet.balance)
        except:
            return None

    def get_wallet_audit_logs(self, obj):
        try:
            from transactions.serializers import WalletAuditLogSerializer
            return WalletAuditLogSerializer(obj.user.wallet.audit_logs.all().order_by("-created_at")[:20], many=True).data
        except:
            return []

    def get_login_logs(self, obj):
        return LoginLogSerializer(obj.user.login_logs.all().order_by("-created_at")[:20], many=True).data

    def get_recent_transactions(self, obj):
        try:
            from transactions.serializers import TransactionSerializer
            return TransactionSerializer(obj.user.wallet.transactions.all().order_by("-created_at")[:20], many=True).data
        except:
            return []

    def get_dispute_count(self, obj):
        from disputes.models import Dispute
        return Dispute.objects.filter(
            models.Q(order__buyer=obj.user) | models.Q(order__seller=obj.user)
        ).count()


class AdminRiskActionSerializer(serializers.Serializer):
    action = serializers.ChoiceField(choices=[
        "suspend", "lock_wallet", "investigate", "mark_safe", "escalate",
    ])
    note = serializers.CharField(min_length=10)


class AdminRiskAlertActionSerializer(serializers.Serializer):
    note = serializers.CharField(required=False, allow_blank=True)
