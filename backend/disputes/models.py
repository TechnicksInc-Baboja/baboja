from decimal import Decimal

from django.conf import settings
from django.core.validators import MinValueValidator
from django.db import models

from common.models import TimestampedModel
from common.uploads import dispute_evidence_upload_to

User = settings.AUTH_USER_MODEL


class Dispute(TimestampedModel):
    class Status(models.TextChoices):
        OPEN = "open", "Open"
        REVIEWING = "reviewing", "Reviewing"
        RESOLVED = "resolved", "Resolved"
        REJECTED = "rejected", "Rejected"

    class Priority(models.TextChoices):
        LOW = "low", "Low"
        MEDIUM = "medium", "Medium"
        HIGH = "high", "High"
        CRITICAL = "critical", "Critical"

    class ResolutionType(models.TextChoices):
        FULL_RELEASE = "full_release", "Full Release"
        FULL_REFUND = "full_refund", "Full Refund"
        SPLIT = "split", "Split"

    order = models.ForeignKey("marketplace.Order", on_delete=models.CASCADE, related_name="disputes")
    raised_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="disputes")
    reason = models.CharField(max_length=200)
    description = models.TextField()
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.OPEN)
    priority = models.CharField(max_length=20, choices=Priority.choices, default=Priority.MEDIUM)
    resolved_at = models.DateTimeField(null=True, blank=True)

    resolution_type = models.CharField(max_length=20, choices=ResolutionType.choices, null=True, blank=True)
    settled_amount_buyer = models.DecimalField(max_digits=12, decimal_places=2, null=True, blank=True)
    settled_amount_seller = models.DecimalField(max_digits=12, decimal_places=2, null=True, blank=True)
    resolved_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name="resolved_disputes")
    admin_notes = models.TextField(blank=True)
    reviewed_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name="reviewing_disputes")

    class Meta:
        ordering = ("-created_at",)

    def __str__(self):
        return f"Dispute #{self.id} for Order #{self.order_id} ({self.status})"


class DisputeEvidence(TimestampedModel):
    dispute = models.ForeignKey(Dispute, on_delete=models.CASCADE, related_name="evidence")
    submitted_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="evidence_submissions")
    file = models.FileField(upload_to=dispute_evidence_upload_to)
    description = models.TextField(blank=True)

    class Meta:
        ordering = ("created_at",)

    def __str__(self):
        return f"Evidence #{self.id} for Dispute #{self.dispute_id}"


class DisputeAuditLog(TimestampedModel):
    dispute = models.ForeignKey(Dispute, on_delete=models.CASCADE, related_name="audit_logs")
    action = models.CharField(max_length=30)
    from_status = models.CharField(max_length=30, null=True, blank=True)
    to_status = models.CharField(max_length=30, null=True, blank=True)
    note = models.TextField(blank=True)
    performed_by = models.ForeignKey(User, null=True, on_delete=models.SET_NULL)

    class Meta:
        ordering = ("-created_at",)

    def __str__(self):
        return f"Audit #{self.id} for Dispute #{self.dispute_id}: {self.action}"
