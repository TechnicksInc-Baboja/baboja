"""Admin user detail must serialise offers using the real field name.

``AdminUserDetailSerializer.get_active_offers`` read ``o.amount`` but ``Offer``
stores ``offered_price``, so any seller with an offer made the admin user page
500. Sellers without offers loaded fine, which hid the bug.
"""
from decimal import Decimal

from django.contrib.auth import get_user_model
from rest_framework.test import APITestCase

from marketplace.models import BuyerRequest, Category, Offer

User = get_user_model()


class AdminUserDetailOfferTests(APITestCase):
    def setUp(self):
        self.admin = User.objects.create_superuser(
            email="detail-admin@test.com", username="detail-admin", password="testpass123"
        )
        self.buyer = User.objects.create_user(
            email="detail-buyer@test.com", username="detail-buyer", password="testpass123"
        )
        self.seller = User.objects.create_user(
            email="detail-seller@test.com", username="detail-seller", password="testpass123",
            is_seller=True,
        )
        category = Category.objects.create(name="Laptops", slug="laptops")
        demand = BuyerRequest.objects.create(
            buyer=self.buyer, category=category, title="Laptop", budget=Decimal("500.00"),
        )
        Offer.objects.create(
            buyer_request=demand, seller=self.seller, offered_price=Decimal("450.00"),
            message="Can deliver", delivery_days=3,
        )

    def test_seller_with_offers_loads(self):
        self.client.force_authenticate(user=self.admin)

        response = self.client.get(f"/api/admin/users/{self.seller.pk}/")

        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(len(response.data["active_offers"]), 1)
        self.assertEqual(response.data["active_offers"][0]["buyer_request_title"], "Laptop")
        self.assertEqual(response.data["active_offers"][0]["offered_price"], "450.00")

    def test_buyer_demands_include_budget(self):
        self.client.force_authenticate(user=self.admin)

        response = self.client.get(f"/api/admin/users/{self.buyer.pk}/")

        self.assertEqual(response.status_code, 200, response.data)
        demand = response.data["active_demands"][0]
        self.assertEqual(demand["title"], "Laptop")
        self.assertEqual(demand["budget"], "500.00")
