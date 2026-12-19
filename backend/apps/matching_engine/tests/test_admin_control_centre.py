"""Regression tests for the Chief-only matching control centre."""
from decimal import Decimal
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.contrib.auth.models import Permission
from django.urls import reverse
from rest_framework import status
from rest_framework.test import APIClient, APITestCase

from accounts.models import StaffProfile
from marketplace.models import BuyerRequest, Category

from ..models import (AdminActionLog, DemandSellerExclusion,
                      DemandStateLog, MatchingConfig)

User = get_user_model()


class AdminMatchingBase(APITestCase):
    @classmethod
    def setUpTestData(cls):
        cls.superuser = User.objects.create_user(
            email="root@test.com", password="x", username="root",
            is_staff=True, is_superuser=True)
        cls.analytics_only = User.objects.create_user(
            email="viewer@test.com", password="x", username="viewer",
            is_staff=True)
        StaffProfile.objects.create(
            user=cls.analytics_only, role=StaffProfile.Role.STAFF,
        )
        cls.analytics_only.user_permissions.add(
            Permission.objects.get(codename="view_matching_analytics"))
        cls.configerator = User.objects.create_user(
            email="configer@test.com", password="x", username="configer",
            is_staff=True)
        StaffProfile.objects.create(
            user=cls.configerator, role=StaffProfile.Role.STAFF,
        )
        cls.configerator.user_permissions.add(
            Permission.objects.get(codename="configure_matching"))
        cls.no_perms = User.objects.create_user(
            email="noperm@test.com", password="x", username="noperm",
            is_staff=True)
        StaffProfile.objects.create(
            user=cls.no_perms, role=StaffProfile.Role.STAFF,
        )

        cls.buyer = User.objects.create_user(
            email="buyer@test.com", password="x", username="buyer",
            is_buyer=True)
        cls.seller = User.objects.create_user(
            email="seller2@test.com", password="x", username="seller2",
            is_seller=True, is_verified=True)
        cls.category = Category.objects.create(name="Cat", slug="cat-a")
        cls.demand = BuyerRequest.objects.create(
            buyer=cls.buyer, category=cls.category, title="Pallet racks",
            budget=Decimal("1000.00"), location="Lagos")

        cls.monitor_url = reverse("matching_engine_admin:matching-monitor")
        cls.status_url = reverse("matching_engine_admin:matching-status")
        cls.config_url = reverse("matching_engine_admin:config")
        cls.enable_url = reverse(
            "matching_engine_admin:matching-enable-disable", args=["enable"])
        cls.disable_url = reverse(
            "matching_engine_admin:matching-enable-disable", args=["disable"])
        cls.ai_config_url = reverse(
            "matching_engine_admin:matching-ai-config")
        cls.ai_regenerate_url = reverse(
            "matching_engine_admin:matching-ai-regenerate")
        cls.exclude_url = reverse(
            "matching_engine_admin:matching-demand-exclude-seller",
            args=[cls.demand.id])
        cls.reevaluate_url = reverse(
            "matching_engine_admin:matching-demand-reevaluate",
            args=[cls.demand.id])
        cls.inspection_url = reverse(
            "matching_engine_admin:matching-demand-inspection",
            args=[cls.demand.id])
        cls.seller_inspection_url = reverse(
            "matching_engine_admin:matching-seller-inspection")
        cls.action_log_url = reverse(
            "matching_engine_admin:matching-admin-action-logs")

    def setUp(self):
        MatchingConfig.objects.get_or_create(pk=1)
        self.client = APIClient()


class GlobalControlTests(AdminMatchingBase):
    def test_enable_disable(self):
        self.client.force_authenticate(self.superuser)
        self.client.post(self.disable_url)
        config = MatchingConfig.objects.get(pk=1)
        self.assertFalse(config.matching_enabled)

        self.client.post(self.enable_url)
        config.refresh_from_db()
        self.assertTrue(config.matching_enabled)

    def test_enable_disable_invalid_action(self):
        self.client.force_authenticate(self.superuser)
        url = reverse(
            "matching_engine_admin:matching-enable-disable", args=["bogus"])
        response = self.client.post(url)
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_enable_disable_logged(self):
        self.client.force_authenticate(self.superuser)
        self.client.post(self.disable_url, {"reason": "SOC2 maintenance"})
        log = AdminActionLog.objects.order_by("-id").first()
        self.assertEqual(log.action, "matching_disable")
        self.assertEqual(log.admin, self.superuser)
        self.assertEqual(log.reason, "SOC2 maintenance")

    def test_pause_resume(self):
        self.client.force_authenticate(self.superuser)
        pause_url = reverse("matching_engine:matching-pause")
        resume_url = reverse("matching_engine:matching-resume")
        self.client.post(pause_url)
        self.assertTrue(
            MatchingConfig.objects.get(pk=1).matching_paused)
        self.client.post(resume_url)
        self.assertFalse(
            MatchingConfig.objects.get(pk=1).matching_paused)

    def test_global_status_is_available_to_chief(self):
        self.client.force_authenticate(self.superuser)
        response = self.client.get(self.status_url)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertIn("matching_enabled", response.data)


