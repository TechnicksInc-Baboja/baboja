from decimal import Decimal

from django.conf import settings
from django.core.validators import MaxValueValidator, MinValueValidator
from django.db import models
from django.db.models import Q

from common.models import TimestampedModel
from common.uploads import buyer_request_image_upload_to, offer_attachment_upload_to

User = settings.AUTH_USER_MODEL


class OrderStatus(models.TextChoices):
    PENDING_PAYMENT = "pending_payment", "Pending Payment"
    ESCROW_FUNDED = "escrow_funded", "Escrow Funded"
    PROCESSING = "processing", "Processing"
    READY_FOR_DELIVERY = "ready_for_delivery", "Ready for Delivery"
    SHIPPED = "shipped", "Shipped"
    DELIVERED = "delivered", "Delivered"
    AWAITING_BUYER_CONFIRMATION = "awaiting_buyer_confirmation", "Awaiting Buyer Confirmation"
    RELEASED = "released", "Released"
    COMPLETED = "completed", "Completed"
    CANCELLED = "cancelled", "Cancelled"
    REFUNDED = "refunded", "Refunded"
    DISPUTED = "disputed", "Disputed"
    FROZEN = "frozen", "Frozen"
    PAUSED = "paused", "Paused"


class EscrowStatus(models.TextChoices):
    PENDING = "pending", "Pending"
    VERIFICATION_PENDING = "verification_pending", "Verification Pending"
    VERIFIED = "verified", "Verified"
    FUNDED = "funded", "Funded"
    LOCKED = "locked", "Locked"
    DISPUTED = "disputed", "Disputed"
    UNDER_REVIEW = "under_review", "Under Review"
    RELEASED = "released", "Released"
    REFUNDED = "refunded", "Refunded"
    SETTLED = "settled", "Settled"
    CANCELLED = "cancelled", "Cancelled"


class Category(TimestampedModel):
    name = models.CharField(max_length=120)
    slug = models.SlugField(unique=True, db_index=True)
    parent = models.ForeignKey(
        "self", null=True, blank=True, on_delete=models.PROTECT,
        related_name="children",
        help_text="Parent category; categories may be nested to any depth",
    )
    description = models.TextField(blank=True)
    display_order = models.PositiveIntegerField(default=0)
    icon = models.CharField(max_length=80, blank=True)
    image_url = models.URLField(max_length=500, blank=True)
    is_active = models.BooleanField(default=True)

    class Meta:
        ordering = ("display_order", "name")
        verbose_name_plural = "categories"

    def clean(self):
        from django.core.exceptions import ValidationError

        current = self.parent
        seen = set()
        while current is not None:
            if current is self or (self.pk and current.pk == self.pk):
                raise ValidationError({"parent": "A category cannot be its own ancestor."})
            if current.pk in seen:
                raise ValidationError({"parent": "Category hierarchy already contains a cycle."})
            seen.add(current.pk)
            current = current.parent

    def has_marketplace_references(self):
        return any((
            self.buyer_requests.exists(),
            self.subcategory_requests.exists(),
            self.seller_capacities.exists(),
            self.specialist_sellers.exists(),
            self.secondary_sellers.exists(),
        ))

    def __str__(self):
        if self.parent:
            return f"{self.parent.name} → {self.name}"
        return self.name


class CategoryAttribute(TimestampedModel):
    class DataType(models.TextChoices):
        TEXT = "text", "Text"
        NUMBER = "number", "Number"
        BOOLEAN = "boolean", "Yes/No"
        SELECT = "select", "Single choice"
        MULTISELECT = "multiselect", "Multiple choice"

    category = models.ForeignKey(Category, on_delete=models.CASCADE, related_name="attributes")
    name = models.CharField(max_length=120)
    key = models.SlugField(max_length=120)
    data_type = models.CharField(max_length=20, choices=DataType.choices, default=DataType.TEXT)
    options = models.JSONField(default=list, blank=True)
    help_text = models.CharField(max_length=240, blank=True)
    is_required = models.BooleanField(default=False)
    inherit_to_children = models.BooleanField(default=False)
    display_order = models.PositiveIntegerField(default=0)
    is_active = models.BooleanField(default=True)

    class Meta:
        ordering = ("display_order", "name")
        constraints = [
            models.UniqueConstraint(fields=("category", "key"), name="unique_category_attribute_key"),
        ]

    def __str__(self):
        return f"{self.category.name}: {self.name}"


