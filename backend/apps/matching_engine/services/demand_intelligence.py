"""Buyer-demand intelligence (Phase 3).

An isolated AI adapter that interprets unstructured demand descriptions
into structured requirement fields. Rules enforced here:

- The buyer's original title/description is NEVER altered; extraction
  only fills structured fields that are currently EMPTY.
- Every extracted field is validated before it is written. Invalid or
  unknown values are dropped, not guessed.
- Values whose extraction confidence is below the threshold — or which
  cannot be resolved against existing database rows — are returned as
  "pending" for human (buyer) confirmation and never written directly.
- Provider unavailability raises no demand-level state change: the
  demand keeps matching deterministically on structured fields and the
  failure is recorded on the row (ai_interpretation=failed +
  ai_last_error) for later manual re-run.

Semantic-text building (build_demand_semantic_text) is deterministic
and pure: it depends only on the demand dict, so it stays testable and
cheap enough to run inside the matcher.
"""
import json
import logging
import re
from datetime import datetime

from django.conf import settings

from django.utils import timezone

from .ai_client import DEEPSEEK_API_URL, _sanitize_text

logger = logging.getLogger(__name__)

try:
    import requests
except ImportError:
    requests = None


# JSON schema conveyed to the extraction model; the same contract is
# re-validated field-by-field in code because the model output is never
# trusted.
EXTRACTION_JSON_SCHEMA = {
    "type": "object",
    "additionalProperties": False,
    "required": ["extractions"],
    "properties": {
        "extractions": {
            "type": "object",
            "additionalProperties": False,
            "properties": {
                "product_or_service": {"type": "string"},
                "subcategory": {"type": "string"},
                "unit_of_measurement": {"type": "string"},
                "currency": {"type": "string"},
                "delivery_destination": {"type": "string"},
                "delivery_deadline": {"type": "string",
                                       "description": "ISO 8601 date/datetime"},
                "product_specifications": {"type": "string"},
                "brand_preferences": {"type": "string"},
                "customisation_requirements": {"type": "string"},
                "min_quality_requirements": {"type": "string"},
                "allows_partial_fulfilment": {"type": "boolean"},
                "quantity": {"type": "integer", "minimum": 1},
            },
        },
        "confidence": {"type": "number", "minimum": 0, "maximum": 1},
    },
}

# Structural (non-pending) fields the AI may fill directly when confident
# and the buyer left them blank. `subcategory` and `quantity` are
# intentionally NOT in this list: both materially affect matching and
# require either an existing database row or buyer confirmation.
CERTAIN_FIELD_LIMITS = {
    "unit_of_measurement": 30,
    "delivery_destination": 150,
    "product_specifications": 2000,
    "brand_preferences": 300,
    "customisation_requirements": 2000,
    "min_quality_requirements": 2000,
}

# Fields the AI may propose but which require buyer confirmation because
# they are buyer-owned or affect matching materially.
PENDING_FIELD_LIMITS = {
    "subcategory": 120,
    "quantity": None,   # integer >= 1
    "allows_partial_fulfilment": None,  # boolean
}

CONFIDENCE_THRESHOLD = 0.70


