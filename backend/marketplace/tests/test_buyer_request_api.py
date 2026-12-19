"""API-level tests for the buyer request (demand) create + image endpoints.

Covers:
- Seller accounts must never be able to create buyer requests (403 at the
  permission layer, before payload validation).
- POST /api/buyer-requests/{id}/images/ exists and stays owner-only.
- Serialized demand image URLs are absolute, matching other avatar/image fields.
"""
import base64
import tempfile
from decimal import Decimal

from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import override_settings
from rest_framework import status
from rest_framework.test import APITestCase

from accounts.models import StaffProfile
from ..models import BuyerRequest, BuyerRequestImage, Category

User = get_user_model()

TEMP_MEDIA_ROOT = tempfile.mkdtemp(prefix="br_media_test_")

# Minimal valid 1x1 PNG so ImageField validation accepts the upload.
PNG_BYTES = base64.b64decode(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="
)


def make_image(name="demand.png"):
    return SimpleUploadedFile(name, PNG_BYTES, content_type="image/png")

VALID_PAYLOAD = {
    "category": None,
    "title": "Valid demand",
    "description": "A test demand",
    "budget": "100.00",
    "quantity": 1,
    "location": "Lagos",
    "urgency": "medium",
}


class BuyerRequestCreatePermissionTests(APITestCase):
    @classmethod
    def setUpTestData(cls):
        cls.category = Category.objects.create(name="Electronics", slug="electronics")
        VALID_PAYLOAD["category"] = cls.category.id
        cls.buyer = User.objects.create_user(
            email="buyer@test.com", password="testpass123", username="buyer",
            first_name="Test", last_name="Buyer", is_buyer=True,
        )
        cls.seller = User.objects.create_user(
            email="seller@test.com", password="testpass123", username="seller",
            first_name="Test", last_name="Seller", is_seller=True,
        )
        cls.admin = User.objects.create_user(
            email="admin@test.com", password="testpass123", username="admin",
            first_name="Test", last_name="Admin", is_staff=True,
        )
        StaffProfile.objects.create(
            user=cls.admin,
            role=StaffProfile.Role.STAFF,
            is_active=True,
        )

    def test_seller_cannot_create_buyer_request(self):
        self.client.force_authenticate(user=self.seller)
        res = self.client.post("/api/buyer-requests/", VALID_PAYLOAD, format="json")
        self.assertEqual(res.status_code, status.HTTP_403_FORBIDDEN)
        self.assertEqual(
            res.data["detail"],
            "Only buyer accounts or authorized demand staff can create buyer requests.",
        )
        self.assertFalse(BuyerRequest.objects.exists())

    def test_seller_rejected_before_validation(self):
        """Sellers get 403 even when the payload is invalid — the role check
        must run at the permission layer, not after field validation."""
        self.client.force_authenticate(user=self.seller)
        res = self.client.post("/api/buyer-requests/", {}, format="json")
        self.assertEqual(res.status_code, status.HTTP_403_FORBIDDEN)
        self.assertFalse(BuyerRequest.objects.exists())

    def test_active_staff_with_demand_permission_can_create_buyer_request(self):
        self.client.force_authenticate(user=self.admin)
        res = self.client.post("/api/buyer-requests/", VALID_PAYLOAD, format="json")
        self.assertEqual(res.status_code, status.HTTP_201_CREATED)
        self.assertTrue(
            BuyerRequest.objects.filter(buyer=self.admin, title="Valid demand").exists()
        )

    def test_inactive_staff_cannot_create_buyer_request(self):
        self.admin.staff_profile.is_active = False
        self.admin.staff_profile.save(update_fields=["is_active"])
        self.client.force_authenticate(user=self.admin)

        res = self.client.post("/api/buyer-requests/", VALID_PAYLOAD, format="json")

        self.assertEqual(res.status_code, status.HTTP_403_FORBIDDEN)
        self.assertFalse(BuyerRequest.objects.exists())

    def test_buyer_can_create_buyer_request(self):
        self.client.force_authenticate(user=self.buyer)
        res = self.client.post("/api/buyer-requests/", VALID_PAYLOAD, format="json")
        self.assertEqual(res.status_code, status.HTTP_201_CREATED)
        self.assertTrue(
            BuyerRequest.objects.filter(buyer=self.buyer, title="Valid demand").exists()
        )

    def test_unauthenticated_create_rejected(self):
        res = self.client.post("/api/buyer-requests/", VALID_PAYLOAD, format="json")
        self.assertEqual(res.status_code, status.HTTP_401_UNAUTHORIZED)
        self.assertFalse(BuyerRequest.objects.exists())

    def test_public_read_still_allowed_for_sellers(self):
        """Seller accounts must keep read access to the demand feed."""
        BuyerRequest.objects.create(
            buyer=self.buyer, category=self.category,
            title="Public demand", budget=Decimal("100.00"),
        )
        self.client.force_authenticate(user=self.seller)
        res = self.client.get("/api/buyer-requests/")
        self.assertEqual(res.status_code, status.HTTP_200_OK)