class BuyerRequest(TimestampedModel):
    class Status(models.TextChoices):
        OPEN = "open", "Open"
        MATCHED = "matched", "Matched"
        ACCEPTED = "accepted", "Accepted"
        COMPLETED = "completed", "Completed"
        CANCELLED = "cancelled", "Cancelled"

    class Urgency(models.TextChoices):
        LOW = "low", "Low"
        MEDIUM = "medium", "Medium"
        HIGH = "high", "High"
        URGENT = "urgent", "urgent"

    buyer = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="buyer_requests")
    category = models.ForeignKey(Category, on_delete=models.PROTECT, related_name="buyer_requests")
    title = models.CharField(max_length=180)
    description = models.TextField(blank=True)
    budget = models.DecimalField(max_digits=12, decimal_places=2, validators=[MinValueValidator(Decimal("0.01"))])
    quantity = models.PositiveIntegerField(validators=[MinValueValidator(1)], default=1)
    location = models.CharField(max_length=150, blank=True)
    urgency = models.CharField(max_length=20, choices=Urgency.choices, default=Urgency.LOW)
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.OPEN)
    marketplace_round = models.PositiveIntegerField(default=1)
    offers_last_viewed_at = models.DateTimeField(null=True, blank=True)

    class NegotiationStatus(models.TextChoices):
        OPEN = "open", "Open"
        IN_NEGOTIATION = "in_negotiation", "In Negotiation"
        CLOSED = "closed", "Closed"

    is_public = models.BooleanField(default=True)
    total_views = models.PositiveIntegerField(default=0)
    negotiation_status = models.CharField(
        max_length=50,
        choices=NegotiationStatus.choices,
        default=NegotiationStatus.OPEN,
    )

    tags = models.CharField(max_length=500, blank=True, help_text="Comma-separated search tags")

    # ── Structured demand requirements (Phase 3) ────────────────────
    # Reuse-first: category (main), quantity, budget and location above
    # are the pre-existing structured requirements. The fields below add
    # only what the legacy demand lacks. Everything is optional/blank-safe,
    # so the existing submission process keeps working unchanged.
    subcategory = models.ForeignKey(
        Category, null=True, blank=True, on_delete=models.PROTECT,
        related_name="subcategory_requests",
        help_text="Optional subcategory of the main category",
    )
    category_attribute_values = models.JSONField(
        default=dict,
        blank=True,
        help_text="Category-specific buyer requirements keyed by category attribute slug",
    )
    unit_of_measurement = models.CharField(
        max_length=30, blank=True,
        help_text="e.g. 'units', 'kg', 'pcs' — applies to quantity",
    )
    currency = models.CharField(
        max_length=8, blank=True, default="NGN",
        help_text="ISO 4217 currency code for the budget",
    )
    delivery_destination = models.CharField(
        max_length=150, blank=True,
        help_text="Delivery destination if it differs from the required location",
    )
    delivery_deadline = models.DateTimeField(
        null=True, blank=True,
        help_text="Latest acceptable delivery date/time",
    )
    product_specifications = models.TextField(
        blank=True,
        help_text="Detailed product/service specifications",
    )
    brand_preferences = models.CharField(
        max_length=300, blank=True,
        help_text="Comma-separated brand preferences",
    )
    customisation_requirements = models.TextField(
        blank=True,
        help_text="Requested customisations (branding, colours, sizes…)",
    )
    min_quality_requirements = models.TextField(
        blank=True,
        help_text="Minimum quality standards the product/service must meet",
    )
    allows_partial_fulfilment = models.BooleanField(
        null=True, blank=True,
        help_text="Whether part of the ordered quantity may be fulfilled; empty = unspecified",
    )

    # ── AI interpretation state (Phase 3) ─────────────────────────────
    # The buyer's ORIGINAL title/description is always preserved. AI
    # extraction writes only to the structured fields above — certain
    # values straight into empty columns, uncertain values into
    # ai_pending_fields for human confirmation via the accept/reject
    # endpoints. Failures are recorded without ever hiding the demand.
    class AIInterpretation(models.TextChoices):
        NONE = "none", "Not interpreted"
        PENDING_CONFIRMATION = "pending_confirmation", "Awaiting Buyer Confirmation"
        APPLIED = "applied", "Applied"
        FAILED = "failed", "AI Unavailable"

    ai_interpretation = models.CharField(
        max_length=25,
        choices=AIInterpretation.choices,
        default=AIInterpretation.NONE,
        help_text="State of AI-assisted requirement extraction",
    )
    ai_pending_fields = models.JSONField(
        default=dict, blank=True,
        help_text="Uncertain AI-extracted values awaiting buyer confirmation",
    )
    ai_last_error = models.CharField(
        max_length=300, blank=True,
        help_text="Last AI interpretation failure reason, if any",
    )
    ai_interpreted_at = models.DateTimeField(null=True, blank=True)

    # Moderation fields
    class ModerationStatus(models.TextChoices):
        PENDING_REVIEW = "pending_review", "Pending Review"
        APPROVED = "approved", "Approved"
        REJECTED = "rejected", "Rejected"
        REVISION_REQUESTED = "revision_requested", "Revision Requested"
        FLAGGED = "flagged", "Flagged"
        HIDDEN = "hidden", "Hidden"

    moderation_status = models.CharField(
        max_length=30, choices=ModerationStatus.choices,
        default=ModerationStatus.PENDING_REVIEW,
    )
    reviewed_by = models.ForeignKey(
        User, null=True, blank=True, on_delete=models.SET_NULL,
        related_name="reviewed_demands",
    )
    reviewed_at = models.DateTimeField(null=True, blank=True)
    moderation_note = models.TextField(blank=True)

    class Meta:
        ordering = ("-created_at",)
        indexes = [
            models.Index(fields=["title"]),
            models.Index(fields=["location"]),
            models.Index(fields=["created_at"]),
            models.Index(fields=["updated_at"]),
            models.Index(fields=["status", "is_public"]),
        ]

    def __str__(self):
        return self.title


