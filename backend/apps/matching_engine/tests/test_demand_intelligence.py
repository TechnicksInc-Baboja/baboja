"""Phase 3: buyer-demand intelligence tests.

Covers:
- extraction validation (certain fields, subcategory resolution, pending
  quantity/partial-flag, low confidence, invalid values),
- provider failure handling (demand preserved, failure recorded, matching
  continues, retry after a FAILED interpretation),
- buyer confirmation via accept/reject service + endpoints (owner-only),
- structured demand data exposure and semantic text building.
"""
import json
from datetime import timedelta
from decimal import Decimal
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient, APITestCase

from marketplace.models import BuyerRequest, Category

from ..models import DemandStateLog
from ..selectors import get_demand_data
from ..services import demand_intelligence as di

User = get_user_model()

FUTURE_DEADLINE = (timezone.now() + timedelta(days=7)).isoformat()


class _FakeAiResponse:
    """Mimics a DeepSeek chat completion containing JSON content."""

    def __init__(self, payload):
        self._payload = payload

    def raise_for_status(self):
        return None

    def json(self):
        return {"choices": [{"message": {"content": json.dumps(self._payload)}}]}


def _mock_deepseek(extractions, confidence=0.95):
    return patch.object(
        di.requests, "post",
        return_value=_FakeAiResponse({"extractions": extractions,
                                      "confidence": confidence}),
    )


def _mock_deepseek_error(exc):
    return patch.object(di.requests, "post", side_effect=exc)


class DemandIntelligenceBase(TestCase):
    """Fresh fixtures per test; a pending-review demand the AI can fill."""

    def setUp(self):
        self.buyer = User.objects.create_user(
            email="di-buyer@test.com", password="x", username="di-buyer",
            is_buyer=True)
        self.other_buyer = User.objects.create_user(
            email="di-other@test.com", password="x", username="di-other",
            is_buyer=True)
        self.category = Category.objects.create(name="Solar", slug="solar")
        self.subcategory = Category.objects.create(
            name="Inverters", slug="inverters", parent=self.category)
        self.demand = BuyerRequest.objects.create(
            buyer=self.buyer, category=self.category,
            title="I need an inverter",
            description="Looking for a 3.5kVA inverter for my shop, can "
                        "deliver anywhere in Lagos within a week.",
            budget=Decimal("450000.00"),
        )
        # Approve via queryset to bypass the moderation-approval signal;
        # signal wiring is tested separately.
        BuyerRequest.objects.filter(id=self.demand.id).update(
            moderation_status="approved")
        self.demand.refresh_from_db()

    def interpret(self, extractions=None, confidence=0.95, exc=None):
        """Run interpret_demand with a mocked DeepSeek call."""
        with override_settings(DEEPSEEK_API_KEY="test-key"):
            if exc is not None:
                cm = _mock_deepseek_error(exc)
            else:
                cm = _mock_deepseek(extractions or {}, confidence)
            with cm as mocked:
                req = di.interpret_demand(self.demand.id)
        return req, mocked