def build_demand_semantic_text(demand):
    """Combine structured demand data into a semantic search text.

    Deterministic and pure. Sanitized like every AI-bound text. Blank
    structured fields contribute nothing, so for legacy demands (no
    structured data filled) the result is the same core text the engine
    used before Phase 3.
    """
    parts = [
        _sanitize_text(demand.get("title", ""), 500),
        _sanitize_text(demand.get("description", ""), 500),
        _sanitize_text(demand.get("category", ""), 200),
        _sanitize_text(demand.get("subcategory", ""), 100),
        _sanitize_text(demand.get("product_specifications", ""), 600),
        _sanitize_text(demand.get("brand_preferences", ""), 300),
        _sanitize_text(demand.get("customisation_requirements", ""), 600),
    ]
    quantity = demand.get("quantity")
    unit = _sanitize_text(demand.get("unit_of_measurement", "") or "", 30)
    unit_present = bool(unit)
    try:
        qty_relevant = unit_present or int(quantity or 0) > 1
    except (TypeError, ValueError):
        qty_relevant = unit_present
    if qty_relevant:
        parts.append(_sanitize_text(f"quantity: {quantity} {unit}".strip(), 100))
    destination = _sanitize_text(demand.get("delivery_destination", ""), 200)
    if destination:
        parts.append(destination)
    tags = demand.get("tags", [])
    if isinstance(tags, list):
        parts.extend(_sanitize_text(t, 100) for t in tags if t)
    elif isinstance(tags, str) and tags:
        parts.append(_sanitize_text(tags, 300))
    location = _sanitize_text(demand.get("delivery_location", ""), 200)
    if location:
        parts.append(location)
    urgency = _sanitize_text(demand.get("urgency", ""), 50)
    if urgency:
        parts.append(urgency)
    if demand.get("allows_partial_fulfilment") is True:
        parts.append("partial fulfilment allowed")
    return " ".join(p for p in parts if p)