class BuyerRequestImage(TimestampedModel):
    buyer_request = models.ForeignKey(BuyerRequest, on_delete=models.CASCADE, related_name="images")
    image = models.ImageField(upload_to=buyer_request_image_upload_to)
    alt_text = models.CharField(max_length=150, blank=True)

    class Meta:
        ordering = ("created_at",)

    def __str__(self):
        return f"Image for {self.buyer_request.title}"


class Offer(TimestampedModel):
    class Status(models.TextChoices):
        PENDING = "pending", "Pending"
        ACCEPTED = "accepted", "Accepted"
        REJECTED = "rejected", "Rejected"
        EXPIRED = "expired", "Expired"
        WITHDRAWN = "withdrawn", "Withdrawn"

    buyer_request = models.ForeignKey(BuyerRequest, on_delete=models.CASCADE, null=True, blank=True, related_name="offers")
    marketplace_round = models.PositiveIntegerField(null=True, blank=True)
    procurement_request = models.ForeignKey("procurement.ProcurementRequest", on_delete=models.CASCADE, null=True, blank=True, related_name="offers")
    seller = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="offers")
    offered_price = models.DecimalField(max_digits=12, decimal_places=2, validators=[MinValueValidator(Decimal("0.01"))])
    message = models.TextField()
    delivery_days = models.PositiveIntegerField(validators=[MinValueValidator(1)])
    warranty_info = models.TextField(blank=True)
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.PENDING)

    class ModerationStatus(models.TextChoices):
        PENDING_REVIEW = "pending_review", "Pending Review"
        APPROVED = "approved", "Approved"
        REJECTED = "rejected", "Rejected"
        FLAGGED = "flagged", "Flagged"
        ESCALATED = "escalated", "Escalated"

    moderation_status = models.CharField(
        max_length=30, choices=ModerationStatus.choices,
        default=ModerationStatus.PENDING_REVIEW,
    )
    reviewed_by = models.ForeignKey(
        User, null=True, blank=True, on_delete=models.SET_NULL,
        related_name="reviewed_offers",
    )
    reviewed_at = models.DateTimeField(null=True, blank=True)
    moderation_note = models.TextField(blank=True)

    class Meta:
        ordering = ("-created_at",)
        constraints = [
            models.UniqueConstraint(fields=("procurement_request", "seller"), name="unique_offer_per_procurement_seller"),
            models.UniqueConstraint(
                fields=("buyer_request", "seller"),
                condition=Q(buyer_request__isnull=False, status="pending"),
                name="unique_pending_offer_per_buyer_seller",
            ),
        ]

    def __str__(self):
        return f"Offer from {self.seller} (id={self.id})"


