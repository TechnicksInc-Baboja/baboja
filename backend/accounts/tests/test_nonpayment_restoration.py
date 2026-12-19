from datetime import timedelta
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APITestCase
from rest_framework_simplejwt.tokens import RefreshToken

User = get_user_model()

LOGIN_URL = "/api/auth/login/"
REFRESH_URL = "/api/auth/token/refresh/"
GOOGLE_URL = "/api/auth/google/"
PROFILE_URL = "/api/auth/profile/"


class NonpaymentAuthenticationTests(APITestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email="timed-suspension@test.com",
            username="timed-suspension",
            password="testpass123",
            is_buyer=True,
        )
        refresh = RefreshToken.for_user(self.user)
        self.refresh = str(refresh)
        self.access = str(refresh.access_token)

    def suspend(self, *, source, until, is_active=True):
        self.user.account_status = User.AccountStatus.SUSPENDED
        self.user.suspension_source = source
        self.user.suspended_until = until
        self.user.is_active = is_active
        self.user.save(update_fields=(
            "account_status", "suspension_source", "suspended_until", "is_active",
        ))

    def test_expired_timed_suspension_restores_during_token_refresh(self):
        self.suspend(
            source=User.SuspensionSource.NONPAYMENT,
            until=timezone.now() - timedelta(minutes=1),
        )

        response = self.client.post(
            REFRESH_URL, {"refresh": self.refresh}, format="json"
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)
        self.assertIn("access", response.data)
        self.user.refresh_from_db()
        self.assertEqual(self.user.account_status, User.AccountStatus.ACTIVE)
        self.assertEqual(self.user.suspension_source, "")
        self.assertIsNone(self.user.suspended_until)

    def test_future_timed_suspension_blocks_token_refresh(self):
        self.suspend(
            source=User.SuspensionSource.NONPAYMENT,
            until=timezone.now() + timedelta(hours=1),
        )

        response = self.client.post(
            REFRESH_URL, {"refresh": self.refresh}, format="json"
        )

        self.assertEqual(response.status_code, status.HTTP_401_UNAUTHORIZED)
        self.user.refresh_from_db()
        self.assertEqual(self.user.account_status, User.AccountStatus.SUSPENDED)

    def test_indefinite_admin_suspension_blocks_refresh_even_with_past_deadline(self):
        self.suspend(
            source="",
            until=timezone.now() - timedelta(days=1),
            is_active=False,
        )

        response = self.client.post(
            REFRESH_URL, {"refresh": self.refresh}, format="json"
        )

        self.assertEqual(response.status_code, status.HTTP_401_UNAUTHORIZED)
        self.user.refresh_from_db()
        self.assertEqual(self.user.account_status, User.AccountStatus.SUSPENDED)
        self.assertEqual(self.user.suspension_source, "")

    def test_expired_timed_suspension_restores_during_password_login(self):
        self.suspend(
            source=User.SuspensionSource.NONPAYMENT,
            until=timezone.now() - timedelta(minutes=1),
        )

        response = self.client.post(
            LOGIN_URL,
            {"email": self.user.email, "password": "testpass123"},
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)
        self.user.refresh_from_db()
        self.assertEqual(self.user.account_status, User.AccountStatus.ACTIVE)

    def test_future_timed_suspension_blocks_password_login(self):
        self.suspend(
            source=User.SuspensionSource.NONPAYMENT,
            until=timezone.now() + timedelta(hours=1),
        )

        response = self.client.post(
            LOGIN_URL,
            {"email": self.user.email, "password": "testpass123"},
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.user.refresh_from_db()
        self.assertEqual(self.user.account_status, User.AccountStatus.SUSPENDED)

    def test_expired_timed_suspension_restores_during_google_login(self):
        self.suspend(
            source=User.SuspensionSource.NONPAYMENT,
            until=timezone.now() - timedelta(minutes=1),
        )
        identity = {"email": self.user.email, "email_verified": True}

        with patch("accounts.views.GoogleLoginView._fetch_identity", return_value=identity):
            response = self.client.post(GOOGLE_URL, {"token": "test-token"}, format="json")

        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)
        self.user.refresh_from_db()
        self.assertEqual(self.user.account_status, User.AccountStatus.ACTIVE)

    def test_future_timed_suspension_blocks_google_login(self):
        self.suspend(
            source=User.SuspensionSource.NONPAYMENT,
            until=timezone.now() + timedelta(hours=1),
        )
        identity = {"email": self.user.email, "email_verified": True}

        with patch("accounts.views.GoogleLoginView._fetch_identity", return_value=identity):
            response = self.client.post(GOOGLE_URL, {"token": "test-token"}, format="json")

        self.assertEqual(response.status_code, status.HTTP_401_UNAUTHORIZED)
        self.user.refresh_from_db()
        self.assertEqual(self.user.account_status, User.AccountStatus.SUSPENDED)

    def test_existing_access_token_restores_expired_timed_suspension(self):
        self.suspend(
            source=User.SuspensionSource.NONPAYMENT,
            until=timezone.now() - timedelta(minutes=1),
        )

        response = self.client.get(
            PROFILE_URL,
            HTTP_AUTHORIZATION=f"Bearer {self.access}",
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)
        self.user.refresh_from_db()
        self.assertEqual(self.user.account_status, User.AccountStatus.ACTIVE)

    def test_existing_access_token_cannot_bypass_admin_suspension(self):
        self.suspend(
            source="",
            until=timezone.now() - timedelta(days=1),
            is_active=False,
        )

        response = self.client.get(
            PROFILE_URL,
            HTTP_AUTHORIZATION=f"Bearer {self.access}",
        )

        self.assertEqual(response.status_code, status.HTTP_401_UNAUTHORIZED)
        self.user.refresh_from_db()
        self.assertEqual(self.user.account_status, User.AccountStatus.SUSPENDED)


class NonpaymentRestorationTaskTests(TestCase):
    def test_celery_task_restores_expired_timed_suspensions(self):
        user = User.objects.create_user(
            email="task-restored@test.com",
            username="task-restored",
            password="testpass123",
            is_buyer=True,
            account_status=User.AccountStatus.SUSPENDED,
            suspension_source=User.SuspensionSource.NONPAYMENT,
            suspended_until=timezone.now() - timedelta(minutes=1),
        )

        from accounts.tasks import restore_expired_nonpayment_suspensions_task

        result = restore_expired_nonpayment_suspensions_task.apply().get()

        self.assertEqual(result, {"restored": 1})
        user.refresh_from_db()
        self.assertEqual(user.account_status, User.AccountStatus.ACTIVE)
        self.assertEqual(user.suspension_source, "")
        self.assertIsNone(user.suspended_until)