class ExtractionValidationTests(DemandIntelligenceBase):

    def test_certain_fields_written_only_into_empty_columns(self):
        req, _ = self.interpret({
            "unit_of_measurement": "kVA",
            "delivery_destination": "Victoria Island, Lagos",
            "product_specifications": "3.5kVA pure sine wave, 24V",
            "brand_preferences": "Luminous, Felicity",
            "customisation_requirements": "Include mounting brackets",
            "min_quality_requirements": "1 year warranty minimum",
            "currency": "usd",
            "delivery_deadline": FUTURE_DEADLINE,
        })
        req.refresh_from_db()
        self.assertEqual(req.unit_of_measurement, "kVA")
        self.assertEqual(req.delivery_destination, "Victoria Island, Lagos")
        self.assertEqual(req.currency, "USD")
        self.assertIsNotNone(req.delivery_deadline)
        # The buyer's ORIGINAL text is untouched.
        self.assertEqual(req.title, "I need an inverter")
        self.assertEqual(req.description, self.demand.description)
        self.assertEqual(req.ai_interpretation,
                         BuyerRequest.AIInterpretation.APPLIED)

    def test_certain_fields_never_overwrite_buyer_values(self):
        BuyerRequest.objects.filter(id=self.demand.id).update(
            unit_of_measurement="custom unit")
        req, _ = self.interpret({"unit_of_measurement": "kVA"})
        req.refresh_from_db()
        self.assertEqual(req.unit_of_measurement, "custom unit")

    def test_exact_subcategory_resolved_against_existing_child(self):
        req, _ = self.interpret({"subcategory": "inverters"})
        req.refresh_from_db()
        self.assertEqual(req.subcategory_id, self.subcategory.id)
        self.assertEqual(req.ai_interpretation,
                         BuyerRequest.AIInterpretation.APPLIED)
        self.assertFalse(req.ai_pending_fields)

    def test_unknown_subcategory_and_quantity_always_pending(self):
        req, _ = self.interpret({
            "subcategory": "Solar Panels",   # exists under 'Solar'? NO — no child row
            "quantity": 50,
            "allows_partial_fulfilment": True,
        })
        req.refresh_from_db()
        self.assertEqual(req.subcategory_id, None)
        self.assertEqual(req.quantity, 1)
        self.assertEqual(req.allows_partial_fulfilment, None)
        self.assertEqual(req.ai_interpretation,
                         BuyerRequest.AIInterpretation.PENDING_CONFIRMATION)
        pending = {p["field"] for p in req.ai_pending_fields}
        self.assertEqual(pending, {"subcategory", "quantity",
                                   "allows_partial_fulfilment"})

    def test_known_subcategory_child_not_found_for_other_parent(self):
        top = Category.objects.create(name="Generators", slug="generators")
        child = Category.objects.create(
            name="Diesel", slug="diesel", parent=top)
        req, _ = self.interpret({"subcategory": "Diesel"})
        req.refresh_from_db()
        # Not a child of the demand's main category -> pending, not written.
        self.assertEqual(req.subcategory_id, None)
        self.assertIn("subcategory",
                      [p["field"] for p in req.ai_pending_fields])

    def test_low_confidence_moves_everything_to_pending(self):
        req, _ = self.interpret({
            "product_specifications": "3.5kVA pure sine wave",
            "unit_of_measurement": "kVA",
            "quantity": 3,
        }, confidence=0.4)
        req.refresh_from_db()
        self.assertEqual(req.product_specifications, "")
        self.assertEqual(req.unit_of_measurement, "")
        self.assertEqual(req.quantity, 1)
        pending = {p["field"] for p in req.ai_pending_fields}
        self.assertEqual(pending, {"product_specifications",
                                   "unit_of_measurement", "quantity"})

    def test_invalid_extractions_dropped(self):
        req, _ = self.interpret({
            "currency": "US$$$",
            "delivery_deadline": "2015-01-01T00:00:00",   # past — dropped
            "quantity": "fifty",                          # not an int
            "unit_of_measurement": "   ",                 # blank — dropped
        })
        req.refresh_from_db()
        self.assertEqual(req.currency, "NGN")
        self.assertIsNone(req.delivery_deadline)
        self.assertEqual(req.quantity, 1)
        self.assertEqual(req.ai_interpretation,
                         BuyerRequest.AIInterpretation.APPLIED)
        self.assertFalse(req.ai_pending_fields)

    def test_provider_unavailable_records_failure_and_demand_survives(self):
        req, mocked = self.interpret(
            exc=ConnectionError("provider down"))
        req.refresh_from_db()
        self.assertEqual(req.ai_interpretation,
                         BuyerRequest.AIInterpretation.FAILED)
        self.assertTrue(req.ai_last_error)
        # The demand itself is preserved end-to-end.
        self.assertEqual(BuyerRequest.objects.filter(
            id=self.demand.id).count(), 1)
        self.assertTrue(DemandStateLog.objects.filter(
            demand_id=self.demand.id,
            event=DemandStateLog.Event.AI_INTERPRETATION_FAILED,
        ).exists())

    def test_failed_interpretation_is_retriable(self):
        req, _ = self.interpret(exc=KeyError("choices"))
        req.refresh_from_db()
        self.assertEqual(req.ai_interpretation,
                         BuyerRequest.AIInterpretation.FAILED)
        req, _ = self.interpret({
            "product_specifications": "3.5kVA pure sine wave",
        })
        req.refresh_from_db()
        self.assertEqual(req.ai_interpretation,
                         BuyerRequest.AIInterpretation.APPLIED)
        self.assertEqual(req.product_specifications,
                         "3.5kVA pure sine wave")

    def test_malformed_payload_records_failure(self):
        with override_settings(DEEPSEEK_API_KEY="test-key"):
            with patch.object(di.requests, "post",
                              return_value=_FakeAiResponse({"nope": True})):
                req = di.interpret_demand(self.demand.id)
        req.refresh_from_db()
        self.assertEqual(req.ai_interpretation,
                         BuyerRequest.AIInterpretation.FAILED)