class OfferAttachment(TimestampedModel):
    offer = models.ForeignKey(Offer, on_delete=models.CASCADE, related_name="attachments")
    file = models.FileField(upload_to=offer_attachment_upload_to)
    description = models.CharField(max_length=255, blank=True)

    class Meta:
        ordering = ("created_at",)

    def __str__(self):
        return f"Attachment for offer {self.offer_id}"


class Order(TimestampedModel):
    buyer = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="orders_as_buyer")
    seller = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="orders_as_seller")
    offer = models.OneToOneField(Offer, on_delete=models.PROTECT, related_name="order")
    buyer_request = models.ForeignKey(BuyerRequest, on_delete=models.PROTECT, related_name="orders")
    order_number = models.CharField(max_length=20, unique=True, editable=False)
    status = models.CharField(max_length=30, choices=OrderStatus.choices, default=OrderStatus.PENDING_PAYMENT)
    shipping_address = models.TextField(blank=True)
    notes = models.TextField(blank=True)

    # Tracking
    tracking_number = models.CharField(max_length=100, blank=True)
    carrier = models.CharField(max_length=100, blank=True)

    # Financial
    total_amount = models.DecimalField(max_digits=12, decimal_places=2, null=True, blank=True)
    platform_commission = models.DecimalField(max_digits=12, decimal_places=2, null=True, blank=True)
    seller_payout = models.DecimalField(max_digits=12, decimal_places=2, null=True, blank=True)
    refund_amount = models.DecimalField(max_digits=12, decimal_places=2, null=True, blank=True)

    # Lifecycle timestamps
    escrow_funded_at = models.DateTimeField(null=True, blank=True)
    processing_started_at = models.DateTimeField(null=True, blank=True)
    ready_for_delivery_at = models.DateTimeField(null=True, blank=True)
    shipped_at = models.DateTimeField(null=True, blank=True)
    delivered_at = models.DateTimeField(null=True, blank=True)
    buyer_confirmed_at = models.DateTimeField(null=True, blank=True)
    completed_at = models.DateTimeField(null=True, blank=True)
    cancelled_at = models.DateTimeField(null=True, blank=True)
    refunded_at = models.DateTimeField(null=True, blank=True)
    disputed_at = models.DateTimeField(null=True, blank=True)
    frozen_at = models.DateTimeField(null=True, blank=True)
    paused_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ("-created_at",)

    def save(self, *args, **kwargs):
        is_new = not self.pk
        super().save(*args, **kwargs)
        if is_new:
            self.order_number = f"ORD-{100000 + self.id}"
            super().save(update_fields=("order_number",))

    def __str__(self):
        return f"{self.order_number} - {self.buyer_request.title}"


class Escrow(TimestampedModel):
    order = models.OneToOneField(Order, on_delete=models.CASCADE, related_name="escrow")
    amount = models.DecimalField(max_digits=12, decimal_places=2, validators=[MinValueValidator(Decimal("0.01"))])
    status = models.CharField(max_length=20, choices=EscrowStatus.choices, default=EscrowStatus.PENDING)

    # Verification
    buyer_verified_at  = models.DateTimeField(null=True, blank=True)
    seller_verified_at = models.DateTimeField(null=True, blank=True)

    # Lifecycle timestamps
    verification_pending_at = models.DateTimeField(null=True, blank=True)
    funded_at               = models.DateTimeField(null=True, blank=True)
    locked_at               = models.DateTimeField(null=True, blank=True)
    disputed_at             = models.DateTimeField(null=True, blank=True)
    under_review_at         = models.DateTimeField(null=True, blank=True)
    released_at             = models.DateTimeField(null=True, blank=True)
    refunded_at             = models.DateTimeField(null=True, blank=True)
    settled_at              = models.DateTimeField(null=True, blank=True)
    cancelled_at            = models.DateTimeField(null=True, blank=True)
    nonpayment_strike_at    = models.DateTimeField(null=True, blank=True)
    nonpayment_strike_reason = models.CharField(max_length=40, blank=True)

    # Settlement fields (for split)
    settled_amount_buyer  = models.DecimalField(max_digits=12, decimal_places=2, null=True, blank=True)
    settled_amount_seller = models.DecimalField(max_digits=12, decimal_places=2, null=True, blank=True)

    class Meta:
        ordering = ("-created_at",)

    def __str__(self):
        return f"Escrow #{self.id} for Order #{self.order_id}"


