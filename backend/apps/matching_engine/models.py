from decimal import Decimal

from django.conf import settings
from django.db import models


class Rule(models.Model):
    class Metric(models.TextChoices):
        CATEGORY_MATCH = "category_match", "Category Match"
        BUDGET_FIT = "budget_fit", "Budget Fit"
        LOCATION_MATCH = "location_match", "Location Match"
        TRUST_SCORE = "trust_score", "Trust Score"
        COMPLETED_ORDERS = "completed_orders", "Completed Orders"
        RESPONSE_TIME = "response_time", "Response Time"
        DELIVERY_ACCURACY = "delivery_accuracy", "Delivery Accuracy"
        AI_RELEVANCE = "ai_relevance", "AI Relevance Score"

    name = models.CharField(max_length=100)
    metric = models.CharField(max_length=50, choices=Metric.choices, unique=True)
    weight = models.DecimalField(max_digits=5, decimal_places=2, default=Decimal("1.00"))
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("-weight",)

    def __str__(self):
        return f"{self.get_metric_display()} (weight={self.weight})"


class ScoreRecord(models.Model):
    demand_id = models.IntegerField(db_index=True)
    seller_id = models.IntegerField(db_index=True)
    buyer_id = models.IntegerField(db_index=True)
    category_id = models.IntegerField(null=True, blank=True)
    total_score = models.DecimalField(max_digits=6, decimal_places=2, default=Decimal("0.00"))
    ai_score = models.DecimalField(max_digits=6, decimal_places=2, null=True, blank=True)
    rule_scores = models.JSONField(default=dict, blank=True)
    is_notified = models.BooleanField(default=False)
    notified_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("-total_score",)
        unique_together = ("demand_id", "seller_id")
        indexes = [
            models.Index(fields=["demand_id", "total_score"]),
            models.Index(fields=["seller_id", "total_score"]),
        ]

    def __str__(self):
        return f"Score seller#{self.seller_id} → demand#{self.demand_id} ({self.total_score})"


class NotificationWave(models.Model):
    class Status(models.TextChoices):
        PENDING = "pending", "Pending"
        SENDING = "sending", "Sending"
        COMPLETED = "completed", "Completed"
        CANCELLED = "cancelled", "Cancelled"

    demand_id = models.IntegerField(db_index=True)
    wave_number = models.PositiveIntegerField()
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.PENDING)
    min_score = models.DecimalField(max_digits=6, decimal_places=2, null=True, blank=True)
    max_sellers = models.PositiveIntegerField(default=10)
    delay_minutes = models.PositiveIntegerField(default=30)
    sent_count = models.PositiveIntegerField(default=0)
    scheduled_at = models.DateTimeField(null=True, blank=True)
    sent_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("demand_id", "wave_number")
        unique_together = ("demand_id", "wave_number")

    def __str__(self):
        return f"Wave #{self.wave_number} for demand#{self.demand_id}"


class NotificationWaveLog(models.Model):
    wave = models.ForeignKey(NotificationWave, on_delete=models.CASCADE, related_name="logs")
    seller_id = models.IntegerField(db_index=True)
    score_record = models.ForeignKey(
        ScoreRecord, on_delete=models.SET_NULL, null=True, related_name="wave_logs"
    )
    notification_id = models.PositiveIntegerField(null=True, blank=True)
    delivered = models.BooleanField(default=False)
    error_message = models.TextField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("-created_at",)
        unique_together = ("wave", "seller_id")

    def __str__(self):
        return f"Wave #{self.wave.wave_number} → seller#{self.seller_id}"


class TrustSnapshot(models.Model):
    seller_id = models.IntegerField(db_index=True)
    total_score = models.DecimalField(max_digits=6, decimal_places=2, default=Decimal("0.00"))
    completed_orders = models.PositiveIntegerField(default=0)
    on_time_delivery_rate = models.DecimalField(max_digits=5, decimal_places=2, null=True, blank=True)
    avg_response_time_hours = models.DecimalField(max_digits=8, decimal_places=2, null=True, blank=True)
    dispute_rate = models.DecimalField(max_digits=5, decimal_places=2, null=True, blank=True)
    factors = models.JSONField(default=dict, blank=True)
    computed_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("-computed_at",)
        indexes = [
            models.Index(fields=["seller_id", "-computed_at"]),
            models.Index(fields=["-total_score"]),
        ]

    def __str__(self):
        return f"Trust seller#{self.seller_id} @ {self.computed_at.date()} ({self.total_score})"


