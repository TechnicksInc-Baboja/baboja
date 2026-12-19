"""Phase 2 tests: seller supplier-profile serializer validation and the
own-profile-only security boundary.
"""
from decimal import Decimal

from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework.exceptions import ValidationError
from rest_framework.test import APIClient
from rest_framework.test import APITestCase

from marketplace.models import Category

from ..models import SellerCategoryCapacity, SellerProfile
from ..serializers import SellerProfileSerializer

User = get_user_model()


def _seller_user(name):
    user = User.objects.create_user(
        email=f"{name}@test.com", password="x", username=name,
        is_seller=True, is_verified=True)
    SellerProfile.objects.get_or_create(user=user)
    return user


def _update(profile, data):
    serializer = SellerProfileSerializer(instance=profile, data=data,
                                         partial=True)
    serializer.is_valid(raise_exception=True)
    return serializer.save()


class SupplierFieldsTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.seller = _seller_user("supplier")
        cls.profile = SellerProfile.objects.get(user=cls.seller)
        cls.cat = Category.objects.create(name="Cat A", slug="cat-a")
        cls.cat2 = Category.objects.create(name="Cat B", slug="cat-b")

    def test_supplier_intelligence_fields_persist_and_normalize(self):
        updated = _update(self.profile, {
            "secondary_categories": [self.cat2.id],
            "product_specializations": "  ergonomic chairs , desks, , ",
            "service_specializations": "installation",
            "customisation_options": "branding, colour choice",
            "brands_supplied": "Acme, Bold",
            "operating_state": "Lagos",
            "operating_city": "Ikeja",
            "service_area": " Ikeja industrial area ",
            "states_served": "Lagos, Ogun, ,",
            "cities_served": "Ikeja, Abeokuta",
            "supports_nationwide": True,
        })
        self.assertEqual(
            updated.product_specializations, "ergonomic chairs, desks")
        self.assertEqual(updated.states_served, "Lagos, Ogun")
        self.assertTrue(updated.supports_nationwide)
        self.assertEqual(
            list(updated.secondary_categories.values_list("id", flat=True)),
            [self.cat2.id])

    def test_availability_valid_states(self):
        for state in SellerProfile.Availability.values:
            _update(self.profile, {"availability": state})
            self.profile.refresh_from_db()
            self.assertEqual(self.profile.availability, state)

    def test_availability_invalid_rejected(self):
        with self.assertRaises(ValidationError):
            _update(self.profile, {"availability": "on_vacation"})


class CategoryCapacitySerializerTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.seller = _seller_user("capser")
        cls.profile = SellerProfile.objects.get(user=cls.seller)
        cls.cat = Category.objects.create(name="Cap Cat", slug="cap-cat")

    def test_capacity_upsert(self):
        _update(self.profile, {
            "category_capacities": [{
                "category_id": self.cat.id, "max_supply_qty": 100,
                "min_order_qty": 5, "available_qty": 40,
                "supports_partial_fulfilment": False,
                "estimated_fulfilment_days": 7,
            }],
        })
        row = SellerCategoryCapacity.objects.get(
            seller_profile=self.profile, category=self.cat)
        self.assertEqual(row.max_supply_qty, 100)
        self.assertEqual(row.min_order_qty, 5)
        self.assertEqual(row.estimated_fulfilment_days, 7)

        # Same category again updates the existing row (no duplicates).
        _update(self.profile, {
            "category_capacities": [{
                "category_id": self.cat.id, "max_supply_qty": 200,
            }],
        })
        self.assertEqual(
            SellerCategoryCapacity.objects.filter(
                seller_profile=self.profile).count(), 1)
        row.refresh_from_db()
        self.assertEqual(row.max_supply_qty, 200)

    def test_capacity_validation_rules(self):
        with self.assertRaises(ValidationError):
            _update(self.profile, {"category_capacities": [{
                "category_id": self.cat.id, "max_supply_qty": 10,
                "min_order_qty": 20,
            }]})
        with self.assertRaises(ValidationError):
            _update(self.profile, {"category_capacities": [{
                "category_id": self.cat.id, "max_supply_qty": 10,
                "available_qty": 50,
            }]})
        with self.assertRaises(ValidationError):
            _update(self.profile, {"category_capacities": [{
                "category_id": self.cat.id, "max_supply_qty": -3,
            }]})
        with self.assertRaises(ValidationError):
            _update(self.profile, {"category_capacities": [{
                "category_id": 99999, "max_supply_qty": 10,
            }]})

    def test_capacity_removal(self):
        _update(self.profile, {
            "category_capacities": [{"category_id": self.cat.id}],
        })
        self.assertTrue(SellerCategoryCapacity.objects.filter(
            seller_profile=self.profile).exists())
        _update(self.profile, {"remove_category_capacities": [self.cat.id]})
        self.assertFalse(SellerCategoryCapacity.objects.filter(
            seller_profile=self.profile).exists())


class OwnProfileOnlyTests(APITestCase):
    """Sellers can only ever read/update their own seller profile."""

    @classmethod
    def setUpTestData(cls):
        cls.seller = _seller_user("own")
        cls.other_seller = _seller_user("stranger")
        cls.other_profile = SellerProfile.objects.get(user=cls.other_seller)
        cls.cat = Category.objects.create(name="Sec Cat", slug="sec-cat")

    def test_seller_updates_only_own_profile(self):
        client = APIClient()
        client.force_authenticate(user=self.seller)
        response = client.patch("/api/auth/profile/seller/", {
            "availability": "busy",
            "category_capacities": [{"category_id": self.cat.id,
                                     "max_supply_qty": 12}],
        }, format="json")
        self.assertEqual(response.status_code, 200)

        # Own profile got the update...
        own_profile = SellerProfile.objects.get(user=self.seller)
        self.assertEqual(own_profile.availability, "busy")
        self.assertTrue(SellerCategoryCapacity.objects.filter(
            seller_profile=own_profile, category=self.cat,
            max_supply_qty=12).exists())
        # ...the other seller's profile and capacity are untouched.
        self.other_profile.refresh_from_db()
        self.assertEqual(self.other_profile.availability, "available")
        self.assertFalse(SellerCategoryCapacity.objects.filter(
            seller_profile=self.other_profile).exists())
