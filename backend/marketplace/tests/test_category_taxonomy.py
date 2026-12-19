from decimal import Decimal

from django.contrib.auth import get_user_model
from django.core.management import call_command
from rest_framework import status
from rest_framework.test import APITestCase

from marketplace.filters import BuyerRequestFilter
from marketplace.models import BuyerRequest, Category, CategoryAttribute

User = get_user_model()


class CategoryTaxonomyApiTests(APITestCase):
    @classmethod
    def setUpTestData(cls):
        cls.admin = User.objects.create_superuser(
            email="taxonomy-admin@example.com",
            username="taxonomy-admin",
            password="test-pass",
        )
        cls.buyer = User.objects.create_user(
            email="taxonomy-buyer@example.com",
            username="taxonomy-buyer",
            password="test-pass",
            is_buyer=True,
        )
        cls.root = Category.objects.create(name="Electronics", slug="taxonomy-electronics")
        cls.child = Category.objects.create(
            name="Computers",
            slug="taxonomy-computers",
            parent=cls.root,
        )
        cls.attribute = CategoryAttribute.objects.create(
            category=cls.root,
            name="Brand",
            key="brand",
            data_type=CategoryAttribute.DataType.TEXT,
            is_required=True,
            inherit_to_children=True,
        )

    def test_category_response_is_additive_and_exposes_parent_and_inherited_attributes(self):
        response = self.client.get("/api/categories/")

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        child = next(item for item in response.data if item["id"] == self.child.id)
        self.assertEqual(child["parent"], self.root.id)
        self.assertEqual(child["attributes"][0]["key"], "brand")

    def test_category_list_is_case_insensitively_alphabetical(self):
        created = [
            Category.objects.create(name="zebra", slug="taxonomy-zebra", display_order=0),
            Category.objects.create(name="alpha", slug="taxonomy-alpha", display_order=100),
            Category.objects.create(name="Beta", slug="taxonomy-beta", display_order=10),
        ]

        response = self.client.get("/api/categories/")

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        created_ids = {category.id for category in created}
        names = [item["name"] for item in response.data if item["id"] in created_ids]
        self.assertEqual(names, ["alpha", "Beta", "zebra"])

    def test_parent_cycle_is_rejected(self):
        self.client.force_authenticate(self.admin)

        response = self.client.patch(
            f"/api/categories/{self.root.slug}/",
            {"parent": self.child.id},
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.root.refresh_from_db()
        self.assertIsNone(self.root.parent_id)

    def test_required_dynamic_attribute_is_validated_and_saved(self):
        self.client.force_authenticate(self.buyer)
        payload = {
            "category": self.child.id,
            "title": "Laptop",
            "budget": "1000.00",
            "category_attribute_values": {"brand": "Acme"},
        }

        response = self.client.post("/api/buyer-requests/", payload, format="json")

        self.assertEqual(response.status_code, status.HTTP_201_CREATED, response.data)
        request = BuyerRequest.objects.get(pk=response.data["id"])
        self.assertEqual(request.category_attribute_values, {"brand": "Acme"})

    def test_missing_required_dynamic_attribute_is_rejected(self):
        self.client.force_authenticate(self.buyer)
        payload = {
            "category": self.child.id,
            "title": "Laptop",
            "budget": "1000.00",
        }

        response = self.client.post("/api/buyer-requests/", payload, format="json")

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("brand", response.data["category_attribute_values"])

    def test_deleting_referenced_category_deactivates_instead(self):
        BuyerRequest.objects.create(
            buyer=self.buyer,
            category=self.child,
            title="Existing request",
            budget=Decimal("100.00"),
        )
        self.client.force_authenticate(self.admin)

        response = self.client.delete(f"/api/categories/{self.child.slug}/")

        self.assertEqual(response.status_code, status.HTTP_204_NO_CONTENT)
        self.child.refresh_from_db()
        self.assertFalse(self.child.is_active)

    def test_parent_with_children_cannot_be_deleted(self):
        self.client.force_authenticate(self.admin)

        response = self.client.delete(f"/api/categories/{self.root.slug}/")

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertTrue(Category.objects.filter(pk=self.root.pk).exists())

    def test_parent_search_includes_nested_demands(self):
        request = BuyerRequest.objects.create(
            buyer=self.buyer,
            category=self.child,
            title="Nested request",
            budget=Decimal("100.00"),
        )

        result = BuyerRequestFilter(
            {"category": str(self.root.id)},
            queryset=BuyerRequest.objects.filter(pk=request.pk),
        )

        self.assertTrue(result.qs.filter(pk=request.pk).exists())

    def test_dynamic_attribute_can_filter_demands(self):
        request = BuyerRequest.objects.create(
            buyer=self.buyer,
            category=self.child,
            title="Matching brand",
            budget=Decimal("100.00"),
            category_attribute_values={"brand": "Acme"},
        )

        result = BuyerRequestFilter(
            {"attribute_brand": "Acme"},
            queryset=BuyerRequest.objects.filter(pk=request.pk),
        )

        self.assertTrue(result.qs.filter(pk=request.pk).exists())

    def test_taxonomy_seed_is_idempotent_and_preserves_existing_category_edits(self):
        existing, _ = Category.objects.get_or_create(
            slug="electronics",
            defaults={"name": "Electronics"},
        )
        existing.name = "My Edited Electronics"
        existing.save(update_fields=("name",))

        call_command("seed_category_taxonomy", verbosity=0)
        first_count = Category.objects.count()
        call_command("seed_category_taxonomy", verbosity=0)

        self.assertEqual(Category.objects.count(), first_count)
        existing.refresh_from_db()
        self.assertEqual(existing.name, "My Edited Electronics")
        self.assertEqual(Category.objects.filter(parent__isnull=True).count(), 18)
        self.assertTrue(Category.objects.filter(slug="jobs", parent__isnull=True).exists())
        self.assertTrue(Category.objects.filter(slug="seeking-work-cvs", parent__isnull=True).exists())
        response = self.client.get("/api/categories/")
        jobs_child = Category.objects.get(slug="jobs-full-time-jobs")
        serialized_child = next(item for item in response.data if item["id"] == jobs_child.id)
        self.assertIn("job_title", [attribute["key"] for attribute in serialized_child["attributes"]])

    def test_seed_reparents_legacy_roots_without_changing_request_references(self):
        automobile = Category.objects.create(name="Automobile", slug="automobile")
        furniture = Category.objects.create(name="Furnitures", slug="furnitures")
        business = Category.objects.create(
            name="Business & Industry",
            slug="business-industry",
            display_order=14,
        )
        request = BuyerRequest.objects.create(
            buyer=self.buyer,
            category=automobile,
            title="Existing vehicle request",
            budget=Decimal("100.00"),
        )

        call_command("seed_category_taxonomy", verbosity=0)

        automobile.refresh_from_db()
        furniture.refresh_from_db()
        business.refresh_from_db()
        request.refresh_from_db()
        self.assertEqual(automobile.parent.slug, "vehicles")
        self.assertEqual(furniture.parent.slug, "home-furniture-appliances")
        self.assertEqual(business.display_order, 16)
        self.assertEqual(request.category_id, automobile.id)
        result = BuyerRequestFilter(
            {"category": str(automobile.parent_id)},
            queryset=BuyerRequest.objects.filter(pk=request.pk),
        )
        self.assertTrue(result.qs.filter(pk=request.pk).exists())