class DemandStateLog(models.Model):
    class Event(models.TextChoices):
        CREATED = "created", "Created"
        MATCHING_STARTED = "matching_started", "Matching Started"
        MATCHING_COMPLETED = "matching_completed", "Matching Completed"
        SELLER_NOTIFIED = "seller_notified", "Seller Notified"
        OFFER_RECEIVED = "offer_received", "Offer Received"
        WAVE_SENT = "wave_sent", "Wave Sent"
        MATCHED = "matched", "Matched"
        ACCEPTED = "accepted", "Accepted"
        EXPIRED = "expired", "Expired"
        CANCELLED = "cancelled", "Cancelled"
        AUTO_CLOSED = "auto_closed", "Auto Closed"
        PAUSED = "paused", "Paused"
        RESUMED = "resumed", "Resumed"
        AI_INTERPRETATION_APPLIED = "ai_interpretation_applied", "AI Interpretation Applied"
        AI_INTERPRETATION_PENDING = "ai_interpretation_pending", "AI Interpretation Awaiting Confirmation"
        AI_INTERPRETATION_FAILED = "ai_interpretation_failed", "AI Interpretation Failed"
        MATCHING_FAILED = "matching_failed", "Matching Run Failed"
        ADMIN_INTERVENTION = "admin_intervention", "Admin Intervention"

    demand_id = models.IntegerField(db_index=True)
    event = models.CharField(max_length=30, choices=Event.choices)
    metadata = models.JSONField(default=dict, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("-created_at",)
        indexes = [
            models.Index(fields=["demand_id", "-created_at"]),
        ]

    def __str__(self):
        return f"demand#{self.demand_id} → {self.get_event_display()}"


class DemandMatchState(models.Model):
    class Status(models.TextChoices):
        DRAFT = "draft", "Draft"
        APPROVED = "approved", "Approved"
        MATCHING = "matching", "Matching"
        PAUSED = "paused", "Paused"
        NEGOTIATING = "negotiating", "Negotiating"
        OFFER_ACCEPTED = "offer_accepted", "Offer Accepted"
        COMPLETED = "completed", "Completed"
        CANCELLED = "cancelled", "Cancelled"

    ALLOWED_TRANSITIONS = {
        Status.DRAFT: [Status.APPROVED, Status.CANCELLED],
        Status.APPROVED: [Status.MATCHING, Status.CANCELLED],
        Status.MATCHING: [
            Status.NEGOTIATING, Status.PAUSED, Status.OFFER_ACCEPTED,
            Status.CANCELLED,
        ],
        Status.PAUSED: [Status.MATCHING, Status.OFFER_ACCEPTED, Status.CANCELLED],
        Status.NEGOTIATING: [
            Status.MATCHING, Status.OFFER_ACCEPTED, Status.CANCELLED,
        ],
        Status.OFFER_ACCEPTED: [Status.COMPLETED, Status.CANCELLED],
        Status.COMPLETED: [],
        Status.CANCELLED: [],
    }

    demand_id = models.IntegerField(db_index=True, unique=True)
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.DRAFT)
    current_threshold = models.FloatField(default=0.9)
    last_run_at = models.DateTimeField(null=True, blank=True)
    is_active = models.BooleanField(default=False)
    cycle_count = models.PositiveIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("-created_at",)
        verbose_name_plural = "Demand match states"

    def __str__(self):
        return f"Demand#{self.demand_id} [{self.status}] cycle={self.cycle_count}"

    def transition_to(self, new_status, reason=None):
        """Validate and apply a state transition. Logs to DemandStateLog.

        Raises ValueError if the transition is not allowed.
        """
        allowed = self.ALLOWED_TRANSITIONS.get(self.status, [])
        if new_status not in allowed:
            raise ValueError(
                f"Cannot transition from {self.status} to {new_status}. "
                f"Allowed: {[s for s in allowed]}"
            )

        old_status = self.status
        self.status = new_status
        self.is_active = new_status in (self.Status.MATCHING, self.Status.PAUSED)
        self.save(update_fields=("status", "is_active"))

        log_events = {
            (self.Status.DRAFT, self.Status.APPROVED): DemandStateLog.Event.CREATED,
            (self.Status.APPROVED, self.Status.MATCHING): DemandStateLog.Event.MATCHING_STARTED,
            (self.Status.MATCHING, self.Status.NEGOTIATING): DemandStateLog.Event.OFFER_RECEIVED,
            (self.Status.NEGOTIATING, self.Status.MATCHING): DemandStateLog.Event.MATCHING_STARTED,
            (self.Status.NEGOTIATING, self.Status.OFFER_ACCEPTED): DemandStateLog.Event.ACCEPTED,
            (self.Status.MATCHING, self.Status.OFFER_ACCEPTED): DemandStateLog.Event.ACCEPTED,
            (self.Status.PAUSED, self.Status.OFFER_ACCEPTED): DemandStateLog.Event.ACCEPTED,
            (self.Status.OFFER_ACCEPTED, self.Status.COMPLETED): DemandStateLog.Event.ACCEPTED,
            (self.Status.MATCHING, self.Status.PAUSED): DemandStateLog.Event.PAUSED,
            (self.Status.PAUSED, self.Status.MATCHING): DemandStateLog.Event.RESUMED,
        }
        event = log_events.get((old_status, new_status), DemandStateLog.Event.ACCEPTED)
        if new_status == self.Status.CANCELLED:
            event = DemandStateLog.Event.CANCELLED

        DemandStateLog.objects.create(
            demand_id=self.demand_id,
            event=event,
            metadata={
                "from": old_status,
                "to": new_status,
                "reason": reason,
            },
        )

        return self


