"""Public marketplace payloads must not leak contact emails.

The demand feed and public profiles are unauthenticated, and offers are shown
to buyers who have not paid the contact fee yet. None of those payloads may
include an email address.
"""
from decimal import Decimal

from django.contrib.auth import get_user_model
from rest_framework import status
from rest_framework.test import APITestCase

from ..models import BuyerRequest, Category, Offer

User = get_user_model()


class PublicPayloadPrivacyTests(APITestCase):
    @classmethod
    def setUpTestData(cls):
        cls.buyer = User.objects.create_user(
            email="private-buyer@test.com", password="testpass123",
            username="private-buyer", is_buyer=True,
        )
        cls.named_buyer = User.objects.create_user(
            email="named-buyer@test.com", password="testpass123",
            username="named-buyer", first_name="Jane", last_name="Doe",
            is_buyer=True,
        )
        cls.seller = User.objects.create_user(
            email="private-seller@test.com", password="testpass123",
            username="private-seller", first_name="Ada", last_name="Obi",
            is_seller=True,
        )
        cls.category = Category.objects.create(name="Privacy", slug="privacy-feed")
        cls.demand = BuyerRequest.objects.create(
            buyer=cls.buyer, category=cls.category, title="Private demand",
            budget=Decimal("100.00"), status=BuyerRequest.Status.OPEN,
            is_public=True,
        )
        cls.demand.moderation_status = BuyerRequest.ModerationStatus.APPROVED
        cls.demand.save(update_fields=["moderation_status"])
        cls.named_demand = BuyerRequest.objects.create(
            buyer=cls.named_buyer, category=cls.category, title="Named demand",
            budget=Decimal("200.00"), status=BuyerRequest.Status.OPEN,
            is_public=True,
        )
        cls.named_demand.moderation_status = BuyerRequest.ModerationStatus.APPROVED
        cls.named_demand.save(update_fields=["moderation_status"])
        cls.offer = Offer.objects.create(
            buyer_request=cls.demand, seller=cls.seller,
            offered_price=Decimal("90.00"), message="Offer", delivery_days=3,
        )

    def test_public_demand_feed_hides_buyer_email(self):
        response = self.client.get("/api/buyer-requests/")

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertNotIn("private-buyer@test.com", str(response.data))
        anonymous = next(
            r for r in response.data["results"] if r["title"] == "Private demand"
        )
        self.assertEqual(anonymous["buyer_name"], "Anonymous buyer")
        self.assertEqual(anonymous["buyer"], "Anonymous buyer")

    def test_public_demand_feed_prefers_display_name(self):
        response = self.client.get("/api/buyer-requests/")
        named = next(
            r for r in response.data["results"] if r["title"] == "Named demand"
        )

        self.assertEqual(named["buyer_name"], "Jane Doe")
        self.assertEqual(named["buyer"], "Jane Doe")

    def test_offer_payload_hides_seller_email(self):
        self.client.force_authenticate(user=self.buyer)

        response = self.client.get(f"/api/buyer-requests/{self.demand.pk}/offers/")

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        results = response.data.get("results", response.data)
        self.assertEqual(len(results), 1)
        self.assertNotIn("private-seller@test.com", str(results))
        payload = results[0]
        self.assertEqual(payload["seller"], "Ada Obi")
        self.assertNotIn("email", payload["seller_profile"])

    def test_public_seller_profile_hides_email(self):
        response = self.client.get(f"/api/sellers/{self.seller.pk}/profile/")

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertNotIn("email", response.data)
        self.assertNotIn("private-seller@test.com", str(response.data))

    def test_public_buyer_profile_hides_email(self):
        response = self.client.get(f"/api/buyers/{self.buyer.pk}/profile/")

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertNotIn("email", response.data)
        self.assertNotIn("private-buyer@test.com", str(response.data))
