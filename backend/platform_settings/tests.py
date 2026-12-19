"""Only Chief can read and change sensitive platform settings.

The settings include the commission fee and the wallet that receives
commission. A finance officer could previously rewrite those (or the contact
fee recipient used as the commission fallback) and redirect money. Staff have
no finance access, and unknown keys are rejected.
"""
from datetime import timedelta
from decimal import Decimal

from django.contrib.auth import get_user_model
from django.urls import reverse
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APITestCase

from accounts.models import StaffPermission, StaffPermissionAssignment, StaffProfile
from marketplace.escrow import get_commission_fee
from reels.models import Reel

from .models import PlatformSetting

User = get_user_model()


def make_user(email, **extra):
    return User.objects.create_user(
        email=email, password="testpass123", username=email.split("@")[0], **extra
    )


def make_staff(email, role, codenames):
    user = make_user(email, is_staff=True)
    profile = StaffProfile.objects.create(user=user, role=role)
    for permission in StaffPermission.objects.filter(codename__in=codenames):
        StaffPermissionAssignment.objects.create(
            staff_profile=profile, permission=permission,
        )
    return user


class AdminPlatformSettingsPermissionTests(APITestCase):
    def setUp(self):
        PlatformSetting.objects.create(
            key="platform_commission_fee", value="1.00", label="Commission",
        )
        PlatformSetting.objects.create(
            key="platform_name", value="Test", label="Name",
        )
        PlatformSetting.objects.create(
            key="wallet_contact_fee", value="500.00", label="Contact fee",
        )
        PlatformSetting.objects.create(
            key="wallet_contact_fee_recipient",
            value="owner@example.com", label="Contact fee recipient",
        )

        self.chief = make_user(
            email="settings-super@test.com",
            is_staff=True,
        )
        StaffProfile.objects.create(
            user=self.chief, role=StaffProfile.Role.CHIEF,
        )
        self.staff = make_staff(
            "settings-staff@test.com", StaffProfile.Role.STAFF,
            ["manage_wallets"],
        )
        self.moderator = make_staff(
            "settings-staff-moderation@test.com", StaffProfile.Role.STAFF,
            ["manage_disputes"],
        )

    def _put_settings(self, user, settings):
        self.client.force_authenticate(user=user)
        return self.client.put(
            reverse("admin-settings"), {"settings": settings}, format="json",
        )

    def _commission(self):
        return PlatformSetting.objects.get(key="platform_commission_fee").value

    def test_staff_cannot_read_fee_settings(self):
        self.client.force_authenticate(user=self.staff)

        response = self.client.get(reverse("admin-fees"))

        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_staff_cannot_update_fee_settings(self):
        self.client.force_authenticate(user=self.staff)

        response = self.client.put(
            reverse("admin-fees"),
            {"settings": {"buyer_contact_fee": "725.50"}},
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)
        self.assertFalse(
            PlatformSetting.objects.filter(key="buyer_contact_fee").exists(),
        )

    def test_chief_can_update_fee_settings(self):
        self.client.force_authenticate(user=self.chief)

        response = self.client.put(
            reverse("admin-fees"),
            {"settings": {"buyer_contact_fee": "725.50"}},
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(
            PlatformSetting.objects.get(key="buyer_contact_fee").value, "725.50",
        )

    def test_fee_settings_reject_invalid_values(self):
        self.client.force_authenticate(user=self.chief)

        for values in (
            {"reel_seller_post_fee": "-1"},
            {"reel_comment_access_hours": "1.5"},
            {"buyer_contact_duration_days": "0"},
        ):
            response = self.client.put(
                reverse("admin-fees"), {"settings": values}, format="json",
            )
            self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

        self.client.force_authenticate(user=self.chief)
        response = self.client.put(
            reverse("admin-fees"),
            {"settings": {"platform_commission_percent": "100"}},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_commission_percentage_uses_entire_share_above_threshold(self):
        PlatformSetting.objects.update_or_create(
            key="platform_commission_fee",
            defaults={"value": "12.34", "label": "Flat commission"},
        )
        PlatformSetting.objects.update_or_create(
            key="platform_commission_percent",
            defaults={"value": "2.50", "label": "Percentage commission"},
        )

        self.assertEqual(get_commission_fee(Decimal("5000.00")), Decimal("12.34"))
        self.assertEqual(get_commission_fee(Decimal("5001.00")), Decimal("125.03"))

    def test_commission_percentage_defaults_to_two_percent(self):
        PlatformSetting.objects.filter(key="platform_commission_percent").delete()

        self.assertEqual(get_commission_fee(Decimal("5001.00")), Decimal("100.02"))

    def test_staff_cannot_read_platform_settings(self):
        self.client.force_authenticate(user=self.staff)
        response = self.client.get(reverse("admin-settings"))

        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_staff_cannot_rewrite_commission(self):
        response = self._put_settings(self.staff, {"platform_commission_fee": "2.00"})

        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)
        self.assertEqual(self._commission(), "1.00")

    def test_staff_cannot_rewrite_platform_settings(self):
        response = self._put_settings(self.staff, {"platform_name": "Hacked"})

        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)
        self.assertEqual(
            PlatformSetting.objects.get(key="platform_name").value, "Test"
        )

    def test_chief_can_rewrite_settings(self):
        response = self._put_settings(
            self.chief, {"platform_commission_fee": "2.00"},
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(self._commission(), "2.00")

    def test_chief_can_toggle_calls_but_non_boolean_values_are_rejected(self):
        setting, _ = PlatformSetting.objects.get_or_create(
            key="calling_enabled",
            defaults={
                "value": True,
                "value_type": "boolean",
                "label": "In-App Voice and Video Calls",
            },
        )
        setting.value = True
        setting.save(update_fields=("value",))

        response = self._put_settings(
            self.chief, {"calling_enabled": False},
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        setting = PlatformSetting.objects.get(key="calling_enabled")
        self.assertIs(setting.value, False)

        invalid = self._put_settings(
            self.chief, {"calling_enabled": "false"},
        )

        self.assertEqual(invalid.status_code, status.HTTP_400_BAD_REQUEST)
        setting.refresh_from_db()
        self.assertIs(setting.value, False)

    def test_reel_expiry_change_recalculates_active_reels_without_reviving_expired(self):
        setting, _ = PlatformSetting.objects.get_or_create(
            key="reel_expiry_hours",
            defaults={
                "value": 24,
                "value_type": "decimal",
                "label": "Reel Expiry Duration (Hours)",
            },
        )
        setting.value = 24
        setting.save(update_fields=["value"])
        now = timezone.now()
        active = Reel.objects.create(
            creator=self.chief,
            video="reels/active.mp4",
            expires_at=now + timedelta(hours=24),
        )
        Reel.objects.filter(pk=active.pk).update(
            created_at=now - timedelta(hours=2),
        )
        expired = Reel.objects.create(
            creator=self.chief,
            video="reels/expired.mp4",
            expires_at=now - timedelta(minutes=1),
        )
        expired_expiry = expired.expires_at
        Reel.objects.filter(pk=expired.pk).update(
            created_at=now - timedelta(hours=30),
        )

        response = self._put_settings(
            self.chief, {"reel_expiry_hours": "6"},
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        setting.refresh_from_db()
        active.refresh_from_db()
        expired.refresh_from_db()
        self.assertEqual(setting.value, 6)
        self.assertAlmostEqual(
            (active.expires_at - now).total_seconds(),
            4 * 60 * 60,
            delta=5,
        )
        self.assertEqual(expired.expires_at, expired_expiry)

    def test_reel_expiry_setting_rejects_non_whole_or_out_of_range_hours(self):
        setting, _ = PlatformSetting.objects.get_or_create(
            key="reel_expiry_hours",
            defaults={
                "value": 24,
                "value_type": "decimal",
                "label": "Reel Expiry Duration (Hours)",
            },
        )
        setting.value = 24
        setting.save(update_fields=["value"])

        for value in ("0", "1.5", "8761"):
            response = self._put_settings(
                self.chief, {"reel_expiry_hours": value},
            )
            self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
            setting.refresh_from_db()
            self.assertEqual(setting.value, 24)

    def test_unknown_setting_keys_are_rejected(self):
        response = self._put_settings(
            self.chief, {"platform_wallet_user_id": 1},
        )

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("Unknown setting keys", str(response.data))
        self.assertFalse(
            PlatformSetting.objects.filter(key="platform_wallet_user_id").exists()
        )

    def test_staff_cannot_update_wallet_financial_settings(self):
        self.client.force_authenticate(user=self.staff)
        response = self.client.put(
            reverse("admin-wallet-settings"),
            {
                "settings": {
                    "wallet_contact_fee": "600.00",
                    "wallet_contact_fee_recipient": "attacker@example.com",
                }
            },
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)
        self.assertEqual(
            PlatformSetting.objects.get(key="wallet_contact_fee").value, "500.00"
        )
        self.assertEqual(
            PlatformSetting.objects.get(key="wallet_contact_fee_recipient").value,
            "owner@example.com",
        )

    def test_wallet_settings_are_created_with_defaults_and_can_be_configured(self):
        PlatformSetting.objects.filter(
            key__in=(
                "wallet_contact_fee",
                "wallet_contact_duration_days",
                "wallet_admin_credit_fee_percent",
            )
        ).delete()
        self.client.force_authenticate(user=self.staff)
        denied = self.client.get(reverse("admin-wallet-settings"))
        self.assertEqual(denied.status_code, status.HTTP_403_FORBIDDEN)

        self.client.force_authenticate(user=self.chief)
        response = self.client.get(reverse("admin-wallet-settings"))
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(
            {setting["key"]: setting["value"] for setting in response.data},
            {
                "wallet_contact_fee": "500.00",
                "wallet_contact_duration_days": "3",
                "wallet_admin_credit_fee_percent": "1.00",
            },
        )

        response = self.client.put(
            reverse("admin-wallet-settings"),
            {"settings": {
                "wallet_contact_fee": "750.50",
                "wallet_contact_duration_days": "5",
                "wallet_admin_credit_fee_percent": "1.25",
            }},
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(
            set(response.data["updated"]),
            {
                "wallet_contact_fee",
                "wallet_contact_duration_days",
                "wallet_admin_credit_fee_percent",
            },
        )
        self.assertEqual(
            PlatformSetting.objects.get(key="wallet_contact_fee").value,
            "750.50",
        )
        self.assertEqual(
            PlatformSetting.objects.get(key="wallet_contact_duration_days").value,
            "5",
        )
        self.assertEqual(
            PlatformSetting.objects.get(key="wallet_admin_credit_fee_percent").value,
            "1.25",
        )

    def test_wallet_settings_reject_invalid_fee_and_duration(self):
        self.client.force_authenticate(user=self.chief)

        for values in (
            {"wallet_contact_fee": "-1"},
            {"wallet_contact_fee": "1.001"},
            {"wallet_admin_credit_fee_percent": "-0.01"},
            {"wallet_admin_credit_fee_percent": "100"},
            {"wallet_admin_credit_fee_percent": "1.001"},
            {"wallet_contact_duration_days": "0"},
            {"wallet_contact_duration_days": "1.5"},
        ):
            response = self.client.put(
                reverse("admin-wallet-settings"),
                {"settings": values},
                format="json",
            )
            self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
