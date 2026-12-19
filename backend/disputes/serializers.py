import os

from django.db.models import Avg

from rest_framework import serializers

from marketplace.models import SellerReview
from .attachments import build_dispute_evidence_url
from .models import Dispute, DisputeAuditLog, DisputeEvidence

MAX_EVIDENCE_BYTES = 2 * 1024 * 1024
ALLOWED_EVIDENCE_EXTENSIONS = {
    ".jpg", ".jpeg", ".png", ".webp", ".gif", ".heic",
    ".pdf", ".doc", ".docx", ".txt",
}


class DisputeEvidenceSerializer(serializers.ModelSerializer):
    submitted_by = serializers.StringRelatedField(read_only=True)
    filename = serializers.SerializerMethodField()

    class Meta:
        model = DisputeEvidence
        fields = ("id", "dispute", "submitted_by", "file", "filename", "description", "created_at", "updated_at")
        read_only_fields = ("id", "dispute", "submitted_by", "filename", "created_at", "updated_at")

    def validate_file(self, value):
        if value.size > MAX_EVIDENCE_BYTES:
            raise serializers.ValidationError("Evidence files must be 2 MB or smaller.")
        ext = os.path.splitext(value.name)[1].lower()
        if ext not in ALLOWED_EVIDENCE_EXTENSIONS:
            allowed = ", ".join(sorted(ALLOWED_EVIDENCE_EXTENSIONS))
            raise serializers.ValidationError(
                f"Unsupported file type. Allowed types: {allowed}."
            )
        return value

    def get_filename(self, instance):
        return os.path.basename(instance.file.name) if instance.file else None

    def to_representation(self, instance):
        data = super().to_representation(instance)
        # Never hand out the raw /media/ path: evidence is private.
        data["file"] = (
            build_dispute_evidence_url(instance.id) if instance.file else None
        )
        return data


class DisputeSerializer(serializers.ModelSerializer):
    raised_by = serializers.StringRelatedField(read_only=True)
    evidence = DisputeEvidenceSerializer(many=True, read_only=True)
    resolved_by = serializers.StringRelatedField(read_only=True, allow_null=True)
    reviewed_by = serializers.StringRelatedField(read_only=True, allow_null=True)

    class Meta:
        model = Dispute
        fields = (
            "id", "order", "raised_by", "reason", "description",
            "status", "resolved_at",
            "resolution_type", "settled_amount_buyer", "settled_amount_seller",
            "resolved_by", "admin_notes", "reviewed_by",
            "evidence", "created_at", "updated_at",
        )
        read_only_fields = (
            "id", "raised_by", "status", "resolved_at",
            "resolution_type", "settled_amount_buyer", "settled_amount_seller",
            "resolved_by", "admin_notes", "reviewed_by",
            "evidence", "created_at", "updated_at",
        )


class DisputeCreateSerializer(serializers.ModelSerializer):
    class Meta:
        model = Dispute
        fields = ("id", "order", "reason", "description", "status", "created_at")
        read_only_fields = ("id", "status", "created_at")


class DisputeResolveSerializer(serializers.Serializer):
    resolution_type = serializers.ChoiceField(choices=Dispute.ResolutionType.choices)
    settled_amount_buyer = serializers.DecimalField(max_digits=12, decimal_places=2, required=False, allow_null=True)
    settled_amount_seller = serializers.DecimalField(max_digits=12, decimal_places=2, required=False, allow_null=True)
    admin_notes = serializers.CharField(required=False, allow_blank=True)

    def validate(self, attrs):
        resolution_type = attrs["resolution_type"]
        if resolution_type == Dispute.ResolutionType.SPLIT:
            buyer_amt = attrs.get("settled_amount_buyer")
            seller_amt = attrs.get("settled_amount_seller")
            if not buyer_amt or not seller_amt:
                raise serializers.ValidationError("Split requires both settled_amount_buyer and settled_amount_seller.")
            if buyer_amt <= 0 or seller_amt <= 0:
                raise serializers.ValidationError("Split amounts must be positive.")
        return attrs


class DisputeAuditLogSerializer(serializers.ModelSerializer):
    performed_by_email = serializers.EmailField(source="performed_by.email", read_only=True, allow_null=True)

    class Meta:
        model = DisputeAuditLog
        fields = ("id", "dispute", "action", "from_status", "to_status", "note", "performed_by", "performed_by_email", "created_at")
        read_only_fields = fields