class BuyerRequestImageUploadTests(APITestCase):
    @classmethod
    def setUpTestData(cls):
        cls.category = Category.objects.create(name="Electronics", slug="electronics-img")
        cls.buyer = User.objects.create_user(
            email="buyer2@test.com", password="testpass123", username="buyer2",
            first_name="Test", last_name="Buyer", is_buyer=True,
        )
        cls.seller = User.objects.create_user(
            email="seller2@test.com", password="testpass123", username="seller2",
            first_name="Test", last_name="Seller", is_seller=True,
        )
        cls.request = BuyerRequest.objects.create(
            buyer=cls.buyer, category=cls.category,
            title="Demand with images", budget=Decimal("100.00"),
        )

    @override_settings(MEDIA_ROOT=TEMP_MEDIA_ROOT)
    def test_buyer_can_upload_image(self):
        self.client.force_authenticate(user=self.buyer)
        image = make_image()
        res = self.client.post(
            f"/api/buyer-requests/{self.request.id}/images/",
            {"image": image, "alt_text": "front view"},
            format="multipart",
        )
        self.assertEqual(res.status_code, status.HTTP_201_CREATED)
        self.assertTrue(
            BuyerRequestImage.objects.filter(buyer_request=self.request).exists()
        )

    @override_settings(MEDIA_ROOT=TEMP_MEDIA_ROOT)
    def test_uploaded_image_url_is_absolute(self):
        self.client.force_authenticate(user=self.buyer)
        image = make_image()
        res = self.client.post(
            f"/api/buyer-requests/{self.request.id}/images/",
            {"image": image},
            format="multipart",
        )
        self.assertEqual(res.status_code, status.HTTP_201_CREATED)
        self.assertIn("http://testserver/media/buyer_requests/", res.data["image"])

    def test_seller_cannot_upload_image_to_buyer_request(self):
        self.client.force_authenticate(user=self.seller)
        image = make_image()
        res = self.client.post(
            f"/api/buyer-requests/{self.request.id}/images/",
            {"image": image},
            format="multipart",
        )
        self.assertEqual(res.status_code, status.HTTP_403_FORBIDDEN)
        self.assertFalse(BuyerRequestImage.objects.filter(buyer_request=self.request).exists())

    def test_non_owner_cannot_upload_image(self):
        other_buyer = User.objects.create_user(
            email="buyer3@test.com", password="testpass123", username="buyer3",
            first_name="Other", last_name="Buyer", is_buyer=True,
        )
        self.client.force_authenticate(user=other_buyer)
        image = make_image()
        res = self.client.post(
            f"/api/buyer-requests/{self.request.id}/images/",
            {"image": image},
            format="multipart",
        )
        self.assertEqual(res.status_code, status.HTTP_403_FORBIDDEN)

    def test_authenticated_list_response_returns_absolute_image_urls(self):
        BuyerRequestImage.objects.create(
            buyer_request=self.request, image="buyer_requests/listed.png",
        )
        self.client.force_authenticate(user=self.buyer)
        res = self.client.get("/api/buyer-requests/", {"buyer": "me"})
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        rows = res.data.get("results", res.data) if isinstance(res.data, dict) else res.data
        row = next(r for r in rows if r["id"] == self.request.id)
        self.assertIn("http://testserver/media/buyer_requests/listed.png", row["images"][0]["image"])