class ConfigValidationTests(AdminMatchingBase):
    def patch_config(self, payload):
        return self.client.patch(
            self.config_url, payload, format="json")

    def test_staff_without_config_permission_cannot_write(self):
        self.client.force_authenticate(self.analytics_only)
        payload = {"threshold_default": "0.85"}
        self.assertEqual(
            self.patch_config(payload).status_code,
            status.HTTP_403_FORBIDDEN)

    def test_staff_without_any_permission_cannot_read_config(self):
        self.client.force_authenticate(self.no_perms)
        self.assertEqual(
            self.client.get(self.config_url).status_code,
            status.HTTP_403_FORBIDDEN)

    def test_enabled_weights_must_total_100_percent(self):
        self.client.force_authenticate(self.superuser)
        response = self.patch_config({"weight_trust": "0.50"})
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("weights", response.data)
        self.assertAlmostEqual(
            float(response.data["weight_total"][0]), 1.38, places=2)

    def test_valid_weights_accepted(self):
        self.client.force_authenticate(self.superuser)
        response = self.patch_config({
            "similarity_weight": "0.20",
            "weight_trust": "0.15",
            "weight_feedback": "0.00",
            "weight_delivery": "0.00",
            "weight_subscription": "0.00",
            "weight_availability": "0.10",
            "weight_workload": "0.05",
            "weight_category_fit": "0.20",
            "weight_location": "0.10",
            "weight_budget": "0.10",
            "weight_response": "0.05",
            "weight_completion": "0.05",
        })
        self.assertEqual(response.status_code, status.HTTP_200_OK)

    def test_min_threshold_cannot_exceed_initial(self):
        self.client.force_authenticate(self.superuser)
        response = self.patch_config({"threshold_min": "0.95"})
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_reduction_cannot_exceed_threshold_gap(self):
        self.client.force_authenticate(self.superuser)
        response = self.patch_config({"threshold_reduction": "0.50"})
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_unknown_embedding_model_rejected(self):
        self.client.force_authenticate(self.superuser)
        response = self.patch_config({"embedding_model": "gpt-4o-mini"})
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_config_update_is_logged_with_reason(self):
        self.client.force_authenticate(self.superuser)
        original = MatchingConfig.objects.get(pk=1).threshold_default
        response = self.patch_config({
            "threshold_default": "0.85",
            "reason": "Buyer traffic is high — relax the bar",
        })
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        config = MatchingConfig.objects.get(pk=1)
        self.assertNotEqual(config.threshold_default, original)
        log = AdminActionLog.objects.order_by("-id").first()
        self.assertEqual(log.action, "config_update")
        self.assertEqual(log.admin, self.superuser)
        self.assertIn("threshold_default", log.metadata["changed"])


class MonitorAndInspectionTests(AdminMatchingBase):
    def test_monitor_is_available_to_chief(self):
        self.client.force_authenticate(self.superuser)
        response = self.client.get(self.monitor_url)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertIn("global", response.data)
        self.assertIn("active_demands", response.data)
        self.assertIn("notification_failures", response.data)

    def test_monitor_denied_without_permissions(self):
        self.client.force_authenticate(self.no_perms)
        self.assertEqual(
            self.client.get(self.monitor_url).status_code,
            status.HTTP_403_FORBIDDEN)

    def test_demand_inspection_structure(self):
        DemandStateLog.objects.create(
            demand_id=self.demand.id,
            event=DemandStateLog.Event.MATCHING_STARTED,
        )
        self.client.force_authenticate(self.superuser)
        response = self.client.get(self.inspection_url)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertIn("demand", response.data)
        self.assertIn("extracted_requirements", response.data)
        self.assertIn("matching_state", response.data)
        self.assertIn("participating_sellers", response.data)
        self.assertIn("offers", response.data)

    def test_demand_inspection_404(self):
        self.client.force_authenticate(self.superuser)
        url = reverse(
            "matching_engine_admin:matching-demand-inspection", args=[999999])
        self.assertEqual(
            self.client.get(url).status_code, status.HTTP_404_NOT_FOUND)

    def test_seller_inspection(self):
        self.client.force_authenticate(self.superuser)
        response = self.client.get(self.seller_inspection_url)
        self.assertEqual(response.status_code, status.HTTP_200_OK)


