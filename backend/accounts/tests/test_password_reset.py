"""Password reset by emailed link.

The link is rendered from FRONTEND_URL and carries Django's one-time token;
changing the password invalidates it because the token hashes the old hash.
"""
import re

from django.conf import settings
from django.contrib.auth import get_user_model
from django.core import mail
from rest_framework.test import APITestCase

User = get_user_model()

FORGOT_URL = "/api/auth/forgot-password/"
RESET_URL = "/api/auth/reset-password/"
GENERIC_DETAIL = (
    "If an account with that email exists, a password reset link has been sent."
)

LINK_RE = re.compile(r"/reset-password/(?P<uid>[^/\s]+)/(?P<token>[^/\s]+)")


class PasswordResetTests(APITestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            username="buyer1", email="buyer1@example.com", password="OldPass123!",
            is_buyer=True,
        )

    def request_reset(self, email="buyer1@example.com"):
        return self.client.post(FORGOT_URL, {"email": email}, format="json")

    def link_parts(self):
        body = mail.outbox[0].body
        match = LINK_RE.search(body)
        self.assertIsNotNone(match, "reset link missing from email body")
        return match.group("uid"), match.group("token")

    def test_known_email_receives_link_and_generic_response(self):
        response = self.request_reset()

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["detail"], GENERIC_DETAIL)
        self.assertEqual(len(mail.outbox), 1)
        self.assertIn(self.user.email, mail.outbox[0].to)
        self.assertIn(settings.FRONTEND_URL.rstrip("/"), mail.outbox[0].body)
        uid, token = self.link_parts()
        self.assertTrue(uid)
        self.assertTrue(token)

    def test_unknown_email_gets_same_response_without_email(self):
        response = self.request_reset("nobody@example.com")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["detail"], GENERIC_DETAIL)
        self.assertEqual(len(mail.outbox), 0)

    def test_valid_link_changes_password(self):
        self.request_reset()
        uid, token = self.link_parts()

        response = self.client.post(
            RESET_URL,
            {"uid": uid, "token": token, "password": "NewPass456!", "password2": "NewPass456!"},
            format="json",
        )

        self.assertEqual(response.status_code, 200)
        self.user.refresh_from_db()
        self.assertTrue(self.user.check_password("NewPass456!"))
        self.assertFalse(self.user.check_password("OldPass123!"))

    def test_link_cannot_be_used_twice(self):
        self.request_reset()
        uid, token = self.link_parts()
        payload = {"uid": uid, "token": token, "password": "NewPass456!", "password2": "NewPass456!"}

        first = self.client.post(RESET_URL, payload, format="json")
        second = self.client.post(RESET_URL, payload, format="json")

        self.assertEqual(first.status_code, 200)
        self.assertEqual(second.status_code, 400)
        self.assertIn("token", second.data)

    def test_invalid_token_is_rejected(self):
        self.request_reset()
        uid, _ = self.link_parts()

        response = self.client.post(
            RESET_URL,
            {"uid": uid, "token": "not-a-real-token", "password": "NewPass456!", "password2": "NewPass456!"},
            format="json",
        )

        self.assertEqual(response.status_code, 400)
        self.assertIn("token", response.data)
        self.user.refresh_from_db()
        self.assertTrue(self.user.check_password("OldPass123!"))

    def test_mismatched_passwords_are_rejected(self):
        self.request_reset()
        uid, token = self.link_parts()

        response = self.client.post(
            RESET_URL,
            {"uid": uid, "token": token, "password": "NewPass456!", "password2": "Different789!"},
            format="json",
        )

        self.assertEqual(response.status_code, 400)
        self.assertIn("password2", response.data)

    def test_short_password_is_rejected(self):
        self.request_reset()
        uid, token = self.link_parts()

        response = self.client.post(
            RESET_URL,
            {"uid": uid, "token": token, "password": "short", "password2": "short"},
            format="json",
        )

        self.assertEqual(response.status_code, 400)
        self.assertIn("password", response.data)
