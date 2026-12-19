"""Regression tests for Medium, user-visible fixes.

Covers:
* public review payloads never expose the buyer's or seller's email address;
* the "new offers" badge only counts actionable (pending) offers.
"""
from decimal import Decimal
from importlib import import_module
from types import SimpleNamespace

from django.apps import apps
from django.contrib.auth import get_user_model
from django.db import connection
from django.test.utils import CaptureQueriesContext
from rest_framework import status
from rest_framework.test import APITestCase

from transactions.models import Wallet
from ..models import (
    BuyerRequest,
    Category,
    Escrow,
    EscrowStatus,
    Notification,
    NotificationPreference,
    Offer,
    Order,
    OrderStatus,
    SellerReview,
)

User = get_user_model()


class ReviewPrivacyTests(APITestCase):
    @classmethod
    def setUpTestData(cls):
        cls.buyer = User.objects.create_user(
            email="buyer@test.com", password="testpass123", username="buyer",
            is_buyer=True,
        )
        cls.seller = User.objects.create_user(
            email="seller@test.com", password="testpass123", username="seller",
            first_name="Test", last_name="Seller", is_seller=True,
        )
        cls.category = Category.objects.create(name="Privacy", slug="privacy")
        cls.buyer_request = BuyerRequest.objects.create(
            buyer=cls.buyer, category=cls.category,
            title="Privacy request", budget=Decimal("100.00"),
        )
        cls.offer = Offer.objects.create(
            buyer_request=cls.buyer_request, seller=cls.seller,
            offered_price=Decimal("90.00"), message="Offer", delivery_days=3,
        )
        cls.order = Order.objects.create(
            buyer=cls.buyer, seller=cls.seller, offer=cls.offer,
            buyer_request=cls.buyer_request, status=OrderStatus.COMPLETED,
        )
        cls.review = SellerReview.objects.create(
            buyer=cls.buyer, seller=cls.seller, order=cls.order,
            rating=5, honesty_rating=5, transparency_rating=5,
            communication_rating=5, delivery_rating=5, value_rating=5,
            title="Great", comment="Smooth",
        )

    def test_seller_review_list_hides_buyer_email(self):
        resp = self.client.get(f"/api/sellers/{self.seller.id}/reviews/")
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        results = resp.data.get("results", resp.data)
        self.assertEqual(len(results), 1)
        self.assertNotIn("buyer_email", results[0])
        self.assertNotIn("buyer@test.com", str(results[0]))

    def test_review_detail_hides_buyer_email(self):
        resp = self.client.get(f"/api/reviews/{self.review.id}/")
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        self.assertNotIn("buyer_email", resp.data)
        self.assertNotIn("buyer@test.com", str(resp.data))

    def test_review_without_names_falls_back_to_anonymous_label(self):
        resp = self.client.get(f"/api/sellers/{self.seller.id}/reviews/")
        results = resp.data.get("results", resp.data)
        self.assertEqual(results[0]["buyer_name"], "Anonymous buyer")

    def test_order_detail_includes_buyer_request_title(self):
        self.client.force_authenticate(user=self.buyer)

        response = self.client.get(f"/api/orders/{self.order.id}/")

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data["buyer_request_title"], self.buyer_request.title)
        self.assertEqual(response.data["delivery_days"], self.offer.delivery_days)
        self.assertEqual(response.data["order_number"], self.order.order_number)

    def test_order_list_queries_the_viewer_wallet_once_for_multiple_orders(self):
        second_seller = User.objects.create_user(
            email="second-seller@test.com", password="testpass123",
            username="second-seller", is_seller=True,
        )
        second_offer = Offer.objects.create(
            buyer_request=self.buyer_request, seller=second_seller,
            offered_price=Decimal("85.00"), message="Another offer",
            delivery_days=7,
        )
        Order.objects.create(
            buyer=self.buyer, seller=second_seller, offer=second_offer,
            buyer_request=self.buyer_request,
        )
        Wallet.objects.create(user=self.buyer, balance=Decimal("25.00"))
        self.client.force_authenticate(user=User.objects.get(pk=self.buyer.pk))

        with CaptureQueriesContext(connection) as queries:
            response = self.client.get("/api/orders/")

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(len(response.data["results"]), 2)
        self.assertTrue(all(row["wallet_balance"] == "25.00" for row in response.data["results"]))
        wallet_queries = [
            query["sql"] for query in queries.captured_queries
            if "transactions_wallet" in query["sql"].lower()
        ]
        self.assertEqual(len(wallet_queries), 1)

    def test_escrow_funding_notifies_buyer_with_demand_name_and_escrow_type(self):
        self.order.status = OrderStatus.PENDING_PAYMENT
        self.order.save(update_fields=("status", "updated_at"))
        Escrow.objects.create(
            order=self.order,
            amount=Decimal("90.00"),
            status=EscrowStatus.VERIFIED,
        )
        Wallet.objects.create(user=self.buyer, balance=Decimal("100.00"))
        self.client.force_authenticate(user=self.buyer)

        response = self.client.post(f"/api/orders/{self.order.id}/fund-escrow/")

        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)
        notification = Notification.objects.get(
            recipient=self.buyer,
            type=Notification.Type.ESCROW_FUNDED,
            reference_id=self.order.id,
        )
        self.assertIn(self.buyer_request.title, notification.message)
        self.assertNotIn("Order #", notification.message)
        self.assertFalse(Notification.objects.filter(
            recipient=self.buyer,
            type=Notification.Type.WALLET_WITHDRAWAL,
            reference_id=self.order.id,
        ).exists())

    def test_order_notifications_use_demand_title_and_preserve_message(self):
        NotificationPreference.objects.create(user=self.buyer, push_enabled=False)

        notification = Notification.objects.create(
            recipient=self.buyer,
            type=Notification.Type.ORDER_SHIPPED,
            title="Order Shipped",
            message="Your order has shipped.",
            reference_id=self.order.id,
        )

        self.assertEqual(notification.title, self.buyer_request.title)
        self.assertEqual(notification.message, "Your order has shipped.")

        Notification.objects.filter(pk=notification.pk).update(title="Order Shipped")
        migration = import_module(
            "marketplace.migrations.0037_use_demand_titles_for_order_notifications"
        )
        migration.use_demand_titles(apps, SimpleNamespace(connection=connection))
        notification.refresh_from_db()
        self.assertEqual(notification.title, self.buyer_request.title)

        self.client.force_authenticate(user=self.buyer)
        response = self.client.get("/api/notifications/")
        notifications = response.data.get("results", response.data)
        result = next(row for row in notifications if row["id"] == notification.id)
        self.assertEqual(result["title"], self.buyer_request.title)
        self.assertEqual(result["message"], "Your order has shipped.")