class AdminDisputeListSerializer(serializers.ModelSerializer):
    order_number = serializers.CharField(source="order.order_number", read_only=True)
    escrow_id = serializers.SerializerMethodField()
    amount = serializers.SerializerMethodField()

    buyer_id = serializers.IntegerField(source="order.buyer.id", read_only=True)
    buyer_email = serializers.EmailField(source="order.buyer.email", read_only=True)
    buyer_name = serializers.SerializerMethodField()
    buyer_avatar = serializers.SerializerMethodField()

    seller_id = serializers.IntegerField(source="order.seller.id", read_only=True)
    seller_email = serializers.EmailField(source="order.seller.email", read_only=True)
    seller_name = serializers.SerializerMethodField()
    seller_avatar = serializers.SerializerMethodField()

    class Meta:
        model = Dispute
        fields = (
            "id", "order", "order_number", "escrow_id", "amount",
            "reason", "status", "priority",
            "buyer_id", "buyer_email", "buyer_name", "buyer_avatar",
            "seller_id", "seller_email", "seller_name", "seller_avatar",
            "created_at", "updated_at",
        )
        read_only_fields = fields

    def get_escrow_id(self, obj):
        escrow = getattr(obj.order, "escrow", None)
        return escrow.id if escrow else None

    def get_amount(self, obj):
        escrow = getattr(obj.order, "escrow", None)
        return str(escrow.amount) if escrow else None

    def get_buyer_name(self, obj):
        name = f"{obj.order.buyer.first_name} {obj.order.buyer.last_name}".strip()
        return name or obj.order.buyer.email

    def get_buyer_avatar(self, obj):
        request = self.context.get("request")
        if obj.order.buyer.avatar:
            if request:
                return request.build_absolute_uri(obj.order.buyer.avatar.url)
            return obj.order.buyer.avatar.url
        return None

    def get_seller_name(self, obj):
        name = f"{obj.order.seller.first_name} {obj.order.seller.last_name}".strip()
        return name or obj.order.seller.email

    def get_seller_avatar(self, obj):
        request = self.context.get("request")
        if obj.order.seller.avatar:
            if request:
                return request.build_absolute_uri(obj.order.seller.avatar.url)
            return obj.order.seller.avatar.url
        return None


