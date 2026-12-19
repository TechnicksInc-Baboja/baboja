from rest_framework import serializers

from .models import LiveSession


class LiveSessionSerializer(serializers.ModelSerializer):
    seller = serializers.StringRelatedField(read_only=True)

    class Meta:
        model = LiveSession
        fields = (
            "id", "seller", "title", "description", "status",
            "started_at", "ended_at", "created_at", "updated_at",
        )
        read_only_fields = ("id", "seller", "status", "started_at", "ended_at", "created_at", "updated_at")
