"""Section 19: authentication and demand lifecycle through the public API.

Registration, refresh rotation and logout are exercised end-to-end because
the discovery work relies on those endpoints to obtain and revoke the same
tokens the rest of the app uses. The demand workflow then proves a bearer
token still authorises create/edit/withdraw and that the seller Feed follows
each change. No business rule is re-implemented here.
"""

from unittest.mock import patch

from django.core.cache import cache
from rest_framework import status
from rest_framework.test import APITestCase

from accounts.models import BuyerProfile, User
from marketplace.models import BuyerRequest, Category

LOGIN_URL = "/api/auth/login/"
REFRESH_URL = "/api/auth/token/refresh/"
LOGOUT_URL = "/api/auth/logout/"
PROFILE_URL = "/api/auth/profile/"
REGISTER_URL = "/api/auth/register/"


class AuthSessionRegressionTests(APITestCase):
    @classmethod
    def setUpTestData(cls):
        cls.user = User.objects.create_user(
            email="session@test.com", username="session",
            password="testpass123", first_name="Sam", last_name="Session",
            is_buyer=True,
        )

    def setUp(self):
        cache.clear()

    def login(self, email="session@test.com", password="testpass123"):
        return self.client.post(
            LOGIN_URL, {"email": email, "password": password}, format="json",
        )

    def test_registration_then_login_returns_usable_tokens(self):
        registered = self.client.post(
            REGISTER_URL,
            {
                "email": "newbuyer@test.com",
                "password": "testpass123",
                "password2": "testpass123",
                "role": "buyer",
                "first_name": "New",
                "last_name": "Buyer",
            },
            format="json",
        )
        self.assertEqual(
            registered.status_code, status.HTTP_201_CREATED,
            registered.content[:400],
        )
        user = User.objects.get(email="newbuyer@test.com")
        self.assertTrue(user.is_buyer)
        self.assertTrue(BuyerProfile.objects.filter(user=user).exists())
        self.assertTrue(registered.data["access"])

        logged_in = self.login("newbuyer@test.com", "testpass123")
        self.assertEqual(logged_in.status_code, status.HTTP_200_OK)
        self.assertEqual(logged_in.data["user"]["email"], "newbuyer@test.com")

    def test_wrong_password_is_rejected(self):
        response = self.login(password="not-the-password")

        self.assertEqual(response.status_code, status.HTTP_401_UNAUTHORIZED)
        self.assertNotIn("access", response.data)

    def test_login_refresh_profile_and_logout_round_trip(self):
        logged_in = self.login()
        self.assertEqual(logged_in.status_code, status.HTTP_200_OK)
        self.assertTrue(logged_in.data["access"])
        self.assertTrue(logged_in.data["refresh"])
        self.assertEqual(logged_in.data["user"]["email"], "session@test.com")

        profile = self.client.get(
            PROFILE_URL,
            HTTP_AUTHORIZATION=f"Bearer {logged_in.data['access']}",
        )
        self.assertEqual(profile.status_code, status.HTTP_200_OK)
        self.assertEqual(profile.data["email"], "session@test.com")

        # Rotation is enabled, so the refresh call returns the pair that
        # logout must revoke.
        refreshed = self.client.post(
            REFRESH_URL, {"refresh": logged_in.data["refresh"]}, format="json",
        )
        self.assertEqual(refreshed.status_code, status.HTTP_200_OK)
        self.assertTrue(refreshed.data["access"])
        self.assertTrue(refreshed.data["refresh"])

        logged_out = self.client.post(
            LOGOUT_URL,
            {"refresh": refreshed.data["refresh"]},
            format="json",
            HTTP_AUTHORIZATION=f"Bearer {refreshed.data['access']}",
        )
        self.assertEqual(
            logged_out.status_code, status.HTTP_204_NO_CONTENT,
            logged_out.content[:400],
        )

        reused = self.client.post(
            REFRESH_URL, {"refresh": refreshed.data["refresh"]}, format="json",
        )
        self.assertEqual(reused.status_code, status.HTTP_401_UNAUTHORIZED)
        self.assertNotIn("access", reused.data)

    def test_logout_requires_authentication(self):
        logged_in = self.login()

        response = self.client.post(
            LOGOUT_URL, {"refresh": logged_in.data["refresh"]}, format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_401_UNAUTHORIZED)