class AdminDisputeDetailSerializer(serializers.ModelSerializer):
    order_number = serializers.CharField(source="order.order_number", read_only=True)
    order_status = serializers.CharField(source="order.status", read_only=True)

    escrow_id = serializers.SerializerMethodField()
    escrow_amount = serializers.SerializerMethodField()
    escrow_status = serializers.SerializerMethodField()

    buyer_id = serializers.IntegerField(source="order.buyer.id", read_only=True)
    buyer_email = serializers.EmailField(source="order.buyer.email", read_only=True)
    buyer_name = serializers.SerializerMethodField()
    buyer_avatar = serializers.SerializerMethodField()
    buyer_joined = serializers.DateTimeField(source="order.buyer.date_joined", read_only=True)

    seller_id = serializers.IntegerField(source="order.seller.id", read_only=True)
    seller_email = serializers.EmailField(source="order.seller.email", read_only=True)
    seller_name = serializers.SerializerMethodField()
    seller_avatar = serializers.SerializerMethodField()
    seller_joined = serializers.DateTimeField(source="order.seller.date_joined", read_only=True)
    seller_business_name = serializers.SerializerMethodField()
    seller_verification_status = serializers.SerializerMethodField()
    seller_overall_rating = serializers.SerializerMethodField()
    seller_total_reviews = serializers.SerializerMethodField()

    evidence = serializers.SerializerMethodField()
    audit_logs = DisputeAuditLogSerializer(many=True, read_only=True)
    escrow_audit_logs = serializers.SerializerMethodField()
    escrow_timestamps = serializers.SerializerMethodField()
    transactions = serializers.SerializerMethodField()
    conversation_messages = serializers.SerializerMethodField()

    class Meta:
        model = Dispute
        fields = (
            "id", "order", "order_number", "order_status",
            "raised_by", "reason", "description", "status", "priority",
            "resolution_type", "settled_amount_buyer", "settled_amount_seller",
            "resolved_by", "resolved_at", "admin_notes", "reviewed_by",
            "escrow_id", "escrow_amount", "escrow_status",
            "buyer_id", "buyer_email", "buyer_name", "buyer_avatar", "buyer_joined",
            "seller_id", "seller_email", "seller_name", "seller_avatar", "seller_joined",
            "seller_business_name", "seller_verification_status",
            "seller_overall_rating", "seller_total_reviews",
            "evidence", "audit_logs",
            "escrow_audit_logs", "escrow_timestamps",
            "transactions", "conversation_messages",
            "created_at", "updated_at",
        )
        read_only_fields = fields

    def get_escrow_id(self, obj):
        escrow = getattr(obj.order, "escrow", None)
        return escrow.id if escrow else None

    def get_escrow_amount(self, obj):
        escrow = getattr(obj.order, "escrow", None)
        return str(escrow.amount) if escrow else None

    def get_escrow_status(self, obj):
        escrow = getattr(obj.order, "escrow", None)
        return escrow.status if escrow else None

    def get_buyer_name(self, obj):
        name = f"{obj.order.buyer.first_name} {obj.order.buyer.last_name}".strip()
        return name or obj.order.buyer.email

    def get_buyer_avatar(self, obj):
        request = self.context.get("request")
        if obj.order.buyer.avatar:
            if request:
                return request.build_absolute_uri(obj.order.buyer.avatar.url)
            return obj.order.buyer.avatar.url
        return None

    def get_seller_name(self, obj):
        name = f"{obj.order.seller.first_name} {obj.order.seller.last_name}".strip()
        return name or obj.order.seller.email

    def get_seller_avatar(self, obj):
        request = self.context.get("request")
        if obj.order.seller.avatar:
            if request:
                return request.build_absolute_uri(obj.order.seller.avatar.url)
            return obj.order.seller.avatar.url
        return None

    def get_seller_business_name(self, obj):
        try:
            return obj.order.seller.seller_profile.business_name
        except:
            return None

    def get_seller_verification_status(self, obj):
        try:
            return obj.order.seller.seller_profile.verification_status
        except:
            return None

    def get_seller_overall_rating(self, obj):
        reviews = SellerReview.objects.filter(seller=obj.order.seller)
        agg = reviews.aggregate(avg=Avg("rating"))
        return round(agg["avg"], 2) if agg["avg"] else None

    def get_seller_total_reviews(self, obj):
        return SellerReview.objects.filter(seller=obj.order.seller).count()

    def get_evidence(self, obj):
        from .serializers import DisputeEvidenceSerializer
        return DisputeEvidenceSerializer(obj.evidence.all(), many=True, context=self.context).data

    def get_escrow_audit_logs(self, obj):
        from marketplace.serializers import EscrowAuditLogSerializer
        escrow = getattr(obj.order, "escrow", None)
        if not escrow:
            return []
        logs = escrow.audit_logs.all().order_by("-created_at")[:50]
        return EscrowAuditLogSerializer(logs, many=True).data

    def get_escrow_timestamps(self, obj):
        escrow = getattr(obj.order, "escrow", None)
        if not escrow:
            return {}
        return {
            "created_at": escrow.created_at,
            "verification_pending_at": escrow.verification_pending_at,
            "funded_at": escrow.funded_at,
            "locked_at": escrow.locked_at,
            "disputed_at": escrow.disputed_at,
            "under_review_at": escrow.under_review_at,
            "released_at": escrow.released_at,
            "refunded_at": escrow.refunded_at,
            "settled_at": escrow.settled_at,
            "cancelled_at": escrow.cancelled_at,
        }

    def get_transactions(self, obj):
        from transactions.models import Transaction
        order_num = obj.order.order_number
        txns = Transaction.objects.filter(reference=order_num).order_by("-created_at")[:50]
        from transactions.serializers import TransactionSerializer
        return TransactionSerializer(txns, many=True).data

    def get_conversation_messages(self, obj):
        # Conversation links to the Order directly (OneToOne, related_name
        # "conversation"); it is not reachable through the offer.
        conversation = getattr(obj.order, "conversation", None)
        if not conversation:
            return None
        msgs = conversation.messages.select_related("sender").all()
        from messaging.serializers import MessageSerializer
        return MessageSerializer(msgs, many=True, context=self.context).data


class AdminDisputeActionSerializer(serializers.Serializer):
    # The action is carried by the URL (``/<pk>/release/`` etc.), so it is
    # optional here. Requiring it in the body made every admin action fail
    # with "This field is required" even though the UI sent the action in the
    # path.
    action = serializers.ChoiceField(
        choices=["release", "refund", "partial_refund", "escalate"],
        required=False,
    )
    note = serializers.CharField(min_length=10)
    partial_refund_buyer = serializers.DecimalField(max_digits=12, decimal_places=2, required=False, allow_null=True)
    partial_refund_seller = serializers.DecimalField(max_digits=12, decimal_places=2, required=False, allow_null=True)
