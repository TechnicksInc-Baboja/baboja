"""Eligibility gate tests for the matching engine selectors."""
from decimal import Decimal

from django.contrib.auth import get_user_model
from django.test import TestCase

from accounts.models import SellerProfile
from marketplace.models import BuyerRequest, Category, Offer, Order, OrderStatus

from ..selectors import get_eligible_seller_ids

User = get_user_model()


class EligibilityTestsBase(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.buyer = User.objects.create_user(
            email="buyer@test.com", password="x", username="buyer", is_buyer=True)
        cls.category = Category.objects.create(name="Cat A", slug="cat-a")
        cls.demand = BuyerRequest.objects.create(
            buyer=cls.buyer, category=cls.category,
            title="Need something", budget=Decimal("100.00"),
        )

    @classmethod
    def make_seller(cls, email, *, verified=True, active=True):
        user = User.objects.create_user(
            email=email, password="x", username=email.split("@")[0],
            is_seller=True, is_verified=verified,
            account_status="active" if active else "banned",
        )
        SellerProfile.objects.create(user=user)
        return user

    @classmethod
    def make_category_offer(cls, seller, price=Decimal("90.00")):
        offer = Offer.objects.create(
            buyer_request=cls.demand, seller=seller,
            offered_price=price, message="msg", delivery_days=3,
        )
        return offer

    @classmethod
    def make_completed_order(cls, seller):
        offer = cls.make_category_offer(seller)
        offer.status = Offer.Status.ACCEPTED
        offer.save(update_fields=("status",))
        return Order.objects.create(
            buyer=cls.buyer, seller=seller, offer=offer,
            buyer_request=cls.demand, status=OrderStatus.COMPLETED,
        )


class EligibilityGateTests(EligibilityTestsBase):
    def test_seller_with_category_offer_is_eligible(self):
        seller = self.make_seller("a@test.com")
        self.make_category_offer(seller)
        self.assertIn(seller.id, get_eligible_seller_ids(
            {"category_id": self.category.id, "buyer_id": self.buyer.id}))

    def test_opted_out_seller_excluded(self):
        """is_accepting_orders=False removes the seller entirely."""
        seller = self.make_seller("optout@test.com")
        self.make_category_offer(seller)
        SellerProfile.objects.filter(user=seller).update(is_accepting_orders=False)
        self.assertNotIn(seller.id, get_eligible_seller_ids(
            {"category_id": self.category.id, "buyer_id": self.buyer.id}))

    def test_capacity_saturated_seller_excluded(self):
        seller = self.make_seller("busy@test.com")
        self.make_category_offer(seller)
        profile = SellerProfile.objects.get(user=seller)
        profile.max_concurrent_orders = 1
        profile.save()
        order = self.make_completed_order(seller)
        order.status = OrderStatus.PROCESSING
        order.save(update_fields=("status",))  # active workload = 1 >= cap
        self.assertNotIn(seller.id, get_eligible_seller_ids(
            {"category_id": self.category.id, "buyer_id": self.buyer.id}))

    def test_capacity_free_seller_included(self):
        seller = self.make_seller("free@test.com")
        self.make_category_offer(seller)
        profile = SellerProfile.objects.get(user=seller)
        profile.max_concurrent_orders = 3
        profile.save()
        order = self.make_completed_order(seller)
        order.status = OrderStatus.PROCESSING
        order.save(update_fields=("status",))  # 1 < 3 → still eligible
        self.assertIn(seller.id, get_eligible_seller_ids(
            {"category_id": self.category.id, "buyer_id": self.buyer.id}))

    def test_unverified_and_banned_sellers_excluded(self):
        unverified = self.make_seller("u@test.com", verified=False)
        banned = self.make_seller("b@test.com", active=False)
        self.make_category_offer(unverified)
        self.make_category_offer(banned)
        ids = get_eligible_seller_ids(
            {"category_id": self.category.id, "buyer_id": self.buyer.id})
        self.assertNotIn(unverified.id, ids)
        self.assertNotIn(banned.id, ids)

    def test_no_category_returns_empty(self):
        self.assertEqual(get_eligible_seller_ids({"category_id": None,
                                                  "buyer_id": self.buyer.id}), [])
