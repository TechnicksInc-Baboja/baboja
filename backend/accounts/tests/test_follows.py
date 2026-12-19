from decimal import Decimal

from django.contrib.auth import get_user_model
from rest_framework import status
from rest_framework.test import APITestCase

from accounts.models import Follow, UserBlock
from marketplace.models import (BuyerRequest, Category, Notification, Offer,
                                Order, OrderStatus)

User = get_user_model()


def _user(name, **kwargs):
    return User.objects.create_user(
        email=f"{name}@test.com", username=name, password="x", **kwargs)


def _order(buyer, seller, *, completed=True):
    """An order between a seller and a buyer; completed unless asked."""
    category, _ = Category.objects.get_or_create(
        name="General", slug="general")
    demand = BuyerRequest.objects.create(
        buyer=buyer, category=category, title="Ordered demand",
        budget=Decimal("10.00"), location="Lagos")
    # bulk_create keeps the matching engine's offer signals out of these tests.
    offer = Offer.objects.bulk_create([Offer(
        buyer_request=demand, seller=seller,
        offered_price=Decimal("10.00"), message="Offer", delivery_days=1,
    )])[0]
    order = Order.objects.create(
        buyer=buyer, seller=seller, offer=offer, buyer_request=demand)
    if completed:
        Order.objects.filter(pk=order.pk).update(
            status=OrderStatus.COMPLETED)
    return order


class FollowToggleTests(APITestCase):
    def setUp(self):
        self.buyer = _user("buyer", is_buyer=True, is_verified=True)
        self.seller = _user("seller", is_seller=True, is_verified=True)
        _order(self.buyer, self.seller)

    def _toggle(self, user_id):
        return self.client.post(
            "/api/follows/toggle/", {"user_id": user_id}, format="json")

    def test_follow_then_unfollow(self):
        self.client.force_authenticate(self.seller)

        res = self._toggle(self.buyer.id)
        self.assertEqual(res.status_code, status.HTTP_201_CREATED)
        self.assertTrue(res.data["following"])
        self.assertTrue(Follow.objects.filter(
            follower=self.seller, following=self.buyer).exists())
        notif = Notification.objects.get(
            recipient=self.buyer, type=Notification.Type.NEW_FOLLOWER)
        self.assertEqual(notif.reference_id, self.seller.id)
        self.assertFalse(notif.is_read)

        res = self._toggle(self.buyer.id)
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        self.assertFalse(res.data["following"])
        self.assertFalse(Follow.objects.filter(
            follower=self.seller, following=self.buyer).exists())
        self.assertEqual(
            Notification.objects.filter(type=Notification.Type.NEW_FOLLOWER).count(), 1)

    def test_cannot_follow_self(self):
        self.client.force_authenticate(self.seller)
        res = self._toggle(self.seller.id)
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertFalse(Follow.objects.exists())

    def test_requires_authentication(self):
        res = self._toggle(self.buyer.id)
        self.assertEqual(res.status_code, status.HTTP_401_UNAUTHORIZED)

    def test_unknown_user(self):
        self.client.force_authenticate(self.seller)
        res = self._toggle(999999)
        self.assertEqual(res.status_code, status.HTTP_404_NOT_FOUND)

    def test_missing_user_id(self):
        self.client.force_authenticate(self.seller)
        res = self.client.post("/api/follows/toggle/", {}, format="json")
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)

    def test_non_active_account_cannot_be_followed(self):
        self.buyer.account_status = User.AccountStatus.SUSPENDED
        self.buyer.save()
        self.client.force_authenticate(self.seller)
        res = self._toggle(self.buyer.id)
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)

    def test_blocked_users_cannot_follow(self):
        UserBlock.objects.create(blocker=self.buyer, blocked=self.seller)
        self.client.force_authenticate(self.seller)
        res = self._toggle(self.buyer.id)
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertFalse(Follow.objects.exists())


