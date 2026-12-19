from datetime import timedelta
from decimal import Decimal

from django.contrib.auth import get_user_model
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APITestCase

from accounts.models import SellerProfile
from ..models import (
    BuyerRequest,
    Category,
    Escrow,
    EscrowStatus,
    Offer,
    Order,
    OrderStatus,
    SellerReview,
    ReviewReport,
)

User = get_user_model()


class SellerReviewAPITests(APITestCase):
    """Test the seller review API endpoints."""

    @classmethod
    def setUpTestData(cls):
        cls.buyer = User.objects.create_user(
            email="buyer@test.com", password="testpass123", username="buyer",
            first_name="Test", last_name="Buyer", is_buyer=True,
        )
        cls.seller = User.objects.create_user(
            email="seller@test.com", password="testpass123", username="seller",
            first_name="Test", last_name="Seller", is_seller=True,
        )
        # Create SellerProfile for the seller
        SellerProfile.objects.get_or_create(user=cls.seller)

        cls.other_user = User.objects.create_user(
            email="other@test.com", password="testpass123", username="other",
            is_buyer=True,
        )
        cls.admin = User.objects.create_superuser(
            email="admin@test.com", password="testpass123", username="admin",
        )
        cls.category = Category.objects.create(
            name="Test Category", slug="test-category",
        )
        cls.buyer_request = BuyerRequest.objects.create(
            buyer=cls.buyer, category=cls.category,
            title="Test Request", budget=Decimal("100.00"),
        )
        cls.offer = Offer.objects.create(
            buyer_request=cls.buyer_request, seller=cls.seller,
            offered_price=Decimal("90.00"), message="Test offer",
            delivery_days=5,
        )
        cls.order = Order.objects.create(
            buyer=cls.buyer, seller=cls.seller,
            offer=cls.offer, buyer_request=cls.buyer_request,
            status=OrderStatus.COMPLETED,
        )
        cls.escrow = Escrow.objects.create(
            order=cls.order, amount=Decimal("90.00"),
            status=EscrowStatus.RELEASED, released_at=timezone.now(),
        )

    def _login(self, user):
        self.client.force_authenticate(user)

    def test_seller_public_profile_anonymous(self):
        """Anonymous users can view seller profiles, but not their email."""
        resp = self.client.get(f"/api/sellers/{self.seller.id}/profile/")
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        self.assertEqual(resp.data["first_name"], "Test")
        self.assertNotIn("email", resp.data)
        self.assertNotIn("seller@test.com", str(resp.data))

    def test_seller_public_profile_not_found(self):
        """Returns 404 for non-existent seller."""
        resp = self.client.get("/api/sellers/99999/profile/")
        self.assertEqual(resp.status_code, status.HTTP_404_NOT_FOUND)

    def test_seller_public_profile_stats(self):
        """Profile includes computed statistics."""
        resp = self.client.get(f"/api/sellers/{self.seller.id}/profile/")
        self.assertIn("total_completed_orders", resp.data)
        self.assertIn("overall_rating", resp.data)
        self.assertIn("honesty_score", resp.data)
        self.assertIn("transparency_score", resp.data)
        self.assertIn("reliability_score", resp.data)

    def test_seller_reviews_list_empty(self):
        """Seller with no reviews returns empty list."""
        resp = self.client.get(f"/api/sellers/{self.seller.id}/reviews/")
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        results = resp.data.get("results", resp.data)
        self.assertEqual(len(results), 0)

    def test_create_review_success(self):
        """Buyer can create a review for completed+released order."""
        self._login(self.buyer)
        payload = {
            "order": self.order.id,
            "rating": 5,
            "honesty_rating": 5,
            "transparency_rating": 4,
            "communication_rating": 5,
            "delivery_rating": 4,
            "value_rating": 4,
            "title": "Excellent Seller",
            "comment": "Very transparent throughout the process.",
        }
        resp = self.client.post("/api/reviews/", payload, format="json")
        self.assertEqual(resp.status_code, status.HTTP_201_CREATED)
        self.assertEqual(resp.data["rating"], 5)
        self.assertEqual(resp.data["title"], "Excellent Seller")
        self.assertEqual(SellerReview.objects.count(), 1)

    def test_create_review_after_escrow_settled(self):
        """A completed order's real final escrow state (settled) is reviewable."""
        self.escrow.status = EscrowStatus.SETTLED
        self.escrow.settled_at = timezone.now()
        self.escrow.save(update_fields=["status", "settled_at"])
        self._login(self.buyer)
        payload = {
            "order": self.order.id,
            "rating": 5,
            "honesty_rating": 5,
            "transparency_rating": 5,
            "communication_rating": 5,
            "delivery_rating": 5,
            "value_rating": 5,
            "title": "Completed order review",
        }
        resp = self.client.post("/api/reviews/", payload, format="json")
        self.assertEqual(resp.status_code, status.HTTP_201_CREATED)
        self.assertTrue(SellerReview.objects.filter(order=self.order).exists())

    def test_order_exposes_review_state(self):
        """Order responses tell the app whether a review already exists."""
        self._login(self.buyer)
        resp = self.client.get(f"/api/orders/{self.order.id}/")
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        self.assertFalse(resp.data["has_review"])
        self.assertFalse(resp.data["has_buyer_review"])

        SellerReview.objects.create(
            buyer=self.buyer, seller=self.seller, order=self.order,
            rating=5, honesty_rating=5, transparency_rating=5,
            communication_rating=5, delivery_rating=5, value_rating=5,
            title="Already reviewed",
        )
        resp = self.client.get(f"/api/orders/{self.order.id}/")
        self.assertTrue(resp.data["has_review"])

    def test_create_review_unauthenticated(self):
        """Unauthenticated users cannot create reviews."""
        payload = {"order": self.order.id, "rating": 5, "title": "Test"}
        resp = self.client.post("/api/reviews/", payload, format="json")
        self.assertEqual(resp.status_code, status.HTTP_401_UNAUTHORIZED)

    def test_create_review_not_owner(self):
        """Only the order buyer can review."""
        self._login(self.other_user)
        payload = {"order": self.order.id, "rating": 5, "title": "Test", "honesty_rating": 5, "transparency_rating": 5, "communication_rating": 5, "delivery_rating": 5, "value_rating": 5}
        resp = self.client.post("/api/reviews/", payload, format="json")
        self.assertEqual(resp.status_code, status.HTTP_400_BAD_REQUEST)

    def test_create_review_order_not_completed(self):
        """Cannot review if order is not completed."""
        self.order.status = OrderStatus.PENDING_PAYMENT
        self.order.save(update_fields=["status"])
        self._login(self.buyer)
        payload = {"order": self.order.id, "rating": 5, "title": "Test", "honesty_rating": 5, "transparency_rating": 5, "communication_rating": 5, "delivery_rating": 5, "value_rating": 5}
        resp = self.client.post("/api/reviews/", payload, format="json")
        self.assertEqual(resp.status_code, status.HTTP_400_BAD_REQUEST)
        self.order.status = OrderStatus.COMPLETED
        self.order.save(update_fields=["status"])

    def test_create_review_escrow_not_released(self):
        """Cannot review if escrow is not released."""
        self.escrow.status = EscrowStatus.FUNDED
        self.escrow.save(update_fields=["status"])
        self._login(self.buyer)
        payload = {"order": self.order.id, "rating": 5, "title": "Test", "honesty_rating": 5, "transparency_rating": 5, "communication_rating": 5, "delivery_rating": 5, "value_rating": 5}
        resp = self.client.post("/api/reviews/", payload, format="json")
        self.assertEqual(resp.status_code, status.HTTP_400_BAD_REQUEST)
        self.escrow.status = EscrowStatus.RELEASED
        self.escrow.save(update_fields=["status"])

    def test_one_review_per_order(self):
        """Only one review per order enforced by OneToOneField."""
        self._login(self.buyer)
        payload = {
            "order": self.order.id,
            "rating": 5,
            "honesty_rating": 5, "transparency_rating": 5,
            "communication_rating": 5, "delivery_rating": 5, "value_rating": 5,
            "title": "First",
        }
        resp1 = self.client.post("/api/reviews/", payload, format="json")
        self.assertEqual(resp1.status_code, status.HTTP_201_CREATED)

        payload2 = {
            "order": self.order.id,
            "rating": 4,
            "honesty_rating": 4, "transparency_rating": 4,
            "communication_rating": 4, "delivery_rating": 4, "value_rating": 4,
            "title": "Second",
        }
        resp2 = self.client.post("/api/reviews/", payload2, format="json")
        self.assertEqual(resp2.status_code, status.HTTP_400_BAD_REQUEST)

    def test_self_review_prevented(self):
        """Seller cannot review themselves (clean method)."""
        from django.core.exceptions import ValidationError
        review = SellerReview(
            buyer=self.seller, seller=self.seller, order=self.order,
            rating=5, honesty_rating=5, transparency_rating=5,
            communication_rating=5, delivery_rating=5, value_rating=5,
            title="Self Review",
        )
        with self.assertRaises(ValidationError):
            review.full_clean()

    def test_review_detail(self):
        """Review detail endpoint returns review data."""
        review = SellerReview.objects.create(
            buyer=self.buyer, seller=self.seller, order=self.order,
            rating=5, honesty_rating=5, transparency_rating=4,
            communication_rating=5, delivery_rating=4, value_rating=4,
            title="Excellent Seller",
            comment="Great experience!",
        )
        resp = self.client.get(f"/api/reviews/{review.id}/")
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        self.assertEqual(resp.data["title"], "Excellent Seller")

    def test_review_list_for_seller(self):
        """Seller's review list returns their reviews."""
        SellerReview.objects.create(
            buyer=self.buyer, seller=self.seller, order=self.order,
            rating=5, honesty_rating=5, transparency_rating=4,
            communication_rating=5, delivery_rating=4, value_rating=4,
            title="Great!",
        )
        resp = self.client.get(f"/api/sellers/{self.seller.id}/reviews/")
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        results = resp.data.get("results", resp.data)
        self.assertEqual(len(results), 1)
        self.assertEqual(results[0]["title"], "Great!")

    def test_review_report(self):
        """Authenticated users can report reviews."""
        review = SellerReview.objects.create(
            buyer=self.buyer, seller=self.seller, order=self.order,
            rating=5, honesty_rating=5, transparency_rating=4,
            communication_rating=5, delivery_rating=4, value_rating=4,
            title="Test", comment="Test",
        )
        self._login(self.buyer)
        resp = self.client.post(f"/api/reviews/{review.id}/report/", {"reason": "Spam"}, format="json")
        self.assertEqual(resp.status_code, status.HTTP_201_CREATED)
        self.assertEqual(ReviewReport.objects.count(), 1)

    def test_admin_delete_review(self):
        """Admin can delete reviews."""
        review = SellerReview.objects.create(
            buyer=self.buyer, seller=self.seller, order=self.order,
            rating=5, honesty_rating=5, transparency_rating=4,
            communication_rating=5, delivery_rating=4, value_rating=4,
            title="Test", comment="Test",
        )
        self._login(self.admin)
        resp = self.client.delete(f"/api/reviews/{review.id}/delete/")
        self.assertEqual(resp.status_code, status.HTTP_204_NO_CONTENT)

    def test_non_admin_cannot_delete_review(self):
        """Non-admin users cannot delete reviews."""
        review = SellerReview.objects.create(
            buyer=self.buyer, seller=self.seller, order=self.order,
            rating=5, honesty_rating=5, transparency_rating=4,
            communication_rating=5, delivery_rating=4, value_rating=4,
            title="Test", comment="Test",
        )
        self._login(self.buyer)
        resp = self.client.delete(f"/api/reviews/{review.id}/delete/")
        self.assertEqual(resp.status_code, status.HTTP_403_FORBIDDEN)

    def test_profile_stats_after_review(self):
        """Profile stats update after a review is created."""
        SellerReview.objects.create(
            buyer=self.buyer, seller=self.seller, order=self.order,
            rating=5, honesty_rating=5, transparency_rating=4,
            communication_rating=5, delivery_rating=4, value_rating=4,
            title="Test",
        )
        resp = self.client.get(f"/api/sellers/{self.seller.id}/profile/")
        self.assertEqual(resp.data["total_reviews"], 1)
        self.assertEqual(resp.data["overall_rating"], 5.0)
        self.assertEqual(resp.data["total_completed_orders"], 1)
        self.assertEqual(resp.data["total_successful_escrows"], 1)

    def test_seller_success_metrics_include_settled_escrows(self):
        self.escrow.status = EscrowStatus.SETTLED
        self.escrow.save(update_fields=("status",))

        resp = self.client.get(f"/api/sellers/{self.seller.id}/profile/")

        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        self.assertEqual(resp.data["total_successful_escrows"], 1)
        self.assertEqual(resp.data["escrow_success_rate"], 100.0)
        self.assertEqual(resp.data["reliability_score"], 5.0)

    def test_rating_range_validation(self):
        """Ratings outside 1-5 are rejected at model level."""
        from django.core.exceptions import ValidationError
        review = SellerReview(
            buyer=self.buyer, seller=self.seller, order=self.order,
            rating=6, honesty_rating=5, transparency_rating=5,
            communication_rating=5, delivery_rating=5, value_rating=5,
            title="Bad Rating",
        )
        with self.assertRaises(ValidationError):
            review.full_clean()

    def test_seller_profile_has_business_fields(self):
        """Profile includes business name, description, verification."""
        profile = SellerProfile.objects.get(user=self.seller)
        profile.business_name = "Test Business"
        profile.verification_status = "verified"
        profile.save()
        resp = self.client.get(f"/api/sellers/{self.seller.id}/profile/")
        self.assertEqual(resp.data["business_name"], "Test Business")
        self.assertEqual(resp.data["verification_status"], "verified")

    def test_review_sets_seller_automatically(self):
        """Review create auto-sets seller from order."""
        self._login(self.buyer)
        payload = {
            "order": self.order.id,
            "rating": 4,
            "honesty_rating": 4, "transparency_rating": 4,
            "communication_rating": 4, "delivery_rating": 4, "value_rating": 4,
            "title": "Good",
        }
        resp = self.client.post("/api/reviews/", payload, format="json")
        self.assertEqual(resp.status_code, status.HTTP_201_CREATED)
        review = SellerReview.objects.get(id=resp.data["id"])
        self.assertEqual(review.seller, self.seller)
        self.assertEqual(review.buyer, self.buyer)