class EscrowAuditLog(TimestampedModel):
    escrow = models.ForeignKey(Escrow, on_delete=models.CASCADE, related_name="audit_logs")
    action = models.CharField(max_length=255)
    from_status = models.CharField(max_length=20, null=True, blank=True)
    to_status = models.CharField(max_length=20, null=True, blank=True)
    performed_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL)
    details = models.JSONField(default=dict, blank=True)

    class Meta:
        ordering = ("-created_at",)

    def __str__(self):
        return f"Audit #{self.id} for Escrow #{self.escrow_id}: {self.action}"


class OrderTimelineEvent(TimestampedModel):
    class EventType(models.TextChoices):
        DEMAND_CREATED = "demand_created", "Demand Created"
        OFFER_SUBMITTED = "offer_submitted", "Offer Submitted"
        OFFER_ACCEPTED = "offer_accepted", "Offer Accepted"
        ORDER_CREATED = "order_created", "Order Created"
        ESCROW_FUNDED = "escrow_funded", "Escrow Funded"
        PROCESSING_STARTED = "processing_started", "Processing Started"
        READY_FOR_DELIVERY = "ready_for_delivery", "Ready for Delivery"
        SHIPPED = "shipped", "Shipped"
        DELIVERED = "delivered", "Delivered"
        BUYER_CONFIRMED = "buyer_confirmed", "Buyer Confirmed"
        ESCROW_RELEASED = "escrow_released", "Escrow Released"
        ORDER_COMPLETED = "order_completed", "Order Completed"
        ORDER_CANCELLED = "order_cancelled", "Order Cancelled"
        ORDER_REFUNDED = "order_refunded", "Order Refunded"
        DISPUTE_OPENED = "dispute_opened", "Dispute Opened"
        ADMIN_FROZEN = "admin_frozen", "Admin Frozen"
        ADMIN_PAUSED = "admin_paused", "Admin Paused"
        ADMIN_RESUMED = "admin_resumed", "Admin Resumed"
        ADMIN_CONTACTED_BUYER = "admin_contacted_buyer", "Admin Contacted Buyer"
        ADMIN_CONTACTED_SELLER = "admin_contacted_seller", "Admin Contacted Seller"
        NOTE_ADDED = "note_added", "Note Added"

    order = models.ForeignKey(Order, on_delete=models.CASCADE, related_name="timeline_events")
    event_type = models.CharField(max_length=30, choices=EventType.choices)
    description = models.TextField(blank=True)
    triggered_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL)
    metadata = models.JSONField(default=dict, blank=True)

    class Meta:
        ordering = ("created_at",)

    def __str__(self):
        return f"[{self.get_event_type_display()}] for Order #{self.order_id}"