class SellerTrustScore(models.Model):
    seller_id = models.IntegerField(unique=True, db_index=True)
    trust_score = models.DecimalField(max_digits=5, decimal_places=2)
    positive_reviews = models.PositiveIntegerField(default=0)
    negative_reviews = models.PositiveIntegerField(default=0)
    fraud_flags = models.PositiveIntegerField(default=0)
    completed_orders = models.PositiveIntegerField(default=0)
    dispute_count = models.PositiveIntegerField(default=0)
    last_updated = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name_plural = "Seller trust scores"

    def __str__(self):
        return f"Seller#{self.seller_id} trust={self.trust_score}"


class MatchNotificationLog(models.Model):
    class Status(models.TextChoices):
        SENT = "sent", "Sent"
        EXPIRED = "expired", "Expired"
        RESPONDED = "responded", "Responded"

    demand_id = models.IntegerField(db_index=True)
    seller_id = models.IntegerField(db_index=True)
    threshold_used = models.FloatField()
    sent_at = models.DateTimeField(auto_now_add=True)
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.SENT)

    class Meta:
        unique_together = ("demand_id", "seller_id")
        verbose_name_plural = "Match notification logs"

    def __str__(self):
        return f"Demand#{self.demand_id} → Seller#{self.seller_id} [{self.status}]"