class NewOffersBadgeTests(APITestCase):
    @classmethod
    def setUpTestData(cls):
        cls.buyer = User.objects.create_user(
            email="badge-buyer@test.com", password="testpass123", username="badge-buyer",
            first_name="Badge", last_name="Buyer", is_buyer=True,
        )
        cls.seller = User.objects.create_user(
            email="badge-seller@test.com", password="testpass123", username="badge-seller",
            first_name="Badge", last_name="Seller", is_seller=True,
        )
        cls.category = Category.objects.create(name="Badges", slug="badges")
        cls.buyer_request = BuyerRequest.objects.create(
            buyer=cls.buyer, category=cls.category,
            title="Badge request", budget=Decimal("100.00"),
        )
        cls.offer = Offer.objects.create(
            buyer_request=cls.buyer_request, seller=cls.seller,
            offered_price=Decimal("80.00"), message="Offer", delivery_days=2,
        )

    def test_badge_counts_pending_offers_only(self):
        self.client.force_authenticate(user=self.buyer)
        resp = self.client.get("/api/buyer-requests/new-offers-count/")
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        self.assertEqual(resp.data["count"], 1)

        self.offer.status = Offer.Status.WITHDRAWN
        self.offer.save(update_fields=["status"])

        resp = self.client.get("/api/buyer-requests/new-offers-count/")
        self.assertEqual(resp.data["count"], 0)