class Notification(TimestampedModel):
    class Type(models.TextChoices):
        OFFER_RECEIVED = "offer_received", "Offer Received"
        OFFER_ACCEPTED = "offer_accepted", "Offer Accepted"
        OFFER_REJECTED = "offer_rejected", "Offer Rejected"
        ESCROW_FUNDED = "escrow_funded", "Escrow Funded"
        ESCROW_RELEASED = "escrow_released", "Escrow Released"
        ESCROW_REFUNDED = "escrow_refunded", "Escrow Refunded"
        ORDER_SHIPPED = "order_shipped", "Order Shipped"
        ORDER_DELIVERED = "order_delivered", "Order Delivered"
        NEW_MESSAGE = "new_message", "New Message"
        INCOMING_CALL = "incoming_call", "Incoming Call"
        CALL_MISSED = "call_missed", "Missed Call"
        CALL_DECLINED = "call_declined", "Call Declined"
        CALL_BUSY = "call_busy", "Call Busy"
        CALL_ENDED = "call_ended", "Call Ended"
        CALL_FAILED = "call_failed", "Call Failed"
        DISPUTE_OPENED = "dispute_opened", "Dispute Opened"
        WALLET_DEPOSIT = "wallet_deposit", "Wallet Deposit"
        WALLET_WITHDRAWAL = "wallet_withdrawal", "Wallet Withdrawal"
        SIGNUP_WELCOME = "signup_welcome", "Welcome"
        NEW_FOLLOWER = "new_follower", "New Follower"
        MATCH_FOUND = "match_found", "Match Found"
        ESCROW_VERIFY_PENDING = "escrow_verify_pending", "Verification Phase Started"
        ESCROW_VERIFIED = "escrow_verified", "Escrow Verified"
        ESCROW_UNDER_REVIEW = "escrow_under_review", "Escrow Under Review"
        ESCROW_SETTLED = "escrow_settled", "Escrow Settled"
        ESCROW_CANCELLED = "escrow_cancelled", "Escrow Cancelled"
        BUYER_VERIFIED = "buyer_verified", "Buyer Verified"
        SELLER_VERIFIED = "seller_verified", "Seller Verified"
        VERIFICATION_EXPIRED = "verification_expired", "Verification Expired"
        CONTACT_FEE_PAID = "contact_fee_paid", "Contact Fee Paid"
        CONTACT_FEE_RECEIVED = "contact_fee_received", "Contact Fee Received"
        CONTACT_FEE_EXPIRING = "contact_fee_expiring", "Contact Fee Expiring"
        CONTACT_FEE_EXPIRED = "contact_fee_expired", "Contact Fee Expired"
        NEGOTIATION_STARTED = "negotiation_started", "Negotiation Started"
        NEGOTIATION_ENDED = "negotiation_ended", "Negotiation Ended"
        DEMAND_PAUSED = "demand_paused", "Demand Paused"
        DEMAND_RESUMED = "demand_resumed", "Demand Resumed"
        DEMAND_APPROVED = "demand_approved", "Demand Approved"
        DEMAND_REJECTED = "demand_rejected", "Demand Rejected"
        DEMAND_REVISION_REQUESTED = "demand_revision_requested", "Revision Requested"
        DEMAND_FLAGGED = "demand_flagged", "Demand Flagged"
        DEMAND_HIDDEN = "demand_hidden", "Demand Hidden"
        DEMAND_CLOSED = "demand_closed", "Demand Closed"
        NEGOTIATION_FAILED = "negotiation_failed", "Negotiation Failed"
        OPPORTUNITY_EXPIRING = "opportunity_expiring", "Opportunity Expiring"
        MATCHING_WAVE_EXPANDED = "matching_wave_expanded", "Matching Wave Expanded"
        OPPORTUNITY_CANCELLED_ADMIN = "opportunity_cancelled_admin", "Opportunity Cancelled"
        ACCOUNT_SUSPENDED = "account_suspended", "Account Suspended"
        ACCOUNT_BANNED = "account_banned", "Account Banned"
        WALLET_LOCKED = "wallet_locked", "Wallet Locked"
        WALLET_UNLOCKED = "wallet_unlocked", "Wallet Unlocked"
        WALLET_FROZEN = "wallet_frozen", "Wallet Frozen"
        WALLET_UNFROZEN = "wallet_unfrozen", "Wallet Unfrozen"
        WALLET_WITHDRAWALS_SUSPENDED = "wallet_withdrawals_suspended", "Withdrawals Suspended"
        WALLET_WITHDRAWALS_ENABLED = "wallet_withdrawals_enabled", "Withdrawals Enabled"
        WALLET_CREDITED = "wallet_credited", "Wallet Credited"
        WALLET_DEBITED = "wallet_debited", "Wallet Debited"
        TRANSACTION_ACTIVITY = "transaction_activity", "Transaction Activity"
        # Discovery channel (Section 12). Kept separate from the
        # seller-matching types above so the two streams never merge.
        NEW_DEMAND_FOR_YOU = "new_demand_for_you", "New Demand For You"
        NEW_STORY_FOR_YOU = "new_story_for_you", "New Story"
        NEW_REEL_FOR_YOU = "new_reel_for_you", "New Reel"
        DEMAND_ACTIVITY = "demand_activity", "Demand Activity"
        DEMAND_UPDATED = "demand_updated", "Demand Updated"

    recipient = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="notifications")
    type = models.CharField(max_length=30, choices=Type.choices)
    title = models.CharField(max_length=200)
    message = models.TextField(blank=True)
    reference_id = models.PositiveIntegerField(null=True, blank=True)
    is_read = models.BooleanField(default=False)

    # ── Push delivery tracking (Phase 9) ─────────────────────────────
    # push_dispatched_at is the atomic claim: the push dispatcher sets it
    # exactly once per notification, so a retried task can never re-send
    # the same push to the same device tokens. push_status/push_detail
    # record the final delivery outcome per notification.
    push_dispatched_at = models.DateTimeField(null=True, blank=True)
    push_status = models.CharField(max_length=12, blank=True)  # "" | sent | partial | failed
    push_detail = models.CharField(max_length=300, blank=True)

    class Meta:
        ordering = ("-created_at",)
        indexes = [
            models.Index(fields=["recipient", "created_at"]),
            models.Index(fields=["recipient", "is_read"]),
        ]

    def __str__(self):
        return f"{self.get_type_display()} for {self.recipient}"


