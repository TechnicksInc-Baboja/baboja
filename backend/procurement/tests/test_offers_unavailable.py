from datetime import timedelta
from decimal import Decimal

from django.contrib.auth import get_user_model
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APITestCase

from ..models import ProcurementRequest

User = get_user_model()


class ProcurementOfferSubmissionTests(APITestCase):
    @classmethod
    def setUpTestData(cls):
        cls.buyer = User.objects.create_user(
            email="proc-buyer@test.com", password="testpass123", username="proc-buyer",
            is_buyer=True,
        )
        cls.seller = User.objects.create_user(
            email="proc-seller@test.com", password="testpass123", username="proc-seller",
            is_seller=True,
        )
        cls.request = ProcurementRequest.objects.create(
            buyer=cls.buyer, title="Bulk chairs", description="Need 50 chairs",
            budget=Decimal("5000.00"), quantity=50,
            deadline=timezone.now() + timedelta(days=14),
        )

    def test_offer_submission_is_rejected_with_clear_message(self):
        self.client.force_authenticate(user=self.seller)
        resp = self.client.post(
            f"/api/procurement-requests/{self.request.id}/offers/",
            {"offered_price": "4500.00", "delivery_days": 10},
            format="json",
        )

        self.assertEqual(resp.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("not available yet", resp.data["detail"])

    def test_offer_list_still_works(self):
        self.client.force_authenticate(user=self.buyer)
        resp = self.client.get(f"/api/procurement-requests/{self.request.id}/offers/")

        self.assertEqual(resp.status_code, status.HTTP_200_OK)
