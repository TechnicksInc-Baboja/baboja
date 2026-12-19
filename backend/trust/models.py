from django.conf import settings
from django.db import models

from common.models import TimestampedModel

User = settings.AUTH_USER_MODEL


class TrustScore(models.Model):
    user = models.OneToOneField(User, on_delete=models.CASCADE, related_name="trust_score")
    score = models.DecimalField(max_digits=5, decimal_places=2, default=0)
    completed_orders = models.PositiveIntegerField(default=0)
    disputes_count = models.PositiveIntegerField(default=0)
    cancellations_count = models.PositiveIntegerField(default=0)
    updated_at = models.DateTimeField(auto_now=True)

    def recalculate(self):
        base = min(self.completed_orders * 5, 50)
        deductions = (self.disputes_count * 20) + (self.cancellations_count * 10)
        self.score = max(min(base - deductions, 100), 0)

    def __str__(self):
        return f"TrustScore({self.user}) = {self.score}"


class LoginLog(TimestampedModel):
    class Status(models.TextChoices):
        SUCCESS = "success", "Success"
        FAILED = "failed", "Failed"

    user = models.ForeignKey(User, null=True, blank=True, on_delete=models.SET_NULL, related_name="login_logs")
    email_used = models.EmailField()
    ip_address = models.GenericIPAddressField(null=True, blank=True)
    user_agent = models.TextField(blank=True)
    status = models.CharField(max_length=10, choices=Status.choices)

    class Meta:
        ordering = ("-created_at",)
        indexes = [
            models.Index(fields=["email_used", "status", "created_at"]),
            models.Index(fields=["ip_address", "status", "created_at"]),
        ]

    def __str__(self):
        return f"Login {self.status} for {self.email_used} @ {self.created_at}"


class UserRisk(TimestampedModel):
    class InvestigationStatus(models.TextChoices):
        NONE = "none", "None"
        PENDING = "pending", "Pending"
        INVESTIGATING = "investigating", "Investigating"
        CLEAR = "clear", "Clear"
        ESCALATED = "escalated", "Escalated"

    user = models.OneToOneField(User, on_delete=models.CASCADE, related_name="risk_profile")
    risk_score = models.DecimalField(max_digits=5, decimal_places=2, default=0)
    investigation_status = models.CharField(
        max_length=20, choices=InvestigationStatus.choices,
        default=InvestigationStatus.NONE,
    )
    flagged_at = models.DateTimeField(null=True, blank=True)
    flagged_by = models.ForeignKey(User, null=True, on_delete=models.SET_NULL, related_name="flagged_users")
    investigation_note = models.TextField(blank=True)
    last_reviewed_at = models.DateTimeField(null=True, blank=True)
    last_reviewed_by = models.ForeignKey(User, null=True, on_delete=models.SET_NULL, related_name="reviewed_risk_profiles")
    multiple_accounts_detected = models.BooleanField(default=False)
    excessive_disputes = models.BooleanField(default=False)

    class Meta:
        ordering = ("-risk_score",)

    def __str__(self):
        return f"UserRisk({self.user}) = {self.risk_score}"


class RiskAlert(TimestampedModel):
    class Severity(models.TextChoices):
        LOW = "low", "Low"
        MEDIUM = "medium", "Medium"
        HIGH = "high", "High"
        CRITICAL = "critical", "Critical"

    class Status(models.TextChoices):
        OPEN = "open", "Open"
        ACKNOWLEDGED = "acknowledged", "Acknowledged"
        RESOLVED = "resolved", "Resolved"
        DISMISSED = "dismissed", "Dismissed"

    user = models.ForeignKey(User, null=True, on_delete=models.SET_NULL, related_name="risk_alerts")
    title = models.CharField(max_length=200)
    description = models.TextField(blank=True)
    severity = models.CharField(max_length=10, choices=Severity.choices, default=Severity.MEDIUM)
    status = models.CharField(max_length=15, choices=Status.choices, default=Status.OPEN)
    resolved_by = models.ForeignKey(User, null=True, on_delete=models.SET_NULL, related_name="resolved_alerts")
    resolved_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ("-created_at",)

    def __str__(self):
        return f"[{self.severity}] {self.title}"


class RiskActivityLog(TimestampedModel):
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="risk_activity_logs")
    action = models.CharField(max_length=50)
    performed_by = models.ForeignKey(User, null=True, on_delete=models.SET_NULL, related_name="risk_actions")
    note = models.TextField(blank=True)

    class Meta:
        ordering = ("-created_at",)

    def __str__(self):
        return f"{self.action} for {self.user} by {self.performed_by}"