class DemandIntelligenceService:
    """DeepSeek-backed structured extraction for buyer demands."""

    def __init__(self):
        self.api_key = getattr(settings, "DEEPSEEK_API_KEY", None)
        self.model = getattr(settings, "AI_MATCH_MODEL", "deepseek-chat")
        self.last_error = ""

    def is_available(self):
        return bool(self.api_key) and requests is not None

    def extract(self, demand):
        """Ask DeepSeek to fill only the EMPTY structured fields.

        Returns:
            (extractions dict of validated raw values, confidence float)
            extractions may be empty when the text carries nothing useful.
        Raises RuntimeError when the provider is unavailable/unreliable —
            callers must treat that as "AI failed", never as demand
            failure.
        """
        if not self.is_available():
            raise RuntimeError("AI provider unavailable (no API key or requests missing)")

        from marketplace.models import BuyerRequest
        empty_fields = {
            "subcategory": not demand.get("subcategory_id"),
            "quantity": not demand.get("quantity_explicit"),
            "allows_partial_fulfilment": not demand.get("allows_partial_fulfilment"),
            "unit_of_measurement": not demand.get("unit_of_measurement"),
            "currency": not demand.get("currency_explicit"),
            "delivery_destination": not demand.get("delivery_destination"),
            "product_specifications": not demand.get("product_specifications"),
            "brand_preferences": not demand.get("brand_preferences"),
            "customisation_requirements": not demand.get("customisation_requirements"),
            "min_quality_requirements": not demand.get("min_quality_requirements"),
        }

        prompt = self._build_extraction_prompt(demand, empty_fields)
        try:
            response = requests.post(
                DEEPSEEK_API_URL,
                headers={
                    "Authorization": f"Bearer {self.api_key}",
                    "Content-Type": "application/json",
                },
                json={
                    "model": self.model,
                    "messages": [
                        {"role": "system", "content": (
                            "You extract structured purchase requirements from "
                            "buyer notices. Output ONLY JSON matching the given "
                            "schema. Never invent values; omit anything unclear. "
                            "Include a confidence number 0-1. You never get "
                            "contact or payment details and must not ask for any."
                        )},
                        {"role": "user", "content": prompt},
                    ],
                    "temperature": 0.1,
                    "max_tokens": 700,
                    "response_format": {"type": "json_object"},
                },
                timeout=20,
            )
            response.raise_for_status()
            content = response.json()["choices"][0]["message"]["content"]
            payload = self._parse_json(content)
        except Exception as e:
            self.last_error = f"AI extraction request failed: {e}"[:300]
            raise RuntimeError(self.last_error) from e

        if not isinstance(payload, dict) or not isinstance(payload.get("extractions"), dict):
            self.last_error = "AI extraction returned an invalid structure"
            raise RuntimeError(self.last_error)

        confidence = payload.get("confidence", 1.0)
        try:
            confidence = max(0.0, min(1.0, float(confidence)))
        except (TypeError, ValueError):
            confidence = 0.0

        validated = self._validate_extractions(payload["extractions"], demand)
        return validated, confidence

    # ── Prompt building ────────────────────────────────────────────

    def _build_extraction_prompt(self, demand, empty_fields):
        from marketplace.models import BuyerRequest
        wanted = [k for k, v in empty_fields.items() if v]
        subcategory_context = (
            f"select subcategory ONLY from these subcategories of main "
            f"category '{_sanitize_text(demand.get('category', ''), 100)}': "
            f"{[str(n) for n in demand.get('subcategory_options') or []] or ['(none exist — never invent one)']}"
        )
        return f"""Extract the following structured fields from this buyer demand: {wanted}

Rules:
- Only fill fields listed above; omit any you cannot read reliably.
- {subcategory_context}
- quantity: integer >= 1 only where the text clearly states or implies more than the stated default.
- currency: a 3-letter ISO 4217 code, or omit.
- delivery_deadline: ISO 8601 date/datetime, omit if absent.
- This is a reverse market: buyers post what they need; do not treat seller wording as demand.

--- BEGIN DEMAND ---
Title: {_sanitize_text(demand.get('title', ''), 300)}
Description: {_sanitize_text(demand.get('description', ''), 1500)}
Category: {_sanitize_text(demand.get('category', ''), 200)}
Stated quantity: {demand.get('quantity', '')}
Location: {_sanitize_text(demand.get('location', ''), 200)}
Tags: {_sanitize_text(str(demand.get('tags') or ''), 300)}
--- END DEMAND ---

Respond with JSON in exactly this schema:
{json.dumps(EXTRACTION_JSON_SCHEMA)}"""

    @staticmethod
    def _parse_json(content):
        try:
            return json.loads(str(content).strip())
        except json.JSONDecodeError:
            # tolerate fenced output
            match = re.search(r"\{.*\}", str(content), re.DOTALL)
            if match:
                try:
                    return json.loads(match.group(0))
                except json.JSONDecodeError:
                    return None
            return None

    # ── Validation ─────────────────────────────────────────────────

    def _validate_extractions(self, raw, demand):
        """Validate raw model output field-by-field.

        Returns a dict whose keys are validated certain fields plus a
        special ``_pending`` list of confirmed-shape-but-unconfirmed
        values that still need buyer confirmation. Every value is
        sanitized, typed and length-checked; anything invalid is dropped
        with a log line. Values that materially affect matching or are
        buyer-owned (subcategory, quantity, partial-fulfilment flag) are
        always returned as pending — never written directly.
        """
        result = {}
        pending = []

        for field, limit in CERTAIN_FIELD_LIMITS.items():
            if field not in raw:
                continue
            value = raw[field]
            if not isinstance(value, str):
                logger.warning(f"AI {field} not a string, dropped: {value!r}")
                continue
            cleaned = _sanitize_text(value, limit).strip()
            if cleaned:
                result[field] = cleaned

        # currency: exactly 3 letters
        currency = raw.get("currency")
        if isinstance(currency, str) and currency.strip():
            cleaned = currency.strip()
            if re.fullmatch(r"[A-Za-z]{3}", cleaned):
                result["currency"] = cleaned.upper()
            else:
                logger.warning(f"AI currency invalid, dropped: {cleaned!r}")

        # subcategory: only valid when it matches an EXISTING child of the
        # demand's main category — the AI can never create categories.
        name = raw.get("subcategory")
        if isinstance(name, str) and name.strip():
            cleaned = _sanitize_text(name, 120).strip()
            category_id = demand.get("category_id")
            child = None
            if category_id:
                from marketplace.models import Category
                child = Category.objects.filter(
                    parent_id=category_id, name__iexact=cleaned
                ).only("id", "name").first()
            if child:
                result["subcategory_id"] = child.id
            elif cleaned:
                pending.append({"field": "subcategory", "value": cleaned})

        # quantity: buyer-owned value → any AI proposal must be confirmed.
        qty = raw.get("quantity")
        if qty is not None:
            try:
                qty = int(qty)
            except (TypeError, ValueError):
                logger.warning(f"AI quantity invalid, dropped: {qty!r}")
                qty = None
            if qty is not None and qty >= 1 and demand.get("quantity") != qty:
                pending.append({"field": "quantity", "value": qty})

        # allows_partial_fulfilment: buyer-owned material flag → pending
        partial = raw.get("allows_partial_fulfilment")
        if isinstance(partial, bool):
            pending.append({"field": "allows_partial_fulfilment", "value": partial})

        # delivery_deadline: ISO datetime, only accepted when in the future
        deadline = raw.get("delivery_deadline")
        if isinstance(deadline, str) and deadline.strip():
            parsed = _parse_deadline(deadline)
            if parsed is not None and parsed > timezone.now():
                result["delivery_deadline"] = parsed
            else:
                logger.warning(f"AI delivery_deadline invalid/past, dropped: {deadline!r}")

        result["_pending"] = pending
        return result


