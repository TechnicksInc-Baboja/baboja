from datetime import timedelta

from django.utils import timezone
from rest_framework import serializers

from .models import SellerSubscription, SubscriptionPlan


class SubscriptionPlanSerializer(serializers.ModelSerializer):
    class Meta:
        model = SubscriptionPlan
        fields = ("id", "name", "slug", "price", "duration_days", "description", "features", "created_at", "updated_at")
        read_only_fields = ("id", "created_at", "updated_at")


class SellerSubscriptionSerializer(serializers.ModelSerializer):
    plan_detail = SubscriptionPlanSerializer(source="plan", read_only=True)

    class Meta:
        model = SellerSubscription
        fields = ("id", "seller", "plan", "plan_detail", "start_date", "end_date", "status", "created_at", "updated_at")
        read_only_fields = ("id", "seller", "plan_detail", "end_date", "status", "created_at", "updated_at")

    def create(self, validated_data):
        plan = validated_data["plan"]
        seller = validated_data["seller"]
        start_date = validated_data.get("start_date", timezone.now())
        end_date = start_date + timedelta(days=plan.duration_days)
        return SellerSubscription.objects.create(
            seller=seller, plan=plan,
            start_date=start_date, end_date=end_date,
            status=SellerSubscription.Status.ACTIVE,
        )
