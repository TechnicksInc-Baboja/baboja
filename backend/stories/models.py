from django.conf import settings
from django.db import models

from common.models import TimestampedModel
from common.uploads import story_media_upload_to

User = settings.AUTH_USER_MODEL


class Story(TimestampedModel):
    """A temporary update about one of the creator's own buyer demands.

    A Story never replaces the demand it talks about: it only points at it.
    Whether the demand is still open is read live from the demand, so a Story
    about a completed or withdrawn demand is history, not a live listing.
    """

    class ModerationStatus(models.TextChoices):
        APPROVED = "approved", "Approved"
        SUSPENDED = "suspended", "Suspended"
        REJECTED = "rejected", "Rejected"

    creator = models.ForeignKey(
        User, on_delete=models.CASCADE, related_name="stories",
    )
    demand = models.ForeignKey(
        "marketplace.BuyerRequest", on_delete=models.CASCADE,
        related_name="stories",
    )
    body = models.TextField(blank=True)
    expires_at = models.DateTimeField(db_index=True)
    moderation_status = models.CharField(
        max_length=20, choices=ModerationStatus.choices,
        default=ModerationStatus.APPROVED,
    )
    is_deleted = models.BooleanField(default=False)
    deleted_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ("-created_at",)
        indexes = [
            models.Index(fields=["creator", "-created_at"]),
            models.Index(fields=["-created_at"]),
            models.Index(fields=["moderation_status", "expires_at"]),
        ]

    def __str__(self):
        return f"Story {self.pk} by {self.creator_id} about demand {self.demand_id}"


class StoryMedia(models.Model):
    class MediaType(models.TextChoices):
        IMAGE = "image", "Image"
        VIDEO = "video", "Video"

    story = models.ForeignKey(Story, on_delete=models.CASCADE, related_name="media")
    media_type = models.CharField(max_length=10, choices=MediaType.choices)
    file = models.FileField(upload_to=story_media_upload_to)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("created_at",)

    def __str__(self):
        return f"{self.media_type} for story {self.story_id}"


class StoryView(models.Model):
    story = models.ForeignKey(Story, on_delete=models.CASCADE, related_name="views")
    viewer = models.ForeignKey(User, on_delete=models.CASCADE, related_name="story_views")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        unique_together = ("story", "viewer")
        indexes = [models.Index(fields=["viewer", "story"])]

    def __str__(self):
        return f"{self.viewer_id} viewed story {self.story_id}"


class StoryReaction(models.Model):
    class Kind(models.TextChoices):
        LIKE = "like", "Like"
        INTERESTED = "interested", "Interested"
        CELEBRATE = "celebrate", "Celebrate"

    story = models.ForeignKey(Story, on_delete=models.CASCADE, related_name="reactions")
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="story_reactions")
    reaction = models.CharField(max_length=20, choices=Kind.choices, default=Kind.LIKE)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        unique_together = ("story", "user")
        indexes = [models.Index(fields=["story", "reaction"])]

    def __str__(self):
        return f"{self.user_id} reacted {self.reaction} to story {self.story_id}"


class StoryHide(models.Model):
    story = models.ForeignKey(Story, on_delete=models.CASCADE, related_name="hides")
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="story_hides")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        unique_together = ("story", "user")

    def __str__(self):
        return f"{self.user_id} hid story {self.story_id}"


class StoryReport(models.Model):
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

    story = models.ForeignKey(Story, on_delete=models.CASCADE, related_name="reports")
    reporter = models.ForeignKey(User, on_delete=models.CASCADE, related_name="story_reports")
    reason = models.CharField(max_length=20, choices=Reason.choices)
    details = models.TextField(blank=True)
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.PENDING)
    created_at = models.DateTimeField(auto_now_add=True)
    reviewed_at = models.DateTimeField(null=True, blank=True)
    reviewed_by = models.ForeignKey(
        User, null=True, blank=True, on_delete=models.SET_NULL,
        related_name="reviewed_story_reports",
    )
    resolution_note = models.TextField(blank=True)

    class Meta:
        unique_together = ("story", "reporter")
        ordering = ("-created_at",)
        indexes = [models.Index(fields=["status", "-created_at"])]

    def __str__(self):
        return f"{self.reporter_id} reported story {self.story_id}: {self.reason}"