class BuyerFollowBackTests(APITestCase):
    def setUp(self):
        self.buyer = _user("buyer", is_buyer=True, is_verified=True)
        self.seller = _user("seller", is_seller=True, is_verified=True)

    def _toggle(self, user_id):
        return self.client.post(
            "/api/follows/toggle/", {"user_id": user_id}, format="json")

    def test_buyer_cannot_follow_without_incoming_follow(self):
        self.client.force_authenticate(self.buyer)
        res = self._toggle(self.seller.id)
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertFalse(Follow.objects.exists())

    def test_buyer_can_follow_back(self):
        Follow.objects.create(follower=self.seller, following=self.buyer)
        self.client.force_authenticate(self.buyer)
        res = self._toggle(self.seller.id)
        self.assertEqual(res.status_code, status.HTTP_201_CREATED)
        self.assertTrue(Follow.objects.filter(
            follower=self.buyer, following=self.seller).exists())
        notif = Notification.objects.get(
            recipient=self.seller, type=Notification.Type.NEW_FOLLOWER)
        self.assertEqual(notif.reference_id, self.buyer.id)

    def test_buyer_can_unfollow(self):
        Follow.objects.create(follower=self.seller, following=self.buyer)
        Follow.objects.create(follower=self.buyer, following=self.seller)
        self.client.force_authenticate(self.buyer)
        res = self._toggle(self.seller.id)
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        self.assertFalse(res.data["following"])
        self.assertFalse(Follow.objects.filter(
            follower=self.buyer, following=self.seller).exists())


class SellerFollowRuleTests(APITestCase):
    def setUp(self):
        self.buyer = _user("buyer", is_buyer=True, is_verified=True)
        self.seller = _user("seller", is_seller=True, is_verified=True)

    def _toggle(self, user_id):
        return self.client.post(
            "/api/follows/toggle/", {"user_id": user_id}, format="json")

    def test_seller_cannot_follow_buyer_without_order(self):
        self.client.force_authenticate(self.seller)
        res = self._toggle(self.buyer.id)
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertFalse(Follow.objects.exists())

    def test_seller_cannot_follow_buyer_with_active_order(self):
        _order(self.buyer, self.seller, completed=False)
        self.client.force_authenticate(self.seller)
        res = self._toggle(self.buyer.id)
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertFalse(Follow.objects.exists())

    def test_seller_can_follow_buyer_after_completed_order(self):
        _order(self.buyer, self.seller)
        self.client.force_authenticate(self.seller)
        res = self._toggle(self.buyer.id)
        self.assertEqual(res.status_code, status.HTTP_201_CREATED)
        self.assertTrue(Follow.objects.filter(
            follower=self.seller, following=self.buyer).exists())

    def test_completed_order_enables_follow_action_on_buyer_profile(self):
        _order(self.buyer, self.seller)
        self.client.force_authenticate(self.seller)

        res = self.client.get(f"/api/buyers/{self.buyer.id}/profile/")

        self.assertEqual(res.status_code, status.HTTP_200_OK)
        self.assertTrue(res.data["seller_can_follow"])
        self.assertFalse(res.data["seller_is_following"])

    def test_buyer_profile_shows_existing_follow_for_seller(self):
        _order(self.buyer, self.seller)
        Follow.objects.create(follower=self.seller, following=self.buyer)
        self.client.force_authenticate(self.seller)

        res = self.client.get(f"/api/buyers/{self.buyer.id}/profile/")

        self.assertEqual(res.status_code, status.HTTP_200_OK)
        self.assertTrue(res.data["seller_can_follow"])
        self.assertTrue(res.data["seller_is_following"])

    def test_seller_cannot_follow_another_seller(self):
        other = _user("other-seller", is_seller=True, is_verified=True)
        self.client.force_authenticate(self.seller)
        res = self._toggle(other.id)
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertFalse(Follow.objects.exists())


class BuyerFollowersTests(APITestCase):
    def setUp(self):
        self.buyer = _user("buyer", is_buyer=True, is_verified=True)
        self.other_buyer = _user("other", is_buyer=True, is_verified=True)
        self.seller1 = _user("seller1", is_seller=True, is_verified=True)
        self.seller2 = _user("seller2", is_seller=True, is_verified=True)
        Follow.objects.create(follower=self.seller1, following=self.buyer)
        Follow.objects.create(follower=self.seller2, following=self.buyer)
        Follow.objects.create(follower=self.buyer, following=self.seller1)

    def test_lists_only_sellers_following_buyer(self):
        res = self.client.get(f"/api/buyers/{self.buyer.id}/followers/")
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        self.assertEqual(
            {row["id"] for row in res.data["results"]},
            {self.seller1.id, self.seller2.id})
        # Newest first: seller2 followed last.
        self.assertEqual(res.data["results"][0]["id"], self.seller2.id)

    def test_is_following_flag_for_logged_in_buyer(self):
        self.client.force_authenticate(self.buyer)
        res = self.client.get(f"/api/buyers/{self.buyer.id}/followers/")
        rows = {row["id"]: row["is_following"] for row in res.data["results"]}
        self.assertTrue(rows[self.seller1.id])
        self.assertFalse(rows[self.seller2.id])

    def test_is_following_false_for_anonymous(self):
        res = self.client.get(f"/api/buyers/{self.buyer.id}/followers/")
        self.assertTrue(all(
            row["is_following"] is False for row in res.data["results"]))

    def test_profile_exposes_follower_count(self):
        res = self.client.get(f"/api/buyers/{self.buyer.id}/profile/")
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        self.assertEqual(res.data["follower_count"], 2)