class ManualInterventionTests(AdminMatchingBase):
    def test_exclude_seller_requires_reason_and_override_permission(self):
        self.client.force_authenticate(self.configerator)  # no override perm
        response = self.client.post(self.exclude_url, {
            "seller_id": self.seller.id, "reason": "bad faith bidder"})
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_exclude_seller_requires_reason(self):
        self.client.force_authenticate(self.superuser)
        response = self.client.post(
            self.exclude_url, {"seller_id": self.seller.id,
                               "reason": "   "})
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_exclude_seller_creates_exclusion_and_log(self):
        self.client.force_authenticate(self.superuser)
        response = self.client.post(self.exclude_url, {
            "seller_id": self.seller.id,
            "reason": "Collusive offer pattern",
        })
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertTrue(DemandSellerExclusion.objects.filter(
            demand_id=self.demand.id, seller_id=self.seller.id).exists())
        log = AdminActionLog.objects.order_by("-id").first()
        self.assertEqual(log.action, "exclude_seller_from_demand")
        self.assertEqual(log.admin, self.superuser)
        self.assertEqual(log.target_id, f"{self.demand.id}:{self.seller.id}")

    def test_inspection_shows_admin_exclusions(self):
        self.client.force_authenticate(self.superuser)
        self.client.post(self.exclude_url, {
            "seller_id": self.seller.id, "reason": "Fraud signals"})
        self.client.force_authenticate(self.superuser)
        response = self.client.get(self.inspection_url)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(len(response.data["admin_exclusions"]), 1)
        self.assertEqual(
            response.data["admin_exclusions"][0]["reason"], "Fraud signals")

    def test_reevaluate_eligibility_is_logged(self):
        self.client.force_authenticate(self.superuser)
        response = self.client.post(self.reevaluate_url, {
            "reason": "Policy change"})
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertIn("ineligible_sellers", response.data)
        self.assertTrue(AdminActionLog.objects.filter(
            action="reevaluate_eligibility").exists())


class AIConfigurationTests(AdminMatchingBase):
    def test_ai_config_lists_supported_models_without_secrets(self):
        self.client.force_authenticate(self.superuser)
        response = self.client.get(self.ai_config_url)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        body = response.content.decode()
        self.assertNotIn("sk-", body)
        self.assertNotIn("api_key", body.lower())
        self.assertIn("supported_models", body)

    def test_regeneration_requires_reason(self):
        self.client.force_authenticate(self.superuser)
        response = self.client.post(self.ai_regenerate_url, {})
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_regeneration_queues_safe_regeneration_and_logs(self):
        self.client.force_authenticate(self.superuser)
        with patch(
            "apps.matching_engine.api.views.regenerate_embeddings_task"
        ) as task:
            task.delay.return_value.id = "task-1"
            response = self.client.post(
                self.ai_regenerate_url, {"reason": "Model upgrade"})
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data["task_id"], "task-1")
        task.delay.assert_called_once()
        log = AdminActionLog.objects.order_by("-id").first()
        self.assertEqual(log.action, "regenerate_embeddings")
        self.assertEqual(log.reason, "Model upgrade")


class ActionLogTests(AdminMatchingBase):
    def test_action_log_listing_filters(self):
        AdminActionLog.objects.create(
            admin=self.superuser, action="matching_pause",
            target_type="matching_config", target_id="1")
        AdminActionLog.objects.create(
            admin=self.superuser, action="restart_matching",
            target_type="demand", target_id=str(self.demand.id))
        self.client.force_authenticate(self.superuser)
        response = self.client.get(
            self.action_log_url, {"action": "matching_pause"})
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data["count"], 1)
        self.assertEqual(
            response.data["results"][0]["admin_email"], "root@test.com")
