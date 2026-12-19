"""Regression tests for token refresh after an account status change.

Bans were enforced only when an access token was used, so a banned user could
keep refreshing for the 30-day refresh lifetime.
"""
from django.contrib.auth import get_user_model
from rest_framework import status
from rest_framework.test import APITestCase
from rest_framework_simplejwt.tokens import RefreshToken

User = get_user_model()

REFRESH_URL = "/api/auth/token/refresh/"


class TokenRefreshAccountStatusTests(APITestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email="user@test.com", username="user", password="testpass123", is_buyer=True
        )
        self.refresh = str(RefreshToken.for_user(self.user))

    def _refresh(self):
        return self.client.post(REFRESH_URL, {"refresh": self.refresh}, format="json")

    def test_active_user_can_refresh(self):
        response = self._refresh()

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertIn("access", response.data)

    def test_banned_user_cannot_refresh(self):
        self.user.account_status = User.AccountStatus.BANNED
        self.user.save(update_fields=("account_status",))

        response = self._refresh()

        self.assertEqual(response.status_code, status.HTTP_401_UNAUTHORIZED)
        self.assertNotIn("access", response.data)

    def test_suspended_user_cannot_refresh(self):
        self.user.account_status = User.AccountStatus.SUSPENDED
        self.user.save(update_fields=("account_status",))

        response = self._refresh()

        self.assertEqual(response.status_code, status.HTTP_401_UNAUTHORIZED)
        self.assertNotIn("access", response.data)

    def test_deleted_user_cannot_refresh(self):
        self.user.delete()

        response = self._refresh()

        self.assertEqual(response.status_code, status.HTTP_401_UNAUTHORIZED)
        self.assertNotIn("access", response.data)

    def test_garbage_token_is_still_rejected(self):
        response = self.client.post(
            REFRESH_URL, {"refresh": "not-a-token"}, format="json")

        self.assertEqual(response.status_code, status.HTTP_401_UNAUTHORIZED)

    def test_reactivated_user_can_refresh_again(self):
        self.user.account_status = User.AccountStatus.SUSPENDED
        self.user.save(update_fields=("account_status",))
        self.assertEqual(self._refresh().status_code, status.HTTP_401_UNAUTHORIZED)

        self.user.account_status = User.AccountStatus.ACTIVE
        self.user.save(update_fields=("account_status",))

        self.assertEqual(self._refresh().status_code, status.HTTP_200_OK)
