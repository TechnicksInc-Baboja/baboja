from django.conf import settings
from django.db import models
from django.db.models import Q
from django.utils import timezone

from common.models import TimestampedModel
from common.uploads import message_attachment_upload_to


class Conversation(TimestampedModel):
    class Status(models.TextChoices):
        PENDING = "pending", "Pending"
        ACTIVE = "active", "Active"
        REJECTED = "rejected", "Rejected"

    buyer = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="conversations_as_buyer")
    seller = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="conversations_as_seller")
    order = models.OneToOneField("marketplace.Order", on_delete=models.CASCADE, null=True, blank=True, related_name="conversation")
    buyer_request = models.ForeignKey("marketplace.BuyerRequest", on_delete=models.CASCADE, related_name="conversations")
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.PENDING)
    rejected_at = models.DateTimeField(null=True, blank=True)
    rejection_count = models.PositiveIntegerField(default=0)
    buyer_last_read_at = models.DateTimeField(null=True, blank=True)
    seller_last_read_at = models.DateTimeField(null=True, blank=True)
    # Short-lived typing signals for the standalone chat app. They expire
    # automatically after a few seconds (see messaging.presence).
    buyer_typing_at = models.DateTimeField(null=True, blank=True)
    seller_typing_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ("-created_at",)
        constraints = [
            models.UniqueConstraint(fields=("seller", "buyer_request"), name="unique_conversation_per_seller_request")
        ]
        indexes = [
            models.Index(fields=["buyer", "updated_at"]),
            models.Index(fields=["seller", "updated_at"]),
        ]

    def __str__(self):
        return f"Conversation #{self.id} ({self.status})"


class Message(TimestampedModel):
    conversation = models.ForeignKey(Conversation, on_delete=models.CASCADE, related_name="messages")
    sender = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="messages")
    content = models.TextField(blank=True, default="")
    attachment = models.FileField(upload_to=message_attachment_upload_to, null=True, blank=True)

    class Meta:
        ordering = ("created_at",)
        indexes = [
            models.Index(fields=["conversation", "created_at"]),
        ]

    def __str__(self):
        return f"Message #{self.id} from {self.sender} in Conversation #{self.conversation_id}"


class CallSession(TimestampedModel):
    class Mode(models.TextChoices):
        AUDIO = "audio", "Audio"
        VIDEO = "video", "Video"

    class Status(models.TextChoices):
        RINGING = "ringing", "Ringing"
        CONNECTED = "connected", "Connected"
        ENDED = "ended", "Ended"
        DECLINED = "declined", "Declined"
        BUSY = "busy", "Busy"
        CANCELLED = "cancelled", "Cancelled"
        MISSED = "missed", "Missed"
        FAILED = "failed", "Failed"

    conversation = models.ForeignKey(
        Conversation, on_delete=models.CASCADE, related_name="calls",
    )
    initiator = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE,
        related_name="calls_initiated",
    )
    recipient = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE,
        related_name="calls_received",
    )
    mode = models.CharField(max_length=8, choices=Mode.choices)
    status = models.CharField(
        max_length=12, choices=Status.choices, default=Status.RINGING,
    )
    offer = models.JSONField()
    answer = models.JSONField(null=True, blank=True)
    answered_at = models.DateTimeField(null=True, blank=True)
    ended_at = models.DateTimeField(null=True, blank=True)
    duration_seconds = models.PositiveIntegerField(default=0)
    end_reason = models.CharField(max_length=32, blank=True, default="")
    last_activity_at = models.DateTimeField(default=timezone.now)

    class Meta:
        ordering = ("-created_at",)
        constraints = [
            models.UniqueConstraint(
                fields=("conversation",),
                condition=Q(status__in=("ringing", "connected")),
                name="one_active_call_per_conversation",
            ),
        ]
        indexes = [
            models.Index(fields=("conversation", "status", "created_at")),
            models.Index(fields=("recipient", "status", "created_at")),
            models.Index(fields=("initiator", "status")),
            models.Index(fields=("initiator", "created_at")),
        ]

    def __str__(self):
        return f"{self.get_mode_display()} call #{self.id} ({self.status})"


class CallRestriction(TimestampedModel):
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="call_restrictions",
    )
    imposed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="call_restrictions_imposed",
    )
    reason = models.TextField()
    expires_at = models.DateTimeField(null=True, blank=True)
    is_active = models.BooleanField(default=True)
    lifted_at = models.DateTimeField(null=True, blank=True)
    lifted_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="call_restrictions_lifted",
    )

    class Meta:
        ordering = ("-created_at",)
        indexes = [
            models.Index(fields=("user", "is_active", "expires_at")),
        ]

    def __str__(self):
        return f"Call restriction for user #{self.user_id}"


class CallSignal(models.Model):
    call = models.ForeignKey(
        CallSession, on_delete=models.CASCADE, related_name="signals",
    )
    sender = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE,
        related_name="call_signals",
    )
    candidate = models.JSONField()
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("id",)
        indexes = [models.Index(fields=("call", "id"))]

    def __str__(self):
        return f"ICE candidate #{self.id} for call #{self.call_id}"
