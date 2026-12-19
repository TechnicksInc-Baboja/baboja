"""Regression tests for direct (email/password) registration.

Direct signup used to return HTTP 500 whenever the username derived from
the email local-part was already taken or contained characters the
username field rejects. Google signup de-duplicated usernames, which made
it look like only Google registration worked.
"""
from django.conf import settings
from django.contrib.auth import get_user_model
from rest_framework.test import APITestCase

from ..models import BuyerProfile, SellerProfile

User = get_user_model()

REGISTER_URL = "/api/auth/register/"


def payload(email, role="buyer", password="StrongPass123!"):
    return {
        "first_name": "Test",
        "last_name": "User",
        "email": email,
        "password": password,
        "password2": password,
        "role": role,
    }


class DirectRegistrationTests(APITestCase):
    def test_buyer_can_register(self):
        response = self.client.post(
            REGISTER_URL, payload("new-buyer@example.com"), format="json")

        self.assertEqual(response.status_code, 201)
        user = User.objects.get(email="new-buyer@example.com")
        self.assertTrue(user.is_buyer)
        self.assertFalse(user.is_seller)
        self.assertTrue(BuyerProfile.objects.filter(user=user).exists())
        self.assertIn("access", response.data)

    def test_seller_can_register(self):
        response = self.client.post(
            REGISTER_URL, payload("new-seller@example.com", role="seller"),
            format="json")

        self.assertEqual(response.status_code, 201)
        user = User.objects.get(email="new-seller@example.com")
        self.assertTrue(user.is_seller)
        self.assertFalse(user.is_buyer)
        self.assertTrue(SellerProfile.objects.filter(user=user).exists())

    def test_taken_username_is_suffixed_instead_of_500(self):
        User.objects.create_user(
            email="taken@other.com", username="taken", password="x")

        response = self.client.post(
            REGISTER_URL, payload("taken@example.com"), format="json")

        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.data["user"]["username"], "taken1")

    def test_invalid_username_characters_are_removed(self):
        response = self.client.post(
            REGISTER_URL, payload("john!doe@example.com"), format="json")

        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.data["user"]["username"], "johndoe")

    def test_duplicate_email_returns_400_not_500(self):
        first = self.client.post(
            REGISTER_URL, payload("duplicate@example.com"), format="json")
        self.assertEqual(first.status_code, 201)

        second = self.client.post(
            REGISTER_URL, payload("duplicate@example.com"), format="json")

        self.assertEqual(second.status_code, 400)
        self.assertIn("email", second.data)

    def test_password_mismatch_returns_400(self):
        data = payload("mismatch@example.com")
        data["password2"] = "DifferentPass123!"

        response = self.client.post(REGISTER_URL, data, format="json")

        self.assertEqual(response.status_code, 400)
        self.assertIn("password2", response.data)

    def test_notification_failure_does_not_break_registration(self):
        from unittest.mock import patch

        with patch(
            "accounts.views.Notification.objects.create",
            side_effect=RuntimeError("notification backend down"),
        ):
            response = self.client.post(
                REGISTER_URL, payload("notify-fail@example.com"),
                format="json")

        self.assertEqual(response.status_code, 201)
        self.assertTrue(
            User.objects.filter(email="notify-fail@example.com").exists())


class GoogleRegistrationTests(APITestCase):
    URL = "/api/auth/google/"

    def _post_google(self, data=None, email="ada@example.com",
                     given_name="Ada", family_name="Lovelace"):
        from unittest.mock import Mock, patch

        google_response = Mock(status_code=200)
        google_response.json.return_value = {
            "email": email,
            "given_name": given_name,
            "family_name": family_name,
            "aud": settings.GOOGLE_CLIENT_ID,
            "email_verified": "true",
        }
        payload = {"token": "fake-google-token"}
        payload.update(data or {})
        with patch("accounts.views.requests.get", return_value=google_response):
            return self.client.post(self.URL, payload, format="json")

    def test_google_signup_creates_buyer_profile_and_unique_username(self):
        User.objects.create_user(
            email="existing@other.com", username="Ada", password="x")

        response = self._post_google()

        self.assertEqual(response.status_code, 200)
        user = User.objects.get(email="ada@example.com")
        self.assertTrue(user.is_buyer)
        self.assertFalse(user.is_seller)
        self.assertEqual(user.username, "Ada1")
        self.assertTrue(BuyerProfile.objects.filter(user=user).exists())

    def test_google_signup_can_create_seller_profile(self):
        response = self._post_google({"role": "seller"})

        self.assertEqual(response.status_code, 200)
        user = User.objects.get(email="ada@example.com")
        self.assertTrue(user.is_seller)
        self.assertFalse(user.is_buyer)
        self.assertTrue(SellerProfile.objects.filter(user=user).exists())
        self.assertFalse(BuyerProfile.objects.filter(user=user).exists())

    def test_google_signup_rejects_invalid_role(self):
        response = self._post_google({"role": "admin"})

        self.assertEqual(response.status_code, 400)
        self.assertIn("role", response.data)
        self.assertFalse(User.objects.filter(email="ada@example.com").exists())

    def test_existing_google_user_keeps_their_role(self):
        seller = User.objects.create_user(
            email="ada@example.com", username="ada", password="x")
        seller.is_seller = True
        seller.save()
        SellerProfile.objects.get_or_create(user=seller)

        response = self._post_google({"role": "buyer"})

        self.assertEqual(response.status_code, 200)
        seller.refresh_from_db()
        self.assertTrue(seller.is_seller)
        self.assertFalse(seller.is_buyer)
        self.assertFalse(BuyerProfile.objects.filter(user=seller).exists())

    @staticmethod
    def _google_response(status_code=200, **claims):
        from unittest.mock import Mock

        response = Mock(status_code=status_code)
        response.json.return_value = claims
        return response

    def test_google_token_issued_for_another_app_is_rejected(self):
        from unittest.mock import patch

        foreign = self._google_response(
            email="ada@example.com",
            aud="another-app.apps.googleusercontent.com",
            email_verified="true",
        )
        with patch("accounts.views.requests.get", return_value=foreign):
            response = self.client.post(
                self.URL, {"token": "foreign-token"}, format="json")

        self.assertEqual(response.status_code, 401)
        self.assertFalse(User.objects.filter(email="ada@example.com").exists())

    def test_unverified_google_email_is_rejected(self):
        from unittest.mock import patch

        unverified = self._google_response(
            email="ada@example.com",
            aud=settings.GOOGLE_CLIENT_ID,
            email_verified="false",
        )
        with patch("accounts.views.requests.get", return_value=unverified):
            response = self.client.post(
                self.URL, {"token": "unverified-token"}, format="json")

        self.assertEqual(response.status_code, 401)
        self.assertFalse(User.objects.filter(email="ada@example.com").exists())

    def test_access_token_audience_is_checked_before_userinfo(self):
        from unittest.mock import patch

        not_an_id_token = self._google_response(400, error="invalid_token")
        wrong_audience = self._google_response(
            aud="another-app.apps.googleusercontent.com")
        with patch(
            "accounts.views.requests.get",
            side_effect=[not_an_id_token, wrong_audience],
        ) as mock_get:
            response = self.client.post(
                self.URL, {"token": "access-token"}, format="json")

        self.assertEqual(response.status_code, 401)
        self.assertEqual(mock_get.call_count, 2)
        self.assertFalse(User.objects.filter(email="ada@example.com").exists())