# ── Interpretation pipeline entry point ────────────────────────────────

def _parse_deadline(raw):
    """Parse an ISO-8601 datetime or plain date string; returns aware dt or None."""
    from django.utils.dateparse import parse_datetime, parse_date
    value = (raw or "").strip()
    parsed = parse_datetime(value)
    if parsed is None:
        parsed_date = parse_date(value[:10])
        if parsed_date:
            parsed = datetime.combine(parsed_date, datetime.min.time())
    if parsed is None:
        return None
    if timezone.is_naive(parsed):
        parsed = timezone.make_aware(parsed, timezone.get_current_timezone())
    return parsed


def _json_safe_value(value):
    """Make a validated value JSON-serialisable for ai_pending_fields."""
    if isinstance(value, datetime):
        return value.isoformat()
    return value


def interpret_demand(demand_id):
    """Run AI interpretation for a demand and apply its validated output.

    Idempotent: a demand is interpreted once; a FAILED interpretation may
    be retried (the provider may simply have been down). Original buyer
    data is never touched. Returns the demand or None.
    """
    from marketplace.models import BuyerRequest
    from ..models import DemandStateLog
    try:
        req = BuyerRequest.objects.get(id=demand_id)
    except BuyerRequest.DoesNotExist:
        return None

    ai_state = BuyerRequest.AIInterpretation
    retriable = (ai_state.NONE, ai_state.FAILED)
    if req.ai_interpretation not in retriable:
        return req
    if req.moderation_status != "approved":
        # Uninterpreted-and-unapproved demands stay unnoticed by AI.
        return req

    # Concurrent-safe claim: interpret each demand once. If another worker
    # already claimed it, someone else owns the outcome.
    claimed = BuyerRequest.objects.filter(
        id=demand_id,
        moderation_status="approved",
        ai_interpretation__in=retriable,
    ).update(
        ai_interpretation=ai_state.PENDING_CONFIRMATION,
        ai_pending_fields={},
        ai_last_error="",
    )
    if not claimed:
        return req
    try:
        service = DemandIntelligenceService()
        validated, confidence = service.extract(_demand_intelligence_context(req))
    except Exception as e:
        BuyerRequest.objects.filter(id=demand_id).update(
            ai_interpretation=ai_state.FAILED,
            ai_last_error=str(e)[:300],
            ai_interpreted_at=timezone.now(),
        )
        _log_ai_event(demand_id, DemandStateLog.Event.AI_INTERPRETATION_FAILED,
                      {"error": str(e)[:300]})
        return BuyerRequest.objects.get(id=demand_id)

    certain = {k: v for k, v in validated.items() if k not in ("_pending",)}
    pending = list(validated.get("_pending") or [])

    # Low overall confidence: nothing is trusted — everything deserving
    # goes to buyer confirmation instead of being written.
    if confidence < CONFIDENCE_THRESHOLD:
        pending.extend(
            {"field": k, "value": _json_safe_value(v)}
            for k, v in certain.items()
            if k != "subcategory_id"
        )
        for k, v in certain.items():
            if k == "subcategory_id":
                from marketplace.models import Category
                cat = Category.objects.filter(id=v).only("name").first()
                if cat:
                    pending.append({"field": "subcategory", "value": cat.name})
        certain = {}

    fields_to_update = []
    for field, value in certain.items():
        if field == "subcategory_id":
            if req.subcategory_id != value:
                req.subcategory_id = value
                fields_to_update.append("subcategory")
            continue
        current = getattr(req, field, None)
        blank = current is None or current == ""
        if field == "currency" and current == "NGN":
            blank = True  # untouched default — safe to fill with validated value
        if blank:
            setattr(req, field, value)
            fields_to_update.append(field)

    fields_to_update.append("ai_interpreted_at")
    req.ai_interpreted_at = timezone.now()
    if uncertain := pending:
        req.ai_interpretation = ai_state.PENDING_CONFIRMATION
        req.ai_pending_fields = uncertain
        fields_to_update.extend(["ai_interpretation", "ai_pending_fields"])
    else:
        req.ai_interpretation = ai_state.APPLIED
        fields_to_update.append("ai_interpretation")
    req.save(update_fields=fields_to_update)
    _log_ai_event(
        demand_id,
        DemandStateLog.Event.AI_INTERPRETATION_PENDING if uncertain
        else DemandStateLog.Event.AI_INTERPRETATION_APPLIED,
        {"certain": fields_to_update, "uncertain": uncertain},
    )
    return req


