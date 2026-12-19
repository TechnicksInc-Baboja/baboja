from rest_framework import serializers

from .models import PlatformSetting


class PlatformSettingSerializer(serializers.ModelSerializer):
    class Meta:
        model = PlatformSetting
        fields = ("key", "value", "value_type", "label", "updated_at")
        read_only_fields = ("key", "value_type", "label", "updated_at")


class PlatformSettingUpdateSerializer(serializers.Serializer):
    settings = serializers.DictField(
        child=serializers.JSONField(),
        help_text="Dict of key → new value pairs",
    )
