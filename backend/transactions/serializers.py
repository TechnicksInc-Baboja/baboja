from decimal import Decimal

from rest_framework import serializers

from platform_settings.models import PlatformSetting

from .models import EscrowLedger, SellerContactAccess, Transaction, Wallet, WalletAuditLog


class TransactionSerializer(serializers.ModelSerializer):
    failure_reason = serializers.CharField(source="withdrawal_failure_reason", read_only=True)
    provider_status = serializers.CharField(source="withdrawal_provider_status", read_only=True)
    otp_required = serializers.SerializerMethodField()
    otp_sent_at = serializers.DateTimeField(source="withdrawal_otp_last_sent_at", read_only=True)

    class Meta:
        model = Transaction
        fields = (
            "id", "wallet", "type", "amount", "fee", "reference", "status",
            "failure_reason", "provider_status", "otp_required", "otp_sent_at",
            "created_at",
        )
        read_only_fields = fields

    def get_otp_required(self, obj):
        return (
            obj.type == Transaction.Type.WITHDRAWAL
            and obj.status == Transaction.Status.PENDING
            and obj.withdrawal_provider_status == "otp"
        )


class AdminWithdrawalOtpSerializer(serializers.Serializer):
    otp = serializers.RegexField(regex=r"^\d{4,10}$", write_only=True)


class WalletSerializer(serializers.ModelSerializer):
    transactions = serializers.SerializerMethodField()
    transactions_count = serializers.SerializerMethodField()

    class Meta:
        model = Wallet
        fields = ("id", "user", "balance", "status", "transactions", "transactions_count", "created_at", "updated_at")
        read_only_fields = fields

    def get_transactions(self, obj):
        recent = obj.transactions.order_by("-created_at", "-id")[:20]
        return TransactionSerializer(recent, many=True, context=self.context).data

    def get_transactions_count(self, obj):
        return obj.transactions.count()


class EscrowLedgerSerializer(serializers.ModelSerializer):
    class Meta:
        model = EscrowLedger
        fields = ("id", "escrow", "entry_type", "party", "amount", "balance_before", "balance_after", "reference", "description", "created_at")
        read_only_fields = fields


class WalletAuditLogSerializer(serializers.ModelSerializer):
    performed_by_email = serializers.EmailField(source="performed_by.email", read_only=True, allow_null=True)
    performed_by_name = serializers.CharField(source="performed_by.get_full_name", read_only=True, allow_null=True)

    class Meta:
        model = WalletAuditLog
        fields = ("id", "wallet", "action", "reason", "previous_balance", "new_balance", "performed_by", "performed_by_email", "performed_by_name", "created_at")
        read_only_fields = fields


class AdminWalletListSerializer(serializers.ModelSerializer):
    user_email = serializers.EmailField(source="user.email", read_only=True)
    user_full_name = serializers.CharField(source="user.get_full_name", read_only=True)
    user_avatar = serializers.ImageField(source="user.avatar", read_only=True)
    last_activity = serializers.SerializerMethodField()

    class Meta:
        model = Wallet
        fields = ("id", "user", "user_email", "user_full_name", "user_avatar", "balance", "status", "last_activity", "created_at", "updated_at")
        read_only_fields = fields

    def get_last_activity(self, obj):
        latest_tx = obj.transactions.order_by("-created_at").first()
        if latest_tx:
            return latest_tx.created_at
        latest_audit = obj.audit_logs.order_by("-created_at").first()
        if latest_audit:
            return latest_audit.created_at
        return obj.updated_at


class AdminWalletDetailSerializer(serializers.ModelSerializer):
    user_email = serializers.EmailField(source="user.email", read_only=True)
    user_full_name = serializers.CharField(source="user.get_full_name", read_only=True)
    user_avatar = serializers.ImageField(source="user.avatar", read_only=True)
    user_joined = serializers.DateTimeField(source="user.date_joined", read_only=True)
    user_is_buyer = serializers.BooleanField(source="user.is_buyer", read_only=True)
    user_is_seller = serializers.BooleanField(source="user.is_seller", read_only=True)
    admin_credit_fee_percent = serializers.SerializerMethodField()
    recent_transactions = serializers.SerializerMethodField()
    audit_logs = serializers.SerializerMethodField()
    transactions_count = serializers.SerializerMethodField()
    audit_logs_count = serializers.SerializerMethodField()

    class Meta:
        model = Wallet
        fields = (
            "id", "user", "user_email", "user_full_name", "user_avatar", "user_joined",
            "user_is_buyer", "user_is_seller",
            "balance", "status", "admin_credit_fee_percent",
            "locked_at", "locked_by",
            "frozen_at", "frozen_by",
            "withdrawals_suspended_at", "withdrawals_suspended_by",
            "recent_transactions", "transactions_count", "audit_logs", "audit_logs_count",
            "created_at", "updated_at",
        )
        read_only_fields = fields

    def get_recent_transactions(self, obj):
        recent = getattr(obj, "recent_transactions", None)
        if recent is None:
            recent = obj.transactions.order_by("-created_at", "-id")[:50]
        return TransactionSerializer(recent, many=True, context=self.context).data

    def get_transactions_count(self, obj):
        return obj.transactions.count()

    def get_audit_logs(self, obj):
        recent = getattr(obj, "recent_audit_logs", None)
        if recent is None:
            recent = obj.audit_logs.select_related("performed_by").order_by("-created_at", "-id")[:50]
        return WalletAuditLogSerializer(recent, many=True, context=self.context).data

    def get_audit_logs_count(self, obj):
        return obj.audit_logs.count()

    def get_admin_credit_fee_percent(self, obj):
        return PlatformSetting.get_value("wallet_admin_credit_fee_percent", "1.00")


class SellerContactAccessSerializer(serializers.ModelSerializer):
    class Meta:
        model = SellerContactAccess
        fields = ("id", "seller", "paid_at", "expires_at", "amount_paid")
        read_only_fields = fields


class AdminWalletActionSerializer(serializers.Serializer):
    reason = serializers.CharField(required=True, min_length=10)
    amount = serializers.DecimalField(max_digits=12, decimal_places=2, required=False)

    def validate_amount(self, value):
        if value < Decimal("0.01"):
            raise serializers.ValidationError("Amount must be at least 0.01.")
        return value