class SellerFollowersTests(APITestCase):
    def setUp(self):
        self.seller = _user("seller", is_seller=True, is_verified=True)
        self.buyer1 = _user("buyer1", is_buyer=True, is_verified=True)
        self.buyer2 = _user("buyer2", is_buyer=True, is_verified=True)
        self.other_seller = _user("seller2", is_seller=True, is_verified=True)
        Follow.objects.create(follower=self.buyer1, following=self.seller)
        Follow.objects.create(follower=self.buyer2, following=self.seller)
        Follow.objects.create(follower=self.other_seller, following=self.seller)

    def test_lists_only_buyers_following_seller(self):
        res = self.client.get(f"/api/sellers/{self.seller.id}/followers/")
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        self.assertEqual(
            {row["id"] for row in res.data["results"]},
            {self.buyer1.id, self.buyer2.id})
        # Newest first: buyer2 followed last.
        self.assertEqual(res.data["results"][0]["id"], self.buyer2.id)

    def test_profile_exposes_follower_count(self):
        res = self.client.get(f"/api/sellers/{self.seller.id}/profile/")
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        self.assertEqual(res.data["follower_count"], 2)


class FollowListTests(APITestCase):
    def setUp(self):
        self.alice = _user("alice", is_buyer=True, is_verified=True)
        self.bob = _user("bob", is_seller=True, is_verified=True)
        self.carol = _user("carol", is_buyer=True, is_verified=True)
        Follow.objects.create(follower=self.alice, following=self.bob)
        Follow.objects.create(follower=self.carol, following=self.bob)
        Follow.objects.create(follower=self.bob, following=self.alice)

    def test_followers_list(self):
        self.client.force_authenticate(self.bob)
        res = self.client.get("/api/follows/followers/")
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        ids = {row["id"] for row in res.data["results"]}
        self.assertEqual(ids, {self.alice.id, self.carol.id})
        # Public-card payload only.
        self.assertNotIn("email", res.data["results"][0])

    def test_following_list(self):
        self.client.force_authenticate(self.bob)
        res = self.client.get("/api/follows/following/")
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        self.assertEqual(
            {row["id"] for row in res.data["results"]}, {self.alice.id})

    def test_lists_require_auth(self):
        res = self.client.get("/api/follows/following/")
        self.assertEqual(res.status_code, status.HTTP_401_UNAUTHORIZED)


class FeedFollowFlagTests(APITestCase):
    def setUp(self):
        self.buyer = _user("buyer", is_buyer=True, is_verified=True)
        self.viewer = _user("viewer", is_seller=True, is_verified=True)
        self.category = Category.objects.create(name="Electronics", slug="electronics")
        self.demand = BuyerRequest.objects.create(
            buyer=self.buyer,
            category=self.category,
            title="Need 20 laptops",
            description="Business laptops, 16GB RAM",
            budget=Decimal("5000.00"),
            location="Lagos",
            status=BuyerRequest.Status.OPEN,
            moderation_status=BuyerRequest.ModerationStatus.APPROVED,
            is_public=True,
        )

    def test_flag_reflects_follow_state(self):
        Follow.objects.create(follower=self.viewer, following=self.buyer)
        self.client.force_authenticate(self.viewer)
        res = self.client.get("/api/buyer-requests/")
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        self.assertTrue(res.data["results"][0]["buyer_is_following"])

    def test_flag_false_when_not_following(self):
        self.client.force_authenticate(self.viewer)
        res = self.client.get("/api/buyer-requests/")
        self.assertFalse(res.data["results"][0]["buyer_is_following"])

    def test_flag_false_for_anonymous(self):
        res = self.client.get("/api/buyer-requests/")
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        self.assertFalse(res.data["results"][0]["buyer_is_following"])

    def test_can_follow_false_without_completed_order(self):
        self.client.force_authenticate(self.viewer)
        res = self.client.get("/api/buyer-requests/")
        self.assertFalse(res.data["results"][0]["buyer_can_follow"])

    def test_can_follow_true_after_completed_order(self):
        _order(self.buyer, self.viewer)
        self.client.force_authenticate(self.viewer)
        res = self.client.get("/api/buyer-requests/")
        self.assertTrue(res.data["results"][0]["buyer_can_follow"])