class InterpretationSignalWiringTests(DemandIntelligenceBase):

    def test_approval_runs_interpretation_then_matching(self):
        # Fresh unapproved demand; a real save flip triggers the pipeline.
        fresh = BuyerRequest.objects.create(
            buyer=self.buyer, category=self.category,
            title="Wire my office", description=" electrician needed ",
            budget=Decimal("80000.00"),
        )
        self.assertEqual(fresh.moderation_status, "pending_review")
        with override_settings(DEEPSEEK_API_KEY="test-key"):
            with patch.object(di.requests, "post", side_effect=OSError(
                    "network unreachable")):
                with self.captureOnCommitCallbacks(execute=True):
                    fresh.moderation_status = "approved"
                    fresh.save()

        fresh.refresh_from_db()
        # AI provider failed -> recorded; demand never disappears...
        self.assertEqual(fresh.ai_interpretation,
                         BuyerRequest.AIInterpretation.FAILED)
        # ...and deterministic matching still ran (interpretation runs
        # BEFORE the matching dispatch).
        events = list(DemandStateLog.objects.filter(
            demand_id=fresh.id).values_list("event", flat=True))
        self.assertIn(DemandStateLog.Event.MATCHING_STARTED, events)
        self.assertIn(DemandStateLog.Event.AI_INTERPRETATION_FAILED, events)

    def test_approval_with_mocked_ai_applies_pending_values(self):
        fresh = BuyerRequest.objects.create(
            buyer=self.buyer, category=self.category,
            title="CCTV install", description="8 cameras, warehouse",
            budget=Decimal("300000.00"),
        )
        payload = _FakeAiResponse({"extractions": {
            "product_specifications": "8x outdoor CCTV cameras",
            "quantity": 8,
        }, "confidence": 0.9})
        with override_settings(DEEPSEEK_API_KEY="test-key"):
            with patch.object(di.requests, "post", return_value=payload):
                with self.captureOnCommitCallbacks(execute=True):
                    fresh.moderation_status = "approved"
                    fresh.save()

        fresh.refresh_from_db()
        self.assertEqual(fresh.product_specifications,
                         "8x outdoor CCTV cameras")
        # quantity is buyer-owned: proposed 8 != current 1 -> pending
        self.assertEqual(fresh.ai_interpretation,
                         BuyerRequest.AIInterpretation.PENDING_CONFIRMATION)
        self.assertEqual(fresh.ai_pending_fields,
                         [{"field": "quantity", "value": 8}])


