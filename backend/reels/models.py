from django.conf import settings
from django.db import models

from common.models import TimestampedModel
from common.uploads import reel_thumbnail_upload_to, reel_video_upload_to

User = settings.AUTH_USER_MODEL


class Reel(TimestampedModel):
    """A short buyer video about a demand or a standalone seller showcase.

    Buyer Reels keep their linked demand as the source of truth. Seller
    showcases are standalone and expire after the configured lifetime.
    """

    class ModerationStatus(models.TextChoices):
        APPROVED = "approved", "Approved"
        SUSPENDED = "suspended", "Suspended"
        REJECTED = "rejected", "Rejected"

    creator = models.ForeignKey(
        User, on_delete=models.CASCADE, related_name="reels",
    )
    demand = models.ForeignKey(
        "marketplace.BuyerRequest", on_delete=models.CASCADE,
        related_name="reels", null=True, blank=True,
    )
    caption = models.TextField(blank=True)
    video = models.FileField(upload_to=reel_video_upload_to)
    thumbnail = models.ImageField(
        upload_to=reel_thumbnail_upload_to, null=True, blank=True,
    )
    duration_ms = models.PositiveIntegerField(
        default=0,
        help_text="Creator-reported video length, measured by the uploader.",
    )
    moderation_status = models.CharField(
        max_length=20, choices=ModerationStatus.choices,
        default=ModerationStatus.APPROVED,
    )
    expires_at = models.DateTimeField()
    is_deleted = models.BooleanField(default=False)
    deleted_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ("-created_at",)
        indexes = [
            models.Index(fields=["creator", "-created_at"]),
            models.Index(fields=["-created_at"]),
            models.Index(fields=["moderation_status", "created_at"]),
            models.Index(fields=["expires_at"]),
        ]

    def __str__(self):
        subject = f"demand {self.demand_id}" if self.demand_id else "seller showcase"
        return f"Reel {self.pk} by {self.creator_id} about {subject}"


class ReelCommentAccess(models.Model):
    user = models.ForeignKey(
        User, on_delete=models.CASCADE, related_name="reel_comment_accesses",
    )
    expires_at = models.DateTimeField()
    amount_paid = models.DecimalField(max_digits=12, decimal_places=2)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("-created_at",)
        indexes = [models.Index(fields=["user", "expires_at"])]

    def __str__(self):
        return f"Reel comment access for {self.user_id} until {self.expires_at}"


class ReelComment(models.Model):
    reel = models.ForeignKey(Reel, on_delete=models.CASCADE, related_name="comments")
    user = models.ForeignKey(
        User, on_delete=models.CASCADE, related_name="reel_comments",
    )
    content = models.TextField(max_length=1000)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("created_at",)
        indexes = [models.Index(fields=["reel", "created_at"])]

    def __str__(self):
        return f"Comment #{self.pk} on Reel {self.reel_id}"


class ReelView(models.Model):
    """One viewer's playback progress on one Reel.

    Opening a Reel is not a watch. ``watched_ms`` records actual playback
    progress reported by the player, and ``completed`` records reaching the
    end, so ranking can tell a real view from an accidental tap.
    """

    reel = models.ForeignKey(Reel, on_delete=models.CASCADE, related_name="views")
    viewer = models.ForeignKey(User, on_delete=models.CASCADE, related_name="reel_views")
    watched_ms = models.PositiveIntegerField(default=0)
    completed = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        unique_together = ("reel", "viewer")
        indexes = [models.Index(fields=["reel", "viewer"])]

    def __str__(self):
        return f"{self.viewer_id} watched reel {self.reel_id}"


class ReelReaction(models.Model):
    class Kind(models.TextChoices):
        LIKE = "like", "Like"

    reel = models.ForeignKey(Reel, on_delete=models.CASCADE, related_name="reactions")
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="reel_reactions")
    reaction = models.CharField(max_length=20, choices=Kind.choices, default=Kind.LIKE)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        unique_together = ("reel", "user")
        indexes = [models.Index(fields=["reel", "reaction"])]

    def __str__(self):
        return f"{self.user_id} liked reel {self.reel_id}"


class ReelSave(models.Model):
    reel = models.ForeignKey(Reel, on_delete=models.CASCADE, related_name="saves")
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="reel_saves")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        unique_together = ("reel", "user")
        indexes = [models.Index(fields=["reel"])]

    def __str__(self):
        return f"{self.user_id} saved reel {self.reel_id}"


class ReelShare(models.Model):
    """One share action, recorded at most once per viewer per day."""

    reel = models.ForeignKey(Reel, on_delete=models.CASCADE, related_name="shares")
    user = models.ForeignKey(
        User, null=True, blank=True, on_delete=models.SET_NULL,
        related_name="reel_shares",
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("-created_at",)
        indexes = [models.Index(fields=["reel", "created_at"])]

    def __str__(self):
        return f"{self.user_id or 'guest'} shared reel {self.reel_id}"


class ReelReport(models.Model):
    class Reason(models.TextChoices):
        SPAM = "spam", "Spam"
        MISLEADING = "misleading", "Misleading"
        HARASSMENT = "harassment", "Harassment"
        INAPPROPRIATE = "inappropriate", "Inappropriate"
        OTHER = "other", "Other"

    class Status(models.TextChoices):
        PENDING = "pending", "Pending"
        REVIEWED = "reviewed", "Reviewed"
        ACTIONED = "actioned", "Actioned"

    reel = models.ForeignKey(Reel, on_delete=models.CASCADE, related_name="reports")
    reporter = models.ForeignKey(User, on_delete=models.CASCADE, related_name="reel_reports")
    reason = models.CharField(max_length=20, choices=Reason.choices)
    details = models.TextField(blank=True)
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.PENDING)
    created_at = models.DateTimeField(auto_now_add=True)
    reviewed_at = models.DateTimeField(null=True, blank=True)
    reviewed_by = models.ForeignKey(
        User, null=True, blank=True, on_delete=models.SET_NULL,
        related_name="reviewed_reel_reports",
    )
    resolution_note = models.TextField(blank=True)

    class Meta:
        unique_together = ("reel", "reporter")
        ordering = ("-created_at",)
        indexes = [models.Index(fields=["status", "-created_at"])]

    def __str__(self):
        return f"{self.reporter_id} reported reel {self.reel_id}: {self.reason}"