class NotificationDispatch(models.Model):
    """Idempotency + delivery record for one event → one recipient.

    dedupe_key = "<event>:<recipient_id>:<demand_id>[:<episode>]".
    Exactly one dispatch row exists per logical notification. When a task
    is retried (or matching re-runs) it hits the same key, the existing
    row short-circuits the send, and no duplicate is created in the
    notification centre or pushed to any device. For events that can
    legitimately recur on the same demand (paused/resumed/failed →
    reopened) an ``episode`` counter disambiguates separate occurrences.

    channel_results stores what each channel returned, so push delivery
    is auditable against the matching state.
    """
    dedupe_key = models.CharField(max_length=255, unique=True)
    event = models.CharField(max_length=50, db_index=True)
    recipient_id = models.IntegerField(db_index=True)
    demand_id = models.IntegerField(null=True, blank=True, db_index=True)
    in_app_notification_id = models.PositiveIntegerField(null=True, blank=True)
    channel_results = models.JSONField(default=dict, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("-created_at",)
        verbose_name_plural = "Notification dispatches"

    def __str__(self):
        return f"{self.event} → user#{self.recipient_id} (demand#{self.demand_id})"


class MatchOfferTracking(models.Model):
    class OfferStatus(models.TextChoices):
        SENT = "sent", "Sent"
        ACCEPTED = "accepted", "Accepted"
        REJECTED = "rejected", "Rejected"
        EXPIRED = "expired", "Expired"

    demand_id = models.IntegerField(db_index=True)
    seller_id = models.IntegerField(db_index=True)
    offer_status = models.CharField(max_length=20, choices=OfferStatus.choices, default=OfferStatus.SENT)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        unique_together = ("demand_id", "seller_id")
        verbose_name_plural = "Match offer tracking"

    def __str__(self):
        return f"Demand#{self.demand_id} → Seller#{self.seller_id} [{self.offer_status}]"


class SellerMatchingStatus(models.Model):
    seller_id = models.IntegerField(unique=True, db_index=True)
    suspended = models.BooleanField(default=False)
    banned = models.BooleanField(default=False)
    under_investigation = models.BooleanField(default=False)
    whitelisted = models.BooleanField(default=False)
    # Admin-controlled per-category offer authorisation (a seller blocked
    # here is not authorised to submit offers in that category, and is
    # excluded from matching for demands in it).
    blocked_categories = models.ManyToManyField(
        "marketplace.Category", blank=True, related_name="matching_blocked_statuses",
    )
    manual_trust_score = models.DecimalField(
        max_digits=5, decimal_places=2, null=True, blank=True
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name_plural = "Seller matching statuses"

    def __str__(self):
        return (
            f"Seller#{self.seller_id} "
            f"(suspended={self.suspended}, banned={self.banned})"
        )


class BuyerMatchingStatus(models.Model):
    buyer = models.OneToOneField(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, unique=True
    )
    suspended = models.BooleanField(default=False)
    banned = models.BooleanField(default=False)
    under_investigation = models.BooleanField(default=False)
    whitelisted = models.BooleanField(default=False)
    manual_trust_score = models.DecimalField(
        max_digits=5, decimal_places=2, null=True, blank=True
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name_plural = "Buyer matching statuses"

    def __str__(self):
        return (
            f"Buyer#{self.buyer_id} "
            f"(suspended={self.suspended}, banned={self.banned})"
        )


class MatchingConfig(models.Model):
    enable_ai_matching = models.BooleanField(default=True)
    enable_wave_notifications = models.BooleanField(default=True)
    auto_match_enabled = models.BooleanField(default=False)
    auto_match_min_score = models.DecimalField(max_digits=6, decimal_places=2, default=Decimal("70.00"))
    max_waves_per_demand = models.PositiveIntegerField(default=3)
    wave_interval_minutes = models.PositiveIntegerField(default=30)
    sellers_per_wave = models.PositiveIntegerField(default=10)
    trust_score_decay_days = models.PositiveIntegerField(default=90)

    # ── Matching Controls ────────────────────────────────────────────────
    matching_enabled = models.BooleanField(default=True)
    matching_paused = models.BooleanField(default=False)
    threshold_default = models.DecimalField(max_digits=3, decimal_places=2, default=Decimal("0.90"))
    threshold_min = models.DecimalField(max_digits=3, decimal_places=2, default=Decimal("0.50"))
    wave_interval_hours = models.PositiveIntegerField(default=24)

    # ── Trust Weights ────────────────────────────────────────────────────
    review_impact_weight = models.DecimalField(max_digits=5, decimal_places=2, default=Decimal("1.00"))
    dispute_penalty_weight = models.DecimalField(max_digits=5, decimal_places=2, default=Decimal("2.00"))
    fraud_penalty_weight = models.DecimalField(max_digits=5, decimal_places=2, default=Decimal("5.00"))

    # ── AI Controls ──────────────────────────────────────────────────────
    embedding_model = models.CharField(max_length=100, default="all-MiniLM-L6-v2")
    similarity_weight = models.DecimalField(max_digits=3, decimal_places=2, default=Decimal("0.40"))
    semantic_matching_enabled = models.BooleanField(default=True)

    # ── Scoring v2 weights (supplier recommendation factors) ─────────────
    # Component weights for Matcher._compute_final_score. Defaults reproduce
    # the legacy formula exactly: similarity_weight (0.40) semantic, plus the
    # remaining 0.60 split evenly across trust / feedback / delivery /
    # response / subscription (0.12 each). New factor weights default to
    # 0.00 so no existing ranking changes until an admin tunes them after
    # populating the new seller profile data.
    weight_trust = models.DecimalField(max_digits=3, decimal_places=2, default=Decimal("0.12"))
    weight_feedback = models.DecimalField(max_digits=3, decimal_places=2, default=Decimal("0.12"))
    weight_delivery = models.DecimalField(max_digits=3, decimal_places=2, default=Decimal("0.12"))
    weight_response = models.DecimalField(max_digits=3, decimal_places=2, default=Decimal("0.12"))
    weight_subscription = models.DecimalField(max_digits=3, decimal_places=2, default=Decimal("0.12"))
    weight_category_fit = models.DecimalField(max_digits=3, decimal_places=2, default=Decimal("0.00"))
    weight_location = models.DecimalField(max_digits=3, decimal_places=2, default=Decimal("0.00"))
    weight_budget = models.DecimalField(max_digits=3, decimal_places=2, default=Decimal("0.00"))
    weight_completion = models.DecimalField(max_digits=3, decimal_places=2, default=Decimal("0.00"))
    weight_workload = models.DecimalField(max_digits=3, decimal_places=2, default=Decimal("0.00"))
    weight_availability = models.DecimalField(max_digits=3, decimal_places=2, default=Decimal("0.00"))

    # ── Eligibility controls (Phase 4) ──────────────────────────────────
    # Budget is a HARD eligibility gate evaluated on verified (completed
    # order) pricing when a sample exists: a seller whose median unit
    # price exceeds budget * (1 + tolerance%) is excluded from matching.
    # Sellers without pricing history are never excluded on budget.
    budget_tolerance_percent = models.DecimalField(
        max_digits=5, decimal_places=2, default=Decimal("10.00"),
        help_text="Budget over-allowance % for hard budget eligibility",
    )
    # Optional platform switch: when enabled, matching requires a
    # currently active, unexpired subscription. Default off so the open
    # marketplace behaviour is preserved until an admin flips it.
    require_active_subscription = models.BooleanField(default=False)

    # ── Admin control centre (Phase 10) ─────────────────────────────────
    # Progressive wave settings. wave_interval_hours is the seller
    # notification response window (the beat task re-evaluates matching
    # / reduces the threshold on this cadence).
    threshold_reduction = models.DecimalField(
        max_digits=3, decimal_places=2, default=Decimal("0.05"),
        help_text="Threshold reduction per expansion (percentage points "
                  "as a fraction, e.g. 0.05 = 5pp)",
    )
    REMINDER_POLICIES = (
        ("none", "No reminders"),
        ("single", "One reminder after the response window"),
        ("repeated", "Reminder on every expansion"),
    )
    reminder_policy = models.CharField(
        max_length=20, choices=REMINDER_POLICIES, default="none",
    )
    MIN_THRESHOLD_POLICIES = (
        ("keep_matching", "Keep running waves at the minimum threshold"),
        ("cancel_matching", "Stop matching when the minimum threshold is reached"),
    )
    min_threshold_policy = models.CharField(
        max_length=20, choices=MIN_THRESHOLD_POLICIES, default="keep_matching",
    )

    # Global evaluation switches (Phase 10 A). Toggling one off removes
    # the corresponding evaluation stage — it never re-admits a seller
    # excluded by a HARD gate (account/admin flags, verification when
    # required, blocks, category unavailability).
    capacity_evaluation_enabled = models.BooleanField(default=True)
    geographic_evaluation_enabled = models.BooleanField(default=True)
    reputation_ranking_enabled = models.BooleanField(default=True)

    # Supplier eligibility controls (Phase 10 D). min_trust_score is a
    # matching-eligibility floor only; admin bans/suspensions are always
    # evaluated first and can never be overridden by any scoring setting.
    min_trust_score = models.DecimalField(
        max_digits=5, decimal_places=2, default=Decimal("0.00"),
        help_text="Minimum trust score for matching eligibility (0 = off)",
    )
    require_identity_verified = models.BooleanField(default=True)
    restricted_regions = models.CharField(
        max_length=500, blank=True, default="",
        help_text="Comma-separated regions/locations. When set, a seller "
                  "must cover at least one of them (or nationwide) to be "
                  "matched. Empty = no platform-level restriction.",
    )
    require_capacity_data = models.BooleanField(
        default=False,
        help_text="When enabled, sellers who never declared any fulfilment "
                  "capacity are excluded from matching",
    )
    # Platform default when a demand doesn't explicitly state partial
    # fulfilment (BuyerRequest.allows_partial_fulfilment is NULL).
    partial_fulfilment_default = models.BooleanField(default=False)

    # ── Notification Controls ────────────────────────────────────────────
    notif_push_enabled = models.BooleanField(default=True)
    notif_email_enabled = models.BooleanField(default=True)
    notif_rate_limit_per_hour = models.PositiveIntegerField(default=60)
    notif_spam_mode = models.BooleanField(default=False)

    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = "Matching Configuration"
        verbose_name_plural = "Matching Configuration"
        permissions = (
            # Phase 10 (J): read-only analytics is separate from the
            # permissions that change matching configuration; sensitive
            # overrides require the elevated permission.
            ("configure_matching", "Can configure the matching engine"),
            ("override_matching", "Can apply sensitive matching overrides"),
            ("view_matching_analytics", "Can view matching analytics"),
        )

    def __str__(self):
        return f"Matching Config (AI={self.enable_ai_matching}, Waves={self.enable_wave_notifications})"


class AdminActionLog(models.Model):
    """Audit trail for every administrative matching action (Phase 10 I).

    Records who acted, what they touched, when, and why. Never deleted;
    dispute-style auditability is the point.
    """
    admin = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.PROTECT,
        related_name="matching_admin_actions",
    )
    action = models.CharField(max_length=60, db_index=True)
    target_type = models.CharField(max_length=40, blank=True, default="")
    target_id = models.CharField(max_length=60, blank=True, default="")
    reason = models.TextField(blank=True, default="")
    metadata = models.JSONField(default=dict, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("-created_at",)
        verbose_name_plural = "Admin action logs"

    def __str__(self):
        return f"{self.action} → {self.target_type}#{self.target_id} by {self.admin_id}"


class DemandSellerExclusion(models.Model):
    """A seller manually excluded from ONE demand by an administrator.

    This is a hard exclusion for the matching engine: no score, wave or
    re-run may notify this seller about this demand while the row
    exists. Account-level restrictions are not duplicated here — they
    live on SellerMatchingStatus / account flags.
    """
    demand_id = models.IntegerField(db_index=True)
    seller_id = models.IntegerField(db_index=True)
    reason = models.TextField(blank=True, default="")
    excluded_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.PROTECT, null=True,
        related_name="matching_demand_exclusions",
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        unique_together = ("demand_id", "seller_id")
        ordering = ("-created_at",)
        verbose_name_plural = "Demand seller exclusions"

    def __str__(self):
        return f"Demand#{self.demand_id} excludes seller#{self.seller_id}"


class AiEmbeddingError(models.Model):
    """Embedding generation failures observed by AIClient (Phase 10 E).

    Written best-effort (own exception guard): logging a failure must
    never break matching. Secrets are never stored.
    """
    class Context(models.TextChoices):
        DEMAND = "demand", "Demand"
        SELLER = "seller", "Seller"
        OTHER = "other", "Other"

    backend = models.CharField(max_length=60)
    context = models.CharField(
        max_length=20, choices=Context.choices, default=Context.OTHER,
    )
    ref_id = models.IntegerField(null=True, blank=True)
    message = models.TextField(blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("-created_at",)
        verbose_name_plural = "AI embedding errors"

    def __str__(self):
        return f"Embedding error ({self.backend}/{self.context}#{self.ref_id})"