class BuyerConfirmationTests(DemandIntelligenceBase):

    def _make_pending(self, fields):
        BuyerRequest.objects.filter(id=self.demand.id).update(
            ai_interpretation=BuyerRequest.AIInterpretation.PENDING_CONFIRMATION,
            ai_pending_fields=fields,
        )
        self.demand.refresh_from_db()

    def test_accept_applies_quantity_and_existing_subcategory(self):
        self._make_pending([
            {"field": "quantity", "value": 12},
            {"field": "subcategory", "value": "Inverters"},
            {"field": "allows_partial_fulfilment", "value": True},
        ])
        req, applied = di.accept_pending_requirements(self.buyer, self.demand.id)
        req.refresh_from_db()
        self.assertEqual(sorted(applied),
                         ["allows_partial_fulfilment", "quantity",
                          "subcategory"])
        self.assertEqual(req.quantity, 12)
        self.assertEqual(req.subcategory_id, self.subcategory.id)
        self.assertTrue(req.allows_partial_fulfilment)
        self.assertEqual(req.ai_interpretation,
                         BuyerRequest.AIInterpretation.APPLIED)

    def test_accept_rejects_unknown_subcategory_and_keeps_pending(self):
        self._make_pending([{"field": "subcategory", "value": "Ghost Cat"}])
        req, applied = di.accept_pending_requirements(self.buyer, self.demand.id)
        req.refresh_from_db()
        self.assertEqual(applied, [])
        self.assertEqual(req.subcategory_id, None)
        self.assertEqual(req.ai_interpretation,
                         BuyerRequest.AIInterpretation.PENDING_CONFIRMATION)

    def test_accept_subset_only_touches_selected_fields(self):
        self._make_pending([
            {"field": "quantity", "value": 5},
            {"field": "allows_partial_fulfilment", "value": False},
        ])
        req, applied = di.accept_pending_requirements(
            self.buyer, self.demand.id, fields=["quantity"])
        req.refresh_from_db()
        self.assertEqual(applied, ["quantity"])
        self.assertEqual(req.quantity, 5)
        self.assertIsNone(req.allows_partial_fulfilment)   # still pending
        self.assertEqual(req.ai_interpretation,
                         BuyerRequest.AIInterpretation.PENDING_CONFIRMATION)

    def test_reject_clears_pending_and_marks_applied(self):
        self._make_pending([
            {"field": "quantity", "value": 5},
            {"field": "subcategory", "value": "Ghost Cat"},
        ])
        req, rejected = di.reject_pending_requirements(self.buyer, self.demand.id)
        req.refresh_from_db()
        self.assertEqual(sorted(rejected), ["quantity", "subcategory"])
        self.assertEqual(req.ai_pending_fields, [])
        self.assertEqual(req.ai_interpretation,
                         BuyerRequest.AIInterpretation.APPLIED)
        self.assertEqual(req.quantity, 1)   # untouched

    def test_only_owner_can_confirm(self):
        self._make_pending([{"field": "quantity", "value": 5}])
        req, applied = di.accept_pending_requirements(
            self.other_buyer, self.demand.id)
        self.assertIsNone(req)
        self.demand.refresh_from_db()
        self.assertEqual(self.demand.quantity, 1)


class AIRequirementsEndpointsTests(APITestCase, DemandIntelligenceBase):

    def _pending_request(self):
        BuyerRequest.objects.filter(id=self.demand.id).update(
            ai_interpretation=BuyerRequest.AIInterpretation.PENDING_CONFIRMATION,
            ai_pending_fields=[{"field": "quantity", "value": 7}])

    def test_owner_accept_pending_fields(self):
        self._pending_request()
        client = APIClient()
        client.force_authenticate(user=self.buyer)
        response = client.post(
            f"/api/buyer-requests/{self.demand.id}/ai-requirements/accept/",
            {"fields": ["quantity"]}, format="json")
        self.assertEqual(response.status_code, 200)
        self.demand.refresh_from_db()
        self.assertEqual(self.demand.quantity, 7)
        self.assertEqual(self.demand.ai_interpretation,
                         BuyerRequest.AIInterpretation.APPLIED)

    def test_owner_reject_pending_fields(self):
        self._pending_request()
        client = APIClient()
        client.force_authenticate(user=self.buyer)
        response = client.post(
            f"/api/buyer-requests/{self.demand.id}/ai-requirements/reject/",
            format="json")
        self.assertEqual(response.status_code, 200)
        self.demand.refresh_from_db()
        self.assertEqual(self.demand.quantity, 1)
        self.assertEqual(self.demand.ai_pending_fields, [])

    def test_non_owner_gets_404(self):
        self._pending_request()
        client = APIClient()
        client.force_authenticate(user=self.other_buyer)
        response = client.post(
            f"/api/buyer-requests/{self.demand.id}/ai-requirements/accept/",
            format="json")
        self.assertEqual(response.status_code, 404)

    def test_seller_gets_404(self):
        self._pending_request()
        seller = User.objects.create_user(
            email="di-seller@test.com", password="x", username="di-seller",
            is_seller=True, is_verified=True)
        client = APIClient()
        client.force_authenticate(user=seller)
        response = client.post(
            f"/api/buyer-requests/{self.demand.id}/ai-requirements/reject/",
            format="json")
        self.assertEqual(response.status_code, 404)

    def test_accept_without_pending_suggestions_returns_400(self):
        BuyerRequest.objects.filter(id=self.demand.id).update(
            ai_interpretation=BuyerRequest.AIInterpretation.NONE)
        client = APIClient()
        client.force_authenticate(user=self.buyer)
        response = client.post(
            f"/api/buyer-requests/{self.demand.id}/ai-requirements/accept/",
            format="json")
        self.assertEqual(response.status_code, 400)

    def test_unknown_action_returns_400(self):
        client = APIClient()
        client.force_authenticate(user=self.buyer)
        response = client.post(
            f"/api/buyer-requests/{self.demand.id}/ai-requirements/snooze/",
            format="json")
        self.assertEqual(response.status_code, 400)

    def test_anonymous_gets_403_or_401(self):
        self._pending_request()
        client = APIClient()
        response = client.post(
            f"/api/buyer-requests/{self.demand.id}/ai-requirements/accept/",
            format="json")
        self.assertIn(response.status_code, (401, 403))