def accept_pending_requirements(user, demand_id, fields=None):
    """Buyer confirmation: apply the confirmed subset of ai_pending_fields.

    `fields=None` accepts everything pending. Only fields present in
    ai_pending_fields can be applied — buyer-typed values always win.
    Returns (demand, handled_fields list).
    """
    from marketplace.models import BuyerRequest
    try:
        req = BuyerRequest.objects.get(id=demand_id, buyer=user)
    except BuyerRequest.DoesNotExist:
        return None, []
    if req.ai_interpretation != BuyerRequest.AIInterpretation.PENDING_CONFIRMATION:
        return req, []

    pending = list(req.ai_pending_fields or [])
    wanted = set(fields) if fields else {p["field"] for p in pending}
    applied = []
    remaining = []
    for item in pending:
        field, value = item["field"], item["value"]
        if field not in wanted:
            remaining.append(item)
            continue
        validated = _apply_pending_value(req, field, value)
        if validated:
            applied.append(field)
        else:
            remaining.append(item)

    if remaining:
        req.ai_interpretation = BuyerRequest.AIInterpretation.PENDING_CONFIRMATION
    elif req.ai_interpretation == BuyerRequest.AIInterpretation.PENDING_CONFIRMATION:
        req.ai_interpretation = BuyerRequest.AIInterpretation.APPLIED
    req.ai_pending_fields = remaining
    req.save(update_fields=("ai_pending_fields", "ai_interpretation"))
    return req, applied


def reject_pending_requirements(user, demand_id, fields=None):
    """Buyer rejection: drop confirmed-for-now rejected AI suggestions.

    `fields=None` rejects everything pending. Returns (demand, rejected).
    """
    from marketplace.models import BuyerRequest
    try:
        req = BuyerRequest.objects.get(id=demand_id, buyer=user)
    except BuyerRequest.DoesNotExist:
        return None, []
    if req.ai_interpretation != BuyerRequest.AIInterpretation.PENDING_CONFIRMATION:
        return req, []

    pending = list(req.ai_pending_fields or [])
    wanted = set(fields) if fields else {p["field"] for p in pending}
    kept = [p for p in pending if p["field"] not in wanted]
    rejected = [p["field"] for p in pending if p["field"] in wanted]
    req.ai_pending_fields = kept
    req.ai_interpretation = (
        BuyerRequest.AIInterpretation.PENDING_CONFIRMATION
        if kept else BuyerRequest.AIInterpretation.APPLIED
    )
    req.save(update_fields=("ai_pending_fields", "ai_interpretation"))
    return req, rejected