class PushSubscription(models.Model):
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="push_subscriptions")
    endpoint = models.URLField(max_length=500)
    p256dh_key = models.TextField()
    auth_key = models.TextField()
    user_agent = models.CharField(max_length=500, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        unique_together = ("user", "endpoint")

    def __str__(self):
        return f"Push sub for {self.user.email}"


class NotificationPreference(models.Model):
    """Per-user notification channel preferences.

    `channels` is a JSON dict keyed by event name, value is a list of
    channel names (in_app, push, email). Omitted events default to all
    channels enabled.  Global email_enabled / push_enabled toggles act
    as kill-switches.
    """
    EVENT_NAMES = [
        "new_match_found", "sellers_matched",
        "matching_wave_expanded", "opportunity_expiring",
        "offer_received", "negotiation_started", "negotiation_ended",
        "negotiation_failed", "demand_paused", "demand_resumed",
        "demand_closed", "opportunity_cancelled_admin",
        # Discovery channel (Section 12) — same event names the
        # discovery notifier uses, so per-event channel choices apply.
        "new_demand_for_you", "new_story_for_you", "new_reel_for_you",
        "demand_activity", "demand_updated",
    ]
    CHANNEL_NAMES = ["in_app", "push", "email"]

    user = models.OneToOneField(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE,
        related_name="notification_prefs",
    )
    channels = models.JSONField(default=dict, blank=True)
    email_enabled = models.BooleanField(default=True)
    push_enabled = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = "Notification Preference"

    def __str__(self):
        return f"Prefs for {self.user.email}"


class SellerReport(TimestampedModel):
    reporter = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="reports_made")
    seller = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="reports_received")
    offer = models.ForeignKey(Offer, on_delete=models.CASCADE, related_name="reports")
    reason = models.CharField(max_length=200)
    description = models.TextField()
    resolved = models.BooleanField(default=False)

    class Meta:
        ordering = ("-created_at",)

    def __str__(self):
        return f"Report by {self.reporter} against {self.seller} (reason: {self.reason})"


class SellerReview(TimestampedModel):
    buyer = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="reviews_given")
    seller = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="reviews_received")
    order = models.OneToOneField("Order", on_delete=models.CASCADE, related_name="review")
    rating = models.PositiveSmallIntegerField(validators=[MinValueValidator(1), MaxValueValidator(5)])
    honesty_rating = models.PositiveSmallIntegerField(validators=[MinValueValidator(1), MaxValueValidator(5)])
    transparency_rating = models.PositiveSmallIntegerField(validators=[MinValueValidator(1), MaxValueValidator(5)])
    communication_rating = models.PositiveSmallIntegerField(validators=[MinValueValidator(1), MaxValueValidator(5)])
    delivery_rating = models.PositiveSmallIntegerField(validators=[MinValueValidator(1), MaxValueValidator(5)])
    value_rating = models.PositiveSmallIntegerField(validators=[MinValueValidator(1), MaxValueValidator(5)])
    title = models.CharField(max_length=200)
    comment = models.TextField(blank=True)

    class Meta:
        ordering = ("-created_at",)
        constraints = [
            models.CheckConstraint(
                condition=models.Q(rating__gte=1, rating__lte=5),
                name="review_rating_range",
            ),
            models.CheckConstraint(
                condition=models.Q(honesty_rating__gte=1, honesty_rating__lte=5),
                name="review_honesty_rating_range",
            ),
            models.CheckConstraint(
                condition=models.Q(transparency_rating__gte=1, transparency_rating__lte=5),
                name="review_transparency_rating_range",
            ),
            models.CheckConstraint(
                condition=models.Q(communication_rating__gte=1, communication_rating__lte=5),
                name="review_communication_rating_range",
            ),
            models.CheckConstraint(
                condition=models.Q(delivery_rating__gte=1, delivery_rating__lte=5),
                name="review_delivery_rating_range",
            ),
            models.CheckConstraint(
                condition=models.Q(value_rating__gte=1, value_rating__lte=5),
                name="review_value_rating_range",
            ),
        ]

    def clean(self):
        from django.core.exceptions import ValidationError
        if self.buyer_id == self.seller_id:
            raise ValidationError("Cannot review yourself.")

    def __str__(self):
        return f"Review by {self.buyer} for {self.seller} ({self.rating}/5)"