class DemandDataSemanticTests(DemandIntelligenceBase):

    def test_get_demand_data_contains_structured_fields(self):
        BuyerRequest.objects.filter(id=self.demand.id).update(
            subcategory=self.subcategory,
            unit_of_measurement="kVA",
            delivery_destination="Lagos",
            product_specifications="3.5kVA",
            quantity=4,
        )
        data = get_demand_data(self.demand.id)
        self.assertEqual(data["quantity"], 4)
        self.assertEqual(data["subcategory"], "Inverters")
        self.assertEqual(data["subcategory_id"], self.subcategory.id)
        self.assertEqual(data["unit_of_measurement"], "kVA")
        self.assertEqual(data["delivery_destination"], "Lagos")
        self.assertEqual(data["product_specifications"], "3.5kVA")
        self.assertEqual(data["allows_partial_fulfilment"], None)
        self.assertEqual(data["ai_interpretation"], "none")

    def test_semantic_text_combines_structured_requirements(self):
        text = di.build_demand_semantic_text({
            "title": "Inverter",
            "description": "shop backup power",
            "category": "Solar",
            "subcategory": "Inverters",
            "product_specifications": "3.5kVA pure sine",
            "brand_preferences": "Luminous",
            "customisation_requirements": "rack mount",
            "quantity": 2,
            "unit_of_measurement": "units",
            "delivery_destination": "Ikeja",
            "tags": ["power"],
            "allows_partial_fulfilment": True,
        })
        self.assertIn("3.5kVA pure sine", text)
        self.assertIn("Inverters", text)
        self.assertIn("quantity: 2 units", text)
        self.assertIn("Ikeja", text)
        self.assertIn("partial fulfilment allowed", text)

    def test_legacy_demand_text_unchanged_by_structured_fields(self):
        # Blank structured fields contribute nothing: legacy text is
        # exactly the pre-Phase-3 core parts.
        text = di.build_demand_semantic_text({
            "title": "Inverter", "description": "shop backup power",
            "category": "Solar", "tags": ["power"], "quantity": 1,
        })
        # quantity=1 with no unit is the legacy default: contributes
        # nothing, so the text equals the pre-Phase-3 engine's output.
        self.assertEqual(text, "Inverter shop backup power Solar power")

    def test_ai_text_builder_skips_blank_structured_parts(self):
        from ..services.ai_client import AIClient
        client_ai = AIClient.__new__(AIClient)   # no config needed
        ai_text = client_ai._build_demand_text({
            "title": "Fix my sink",
            "description": "kitchen leaking",
            "category": "Plumbing",
            "subcategory": "", "product_specifications": "",
            "brand_preferences": "", "customisation_requirements": "",
            "quantity": 1, "unit_of_measurement": "",
            "delivery_destination": "", "allows_partial_fulfilment": None,
        })
        self.assertEqual(
            ai_text, "Fix my sink kitchen leaking Plumbing")

        qty_ai = client_ai._build_demand_text({
            "title": "Fix my sink", "description": "kitchen leaking",
            "category": "Plumbing", "quantity": 3,
            "unit_of_measurement": "faucets",
        })
        self.assertIn("quantity: 3 faucets", qty_ai)