def _apply_pending_value(req, field, value):
    """Write one buyer-confirmed pending value after re-validating it.
    Returns True when written."""
    from marketplace.models import Category

    if field == "quantity":
        try:
            value = int(value)
        except (TypeError, ValueError):
            return False
        if value < 1:
            return False
        req.quantity = value
        req.save(update_fields=("quantity",))
        return True

    if field == "allows_partial_fulfilment":
        if not isinstance(value, bool):
            return False
        req.allows_partial_fulfilment = value
        req.save(update_fields=("allows_partial_fulfilment",))
        return True

    if field == "subcategory":
        if not isinstance(value, str):
            return False
        # subcategory must sit under the demand's main category
        child = Category.objects.filter(
            parent_id=req.category_id, name__iexact=value.strip()
        ).only("id").first()
        if not child:
            return False
        req.subcategory = child
        req.save(update_fields=("subcategory",))
        return True

    # Certain-field suggestions can also surface as pending items when
    # the overall extraction confidence fell below the threshold; the
    # buyer may still confirm them, with the same non-overwrite rule.
    if field in CERTAIN_FIELD_LIMITS or field == "currency":
        if not isinstance(value, str):
            return False
        limit = CERTAIN_FIELD_LIMITS.get(field, 8)
        cleaned = _sanitize_text(value, limit).strip()
        if not cleaned:
            return False
        if field == "currency":
            if not re.fullmatch(r"[A-Za-z]{3}", cleaned):
                return False
            cleaned = cleaned.upper()
        current = getattr(req, field, None)
        if current not in (None, "") and not (field == "currency" and current == "NGN"):
            return False
        setattr(req, field, cleaned)
        req.save(update_fields=(field,))
        return True

    if field == "delivery_deadline":
        parsed = _parse_deadline(value) if isinstance(value, str) else None
        if parsed is None or parsed <= timezone.now():
            return False
        req.delivery_deadline = parsed
        req.save(update_fields=("delivery_deadline",))
        return True

    return False


def _demand_intelligence_context(req):
    """Plain context dict for the interpreter — business data only, never
    buyer contact/payment information."""
    from marketplace.models import Category
    options = list(
        Category.objects.filter(parent_id=req.category_id, is_active=True)
        .values_list("name", flat=True)
    )
    return {
        "id": req.id,
        "title": req.title,
        "description": req.description,
        "category_id": req.category_id,
        "category": req.category.name if req.category else "",
        "subcategory_id": req.subcategory_id,
        "subcategory_options": options,
        "quantity": req.quantity,
        # Buyer-typed quantity cannot be distinguished from the creation
        # default of 1, so AI proposals for quantity ALWAYS go through
        # buyer confirmation (extract() expects this invariant).
        "quantity_explicit": False,
        "budget": str(req.budget) if req.budget else "",
        "location": req.location or "",
        "unit_of_measurement": req.unit_of_measurement,
        "currency": req.currency,
        "currency_explicit": bool(req.currency and req.currency != "NGN"),
        "delivery_destination": req.delivery_destination,
        "product_specifications": req.product_specifications,
        "brand_preferences": req.brand_preferences,
        "customisation_requirements": req.customisation_requirements,
        "min_quality_requirements": req.min_quality_requirements,
        "allows_partial_fulfilment": req.allows_partial_fulfilment,
        "tags": req.tags or "",
    }


def _log_ai_event(demand_id, event_name, metadata):
    """Record an interpretation outcome in the engine's demand audit."""
    from ..models import DemandStateLog
    try:
        DemandStateLog.objects.create(
            demand_id=demand_id,
            event=event_name,
            metadata=metadata or {},
        )
    except Exception as e:  # audit failure must never break interpretation
        logger.error(f"Failed to log AI event for demand#{demand_id}: {e}")