class DemandModerationAction(TimestampedModel):
    buyer_request = models.ForeignKey(BuyerRequest, on_delete=models.CASCADE, related_name="moderation_actions")
    action = models.CharField(max_length=30)
    from_status = models.CharField(max_length=30, null=True, blank=True)
    to_status = models.CharField(max_length=30, null=True, blank=True)
    note = models.TextField(blank=True)
    performed_by = models.ForeignKey(User, null=True, on_delete=models.SET_NULL)

    class Meta:
        ordering = ("-created_at",)

    def __str__(self):
        return f"Moderation #{self.id} for Demand #{self.buyer_request_id}: {self.action}"


class OfferModerationAction(TimestampedModel):
    offer = models.ForeignKey(Offer, on_delete=models.CASCADE, related_name="moderation_actions")
    action = models.CharField(max_length=30)
    from_status = models.CharField(max_length=30, null=True, blank=True)
    to_status = models.CharField(max_length=30, null=True, blank=True)
    note = models.TextField(blank=True)
    performed_by = models.ForeignKey(User, null=True, on_delete=models.SET_NULL)

    class Meta:
        ordering = ("-created_at",)

    def __str__(self):
        return f"Moderation #{self.id} for Offer #{self.offer_id}: {self.action}"


class BuyerReview(TimestampedModel):
    seller = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="buyer_reviews_given")
    buyer = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="buyer_reviews_received")
    order = models.OneToOneField("Order", on_delete=models.CASCADE, related_name="buyer_review")
    rating = models.PositiveSmallIntegerField(validators=[MinValueValidator(1), MaxValueValidator(5)])
    honesty_rating = models.PositiveSmallIntegerField(validators=[MinValueValidator(1), MaxValueValidator(5)])
    transparency_rating = models.PositiveSmallIntegerField(validators=[MinValueValidator(1), MaxValueValidator(5)])
    communication_rating = models.PositiveSmallIntegerField(validators=[MinValueValidator(1), MaxValueValidator(5)])
    delivery_rating = models.PositiveSmallIntegerField(validators=[MinValueValidator(1), MaxValueValidator(5)])
    value_rating = models.PositiveSmallIntegerField(validators=[MinValueValidator(1), MaxValueValidator(5)])
    title = models.CharField(max_length=200)
    comment = models.TextField(blank=True)

    class Meta:
        ordering = ("-created_at",)
        constraints = [
            models.CheckConstraint(
                condition=models.Q(rating__gte=1, rating__lte=5),
                name="buyer_review_rating_range",
            ),
            models.CheckConstraint(
                condition=models.Q(honesty_rating__gte=1, honesty_rating__lte=5),
                name="buyer_review_honesty_rating_range",
            ),
            models.CheckConstraint(
                condition=models.Q(transparency_rating__gte=1, transparency_rating__lte=5),
                name="buyer_review_transparency_rating_range",
            ),
            models.CheckConstraint(
                condition=models.Q(communication_rating__gte=1, communication_rating__lte=5),
                name="buyer_review_communication_rating_range",
            ),
            models.CheckConstraint(
                condition=models.Q(delivery_rating__gte=1, delivery_rating__lte=5),
                name="buyer_review_delivery_rating_range",
            ),
            models.CheckConstraint(
                condition=models.Q(value_rating__gte=1, value_rating__lte=5),
                name="buyer_review_value_rating_range",
            ),
        ]

    def clean(self):
        from django.core.exceptions import ValidationError
        if self.seller_id == self.buyer_id:
            raise ValidationError("Cannot review yourself.")

    def __str__(self):
        return f"Review by {self.seller} for {self.buyer} ({self.rating}/5)"


class ReviewReport(TimestampedModel):
    review = models.ForeignKey(SellerReview, on_delete=models.CASCADE, related_name="reports")
    reporter = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="review_reports")
    reason = models.CharField(max_length=200)
    description = models.TextField(blank=True)
    resolved = models.BooleanField(default=False)

    class Meta:
        ordering = ("-created_at",)

    def __str__(self):
        return f"Report on review #{self.review_id} by {self.reporter}"