class DemandSessionRegressionTests(APITestCase):
    """Create/edit/withdraw a demand with the token a real client uses."""

    @classmethod
    def setUpTestData(cls):
        cls.buyer = User.objects.create_user(
            email="demand-buyer@test.com", username="demand-buyer",
            password="testpass123", is_buyer=True,
        )
        cls.seller = User.objects.create_user(
            email="demand-seller@test.com", username="demand-seller",
            password="testpass123", is_seller=True,
        )
        cls.admin = User.objects.create_superuser(
            email="demand-admin@test.com", username="demand-admin",
            password="testpass123",
        )
        cls.category = Category.objects.create(
            name="Building materials", slug="session-building-materials",
        )

    def setUp(self):
        cache.clear()
        self._run_patch = patch(
            "apps.matching_engine.services.matcher.Matcher.run_for_demand",
            lambda self, demand_id: [],
        )
        self._run_patch.start()
        self.addCleanup(self._run_patch.stop)
        tokens = self.client.post(
            LOGIN_URL,
            {"email": "demand-buyer@test.com", "password": "testpass123"},
            format="json",
        )
        self.auth = {"HTTP_AUTHORIZATION": f"Bearer {tokens.data['access']}"}

    def test_create_edit_and_withdraw_demand_with_bearer_token(self):
        created = self.client.post(
            "/api/buyer-requests/",
            {
                "category": self.category.id,
                "title": "Cement bags",
                "description": "Need cement for a small build.",
                "budget": "300.00",
                "quantity": 20,
                "location": "Lagos",
                "urgency": "medium",
            },
            format="json",
            **self.auth,
        )
        self.assertEqual(
            created.status_code, status.HTTP_201_CREATED,
            created.content[:400],
        )
        demand_id = created.data["id"]
        self.assertEqual(
            BuyerRequest.objects.get(pk=demand_id).buyer_id, self.buyer.pk,
        )

        self.client.force_authenticate(self.admin)
        approved = self.client.post(
            f"/api/admin/demands/{demand_id}/approve/",
            {"note": "Approved by regression suite"}, format="json",
        )
        self.assertEqual(
            approved.status_code, status.HTTP_200_OK, approved.content[:400],
        )

        self.client.force_authenticate(self.seller)
        feed = self.client.get("/api/discovery/feed/", {"page_size": 50})
        self.assertIn(
            demand_id, [row["id"] for row in feed.data["results"]],
        )

        self.client.force_authenticate(None)
        edited = self.client.patch(
            f"/api/buyer-requests/{demand_id}/",
            {"title": "Cement bags (revised)"},
            format="json",
            **self.auth,
        )
        self.assertEqual(
            edited.status_code, status.HTTP_200_OK, edited.content[:400],
        )

        self.client.force_authenticate(self.seller)
        feed = self.client.get("/api/discovery/feed/", {"page_size": 50})
        row = next(r for r in feed.data["results"] if r["id"] == demand_id)
        self.assertEqual(row["title"], "Cement bags (revised)")

        self.client.force_authenticate(None)
        withdrawn = self.client.delete(
            f"/api/buyer-requests/{demand_id}/", **self.auth,
        )
        self.assertEqual(
            withdrawn.status_code, status.HTTP_204_NO_CONTENT,
            withdrawn.content[:400],
        )

        self.client.force_authenticate(self.seller)
        feed = self.client.get("/api/discovery/feed/", {"page_size": 50})
        self.assertNotIn(
            demand_id, [row["id"] for row in feed.data["results"]],
        )
