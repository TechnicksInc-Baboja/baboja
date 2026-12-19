from django.core.cache import cache
from django.db import transaction
from rest_framework import permissions, status, views
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response

from accounts.permissions import HasStaffPermission, IsSuperuser, is_chief
from reels.config import REEL_EXPIRY_SETTING_KEY, parse_reel_expiry_hours
from reels.services import update_active_reel_expirations

from .models import PlatformSetting
from .serializers import PlatformSettingSerializer, PlatformSettingUpdateSerializer
from .fees import (
    FEE_SETTING_DEFAULTS,
    ensure_fee_settings,
    validate_fee_updates,
)

PUBLIC_SETTING_KEYS = {"platform_name", "platform_currency"}
PUBLIC_SETTINGS_CACHE_KEY = "platform:public_settings"
PUBLIC_SETTINGS_CACHE_TTL = 60


class AdminSettingListView(views.APIView):
    """Get all settings as key→value dict, or update one or more settings.

    Only Chief can read or update platform settings.
    """
    permission_classes = (permissions.IsAuthenticated, HasStaffPermission)
    required_staff_permission = "manage_wallets"

    def get_permissions(self):
        if self.request.method in permissions.SAFE_METHODS:
            return [permission() for permission in self.permission_classes]
        return [permissions.IsAuthenticated(), IsSuperuser()]

    def get(self, request):
        qs = PlatformSetting.objects.all()
        serializer = PlatformSettingSerializer(qs, many=True)
        return Response(serializer.data)

    def put(self, request):
        ser = PlatformSettingUpdateSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        updates = ser.validated_data["settings"]
        if "calling_enabled" in updates and not isinstance(updates["calling_enabled"], bool):
            raise ValidationError({
                "settings": {
                    "calling_enabled": "This setting must be a boolean.",
                },
            })
        existing_keys = set(PlatformSetting.objects.values_list("key", flat=True))
        unknown = sorted(set(updates) - existing_keys)
        if unknown:
            raise ValidationError({
                "settings": f"Unknown setting keys: {', '.join(unknown)}."
            })
        if REEL_EXPIRY_SETTING_KEY in updates:
            try:
                updates[REEL_EXPIRY_SETTING_KEY] = parse_reel_expiry_hours(
                    updates[REEL_EXPIRY_SETTING_KEY],
                )
            except ValueError as exc:
                raise ValidationError({
                    "settings": {REEL_EXPIRY_SETTING_KEY: str(exc)}
                }) from exc
        normalized_fees = validate_fee_updates(updates)
        if REEL_EXPIRY_SETTING_KEY in normalized_fees:
            normalized_fees[REEL_EXPIRY_SETTING_KEY] = parse_reel_expiry_hours(
                normalized_fees[REEL_EXPIRY_SETTING_KEY],
            )
        updates.update(normalized_fees)

        updated = []
        with transaction.atomic():
            for key, value in updates.items():
                changed = PlatformSetting.objects.filter(key=key).update(value=value)
                if changed:
                    updated.append(key)
            if REEL_EXPIRY_SETTING_KEY in updates:
                update_active_reel_expirations(
                    updates[REEL_EXPIRY_SETTING_KEY],
                )
        cache.delete(PUBLIC_SETTINGS_CACHE_KEY)
        return Response({"updated": updated}, status=status.HTTP_200_OK)


class AdminFeeSettingsView(views.APIView):
    permission_classes = (permissions.IsAuthenticated, HasStaffPermission)
    required_staff_permission = "manage_wallets"

    def get_permissions(self):
        if self.request.method in permissions.SAFE_METHODS:
            return [permission() for permission in self.permission_classes]
        return [permissions.IsAuthenticated(), IsSuperuser()]

    def get(self, request):
        settings = ensure_fee_settings()
        return Response({
            "settings": PlatformSettingSerializer(settings, many=True).data,
            "can_manage_commission": is_chief(request.user),
        })

    def put(self, request):
        serializer = PlatformSettingUpdateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        updates = serializer.validated_data["settings"]
        unknown = sorted(set(updates) - set(FEE_SETTING_DEFAULTS))
        if unknown:
            raise ValidationError({
                "settings": f"Unknown fee setting keys: {', '.join(unknown)}."
            })

        ensure_fee_settings()
        updates = validate_fee_updates(updates)
        if REEL_EXPIRY_SETTING_KEY in updates:
            updates[REEL_EXPIRY_SETTING_KEY] = parse_reel_expiry_hours(
                updates[REEL_EXPIRY_SETTING_KEY],
            )
        updated = []
        with transaction.atomic():
            for key, value in updates.items():
                changed = PlatformSetting.objects.filter(key=key).update(value=value)
                if changed:
                    updated.append(key)
            if REEL_EXPIRY_SETTING_KEY in updates:
                update_active_reel_expirations(updates[REEL_EXPIRY_SETTING_KEY])
        return Response({"updated": updated}, status=status.HTTP_200_OK)


class PublicSettingListView(views.APIView):
    """Public read-only view for safe-to-expose settings."""
    permission_classes = (permissions.AllowAny,)

    def get(self, request):
        data = cache.get(PUBLIC_SETTINGS_CACHE_KEY)
        if data is None:
            qs = PlatformSetting.objects.filter(key__in=PUBLIC_SETTING_KEYS)
            data = {s.key: s.value for s in qs}
            cache.set(PUBLIC_SETTINGS_CACHE_KEY, data, PUBLIC_SETTINGS_CACHE_TTL)
        return Response(data)
