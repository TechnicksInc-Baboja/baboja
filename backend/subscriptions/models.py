from decimal import Decimal

from django.conf import settings
from django.core.validators import MinValueValidator
from django.db import models

from common.models import TimestampedModel


class SubscriptionPlan(TimestampedModel):
    name = models.CharField(max_length=200)
    slug = models.SlugField(unique=True, db_index=True)
    price = models.DecimalField(max_digits=10, decimal_places=2, validators=[MinValueValidator(Decimal("0.00"))])
    duration_days = models.PositiveIntegerField()
    description = models.TextField(blank=True)
    features = models.JSONField(default=dict, blank=True)

    class Meta:
        ordering = ("price",)

    def __str__(self):
        return self.name


class SellerSubscription(TimestampedModel):
    class Status(models.TextChoices):
        ACTIVE = "active", "Active"
        EXPIRED = "expired", "Expired"
        CANCELLED = "cancelled", "Cancelled"

    seller = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="subscriptions")
    plan = models.ForeignKey(SubscriptionPlan, on_delete=models.PROTECT, related_name="subscriptions")
    start_date = models.DateTimeField()
    end_date = models.DateTimeField()
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.ACTIVE)

    class Meta:
        ordering = ("-start_date",)

    def __str__(self):
        return f"{self.seller} - {self.plan.name}"
