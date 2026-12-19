"""Phase 4: deterministic seller eligibility engine.

All eligibility decisions are server-side. The semantic/AI scorer can
only ever rank sellers this module already passed — it can never widen
the candidate set, override a hard gate, or resurrect an ineligible
seller from a cached score or an old notification.

Rule sections mirror the phase spec:
  A. mandatory seller exclusions (account, admin flags, verification,
     optional subscription rule, mutual blocks, category authorisation,
     category availability, opt-out / availability status, capacity),
  B. demand eligibility (single source of truth: DemandMatchState must be
     MATCHING, plus the hard marketplace flags around it),
  C. category eligibility (candidate selection — see
     selectors.get_eligible_seller_ids),
  D. geographic eligibility (buyer-required delivery destination),
  E. capacity eligibility (declared per-category supply),
  F. budget eligibility (verified completed-order pricing + tolerance).

Nothing here guesses: where the seller has declared no data (e.g. no
delivery coverage at all), gate D cannot prove ineligibility and the
seller is not excluded on that dimension.
"""
import logging
from decimal import Decimal

from django.db.models import Q
from django.utils import timezone

from rest_framework.exceptions import PermissionDenied, ValidationError

logger = logging.getLogger(__name__)


def _user_model():
    from django.contrib.auth import get_user_model
    return get_user_model()


def _get_seller_subscription_model():
    from subscriptions.models import SellerSubscription
    return SellerSubscription


# ── B. Demand eligibility ──────────────────────────────────────────────

def is_demand_matchable(demand_data, state_status="auto"):
    """Deterministic gate for whether a demand may proceed in matching
    (scoring, wave dispatch).

    ``DemandMatchState.Status.MATCHING`` continues to be the engine's
    single definition of "actively looking for sellers" — this gate only
    adds the hard marketplace flags around it (approved moderation, not
    hidden/rejected/flagged, published, open). It never creates a second
    lifecycle definition.

    Returns (True, None) or (False, reason).
    """
    if not demand_data:
        return False, "demand_missing"

    if demand_data.get("status") != "open":
        return False, "demand_not_open"

    if not demand_data.get("is_public", True):
        return False, "demand_not_published"

    if demand_data.get("moderation_status") != "approved":
        return False, "demand_not_approved"

    if state_status == "auto":
        from ..models import DemandMatchState
        state_status = (
            DemandMatchState.objects.filter(demand_id=demand_data["id"])
            .values_list("status", flat=True).first()
        )
    if state_status != "matching":
        # negotiating / offer_accepted / completed / cancelled etc. are
        # all non-matching states: the demand is no longer looking for
        # sellers (also covers the escrow/order-completion paths).
        return False, f"demand_state_{state_status or 'unknown'}"

    reason = _get_buyer_blocked_reason(demand_data.get("buyer_id"))
    if reason:
        return False, reason
    return True, None


def _get_buyer_blocked_reason(buyer_id):
    """Buyer account/admin hygiene for demand-side eligibility."""
    if not buyer_id:
        return "buyer_missing"
    User = _user_model()
    row = User.objects.filter(id=buyer_id).only(
        "is_active", "account_status", "suspended_until").first()
    if row is None:
        return "buyer_missing"
    if not row.is_active:
        return "buyer_deactivated"
    if row.account_status == User.AccountStatus.BANNED:
        return "buyer_banned"
    if row.account_status == User.AccountStatus.SUSPENDED:
        return "buyer_suspended"
    from ..models import BuyerMatchingStatus
    if BuyerMatchingStatus.objects.filter(
            buyer_id=buyer_id, whitelisted=False,
    ).filter(Q(banned=True) | Q(suspended=True) | Q(under_investigation=True)).exists():
        return "buyer_admin_blocked"
    return None


# ── A. Mandatory seller exclusions ─────────────────────────────────────

def _account_ineligible_reasons(seller_ids):
    """{seller_id: reason} for account-level mandatory flags."""
    User = _user_model()
    out = {}
    now = timezone.now()
    rows = User.objects.filter(id__in=seller_ids, is_seller=True).only(
        "id", "is_active", "account_status", "suspended_until")
    for row in rows:
        if not row.is_active:
            out[row.id] = "seller_deactivated"
        elif row.account_status == User.AccountStatus.BANNED:
            out[row.id] = "seller_banned"
        elif row.account_status == User.AccountStatus.SUSPENDED and (
                row.suspended_until is None or row.suspended_until > now):
            # A past suspended_until self-cleared (see accounts
            # serializers) and no longer suspends the account.
            out[row.id] = "seller_suspended"
    return out


def category_blocked_for(seller_matching_status, category_id):
    """Is the seller administratively blocked in this category?"""
    if seller_matching_status is None or not category_id:
        return False
    return seller_matching_status.blocked_categories.filter(
        id=category_id).exists()


def get_mandatory_ineligible_seller_ids(seller_ids, demand_data, config=None):
    """Account / admin-flag / authorised-category / mutual-block gates.

    These always take precedence over anything else (scores, weights,
    cached matches). Returns {seller_id: reason}.
    """
    if not seller_ids:
        return {}

    reasons = _account_ineligible_reasons(seller_ids)
    category_id = (demand_data or {}).get("category_id")

    # The category itself removed/disabled/unavailable → nobody matches.
    if category_id:
        from marketplace.models import Category
        cat = Category.objects.filter(id=category_id).only("is_active").first()
        if cat is None or not cat.is_active:
            return {sid: "category_unavailable" for sid in seller_ids}

    # Admin flags: banned, suspended, under investigation — unless the
    # seller is whitelisted by the same admin surface.
    from ..models import SellerMatchingStatus
    for sid in SellerMatchingStatus.objects.filter(
            Q(banned=True) | Q(suspended=True) | Q(under_investigation=True),
            whitelisted=False,
            seller_id__in=seller_ids,
    ).values_list("seller_id", flat=True):
        reasons.setdefault(sid, "admin_flagged")

    # Per-category authorisation: an admin-blocked seller is not
    # authorised in this category (a whitelist does not restore offers
    # authorisation — it only exempts the account-level flags above).
    if category_id:
        for sid in SellerMatchingStatus.objects.filter(
                blocked_categories=category_id, seller_id__in=seller_ids,
        ).values_list("seller_id", flat=True):
            reasons[sid] = "category_not_authorised"

    # Subscription rule (existing SellerSubscription.Status semantics),
    # only when the platform switch is enabled.
    if config and config.get("require_active_subscription"):
        active = set(
            _get_seller_subscription_model().objects.filter(
                seller_id__in=seller_ids,
                status="active",
                end_date__gt=timezone.now(),
            ).values_list("seller_id", flat=True)
        )
        for sid in seller_ids:
            if sid not in active:
                reasons[sid] = "no_active_subscription"

    # ── Phase 10 (D): admin-configured supplier eligibility controls ────
    # Identity verification (kept as a HARD gate — it is mandatory in the
    # candidate selection too, this re-verifies at dispatch time).
    if config and config.get("require_identity_verified"):
        unverified = set(
            _user_model().objects.filter(
                id__in=seller_ids, is_seller=True, is_verified=False,
            ).values_list("id", flat=True)
        )
        for sid in unverified:
            reasons.setdefault(sid, "not_verified")

    # Minimum trust score floor (score settings can never re-admit a
    # seller excluded by an admin flag above — this only excludes).
    if config:
        min_trust = float(config.get("min_trust_score") or 0)
        if min_trust > 0:
            from ..models import SellerTrustScore
            below = set(
                SellerTrustScore.objects.filter(
                    seller_id__in=seller_ids, trust_score__lt=min_trust,
                ).values_list("seller_id", flat=True)
            )
            for sid in seller_ids:
                if sid in below:
                    reasons.setdefault(sid, "below_min_trust")

    # Platform-level geographic restriction: the seller's declared
    # delivery scope must cover at least one allowed region (or
    # nationwide). Empty setting = no restriction.
    if config and (config.get("restricted_regions") or "").strip():
        allowed = {
            p.strip().lower()
            for p in config["restricted_regions"].split(",") if p.strip()
        }
        from accounts.models import SellerProfile
        for profile in SellerProfile.objects.filter(
                user_id__in=seller_ids).only(
                "user_id", "supports_nationwide", "delivery_coverage",
                "states_served", "cities_served", "location"):
            if _seller_covers_regions(profile, allowed):
                continue
            reasons.setdefault(profile.user_id, "outside_allowed_regions")

    # Phase 10 (I): administrators can exclude a specific seller from a
    # specific demand. That row is a hard exclusion — no score or
    # previously scheduled notification can resurrect the seller.
    demand_id = (demand_data or {}).get("id")
    if demand_id:
        from ..models import DemandSellerExclusion
        excluded = set(
            DemandSellerExclusion.objects.filter(
                demand_id=demand_id, seller_id__in=seller_ids,
            ).values_list("seller_id", flat=True)
        )
        for sid in excluded:
            reasons[sid] = "admin_excluded"

    # Mutual blocks between buyer and seller (either direction).
    buyer_id = (demand_data or {}).get("buyer_id")
    if buyer_id:
        from accounts.models import UserBlock
        blocked_by_buyer = set(UserBlock.objects.filter(
            blocker_id=buyer_id, blocked_id__in=seller_ids,
        ).values_list("blocked_id", flat=True))
        blocked_the_buyer = set(UserBlock.objects.filter(
            blocked_id=buyer_id, blocker_id__in=seller_ids,
        ).values_list("blocker_id", flat=True))
        for sid in blocked_by_buyer | blocked_the_buyer:
            reasons[sid] = "user_block"

    return reasons


# ── D. Geographic eligibility ──────────────────────────────────────────

def _delivery_target(demand_data):
    """Where the buyer requires delivery (destination, else location)."""
    target = (demand_data.get("delivery_destination") or "").strip()
    if not target:
        target = (demand_data.get("location") or "").strip()
    return target


def _seller_covers_destination(profile, destination):
    """True when the seller's DECLARED delivery scope covers destination.

    A seller with NO declared scope at all cannot be proven unable to
    deliver, so this never excludes them (no guessing).
    """
    if profile.supports_nationwide:
        return True
    coverage = {p.strip().lower()
                for p in (profile.delivery_coverage or "").split(",")
                if p.strip()}
    if "nationwide" in coverage:
        return True
    served = {s.strip().lower()
              for s in (profile.states_served or "").split(",") if s.strip()}
    served |= {c.strip().lower()
               for c in (profile.cities_served or "").split(",") if c.strip()}
    if not served:
        return True
    if destination.lower() in served:
        return True
    tokens = [t.strip().lower() for t in destination.split(",") if t.strip()]
    for token in tokens:
        if token in served:
            return True
    dest = destination.lower()
    for entry in served:
        if len(entry) >= 4 and (entry in dest or dest in entry):
            return True
    return False


def _seller_covers_regions(profile, allowed_regions):
    """True when the seller's DECLARED scope covers any allowed region.

    Same no-guessing convention as _seller_covers_destination: a seller
    with no declared scope at all cannot be proven outside (used only
    for the platform restriction gate).
    """
    if profile.supports_nationwide:
        return True
    coverage = {p.strip().lower()
                for p in (profile.delivery_coverage or "").split(",")
                if p.strip()}
    covered = coverage
    covered |= {s.strip().lower()
                for s in (profile.states_served or "").split(",") if s.strip()}
    covered |= {c.strip().lower()
                for c in (profile.cities_served or "").split(",") if c.strip()}
    location = (profile.location or "").strip().lower()
    if location:
        covered.add(location)
    if not covered:
        return True  # cannot prove the seller is excluded — stays in
    for region in allowed_regions:
        if region in covered:
            return True
        for entry in covered:
            if len(entry) >= 4 and (entry in region or region in entry):
                return True
    return False


def get_geo_ineligible_seller_ids(seller_ids, demand_data):
    """{seller_id: reason} for sellers that affirmatively cannot deliver
    to the buyer-required destination (D)."""
    destination = _delivery_target(demand_data or {})
    if not seller_ids or not destination:
        return {}

    from accounts.models import SellerProfile
    out = {}
    for profile in SellerProfile.objects.filter(user_id__in=seller_ids).only(
            "user_id", "supports_nationwide", "delivery_coverage",
            "states_served", "cities_served"):
        if not _seller_covers_destination(profile, destination):
            out[profile.user_id] = "no_delivery_coverage"
    return out


# ── F. Budget eligibility ──────────────────────────────────────────────

def get_budget_ineligible_seller_ids(seller_ids, demand_data, config=None):
    """{seller_id: reason} — grossly over-budget sellers (F).

    Uses verified pricing only (median unit price of COMPLETED orders in
    the demand's category — see get_seller_historical_pricing). A seller
    without pricing history is never excluded: unknown current pricing
    cannot disqualify.
    """
    budget = Decimal(str((demand_data or {}).get("budget") or 0))
    if not seller_ids or budget <= 0:
        return {}
    if config is None:
        from ..selectors import get_matching_config
        config = get_matching_config()
    tolerance = float(config.get("budget_tolerance_percent", 10))
    unit_allowance = float(budget) * (1 + tolerance / 100.0)
    qty = demand_data.get("quantity") or 1
    try:
        unit_allowance = unit_allowance / max(int(qty), 1)
    except (TypeError, ValueError):
        pass

    from ..selectors import get_seller_historical_pricing
    category_id = (demand_data or {}).get("category_id")
    out = {}
    for sid in seller_ids:
        pricing = get_seller_historical_pricing(sid, category_id)
        if pricing.get("sample_size", 0) == 0:
            continue
        unit_price = pricing.get("median_unit_price")
        if unit_price and unit_price > unit_allowance:
            out[sid] = "over_budget"
    return out


# ── Combined view ──────────────────────────────────────────────────────

def get_ineligible_seller_ids(seller_ids, demand_data, config=None,
                              include_budget=True):
    """Run every deterministic exclusion for a candidate set.

    Returns {seller_id: combined_reason}. Composes:
      - get_mandatory_ineligible_seller_ids (A),
      - the shared Phase 2 intelligence gates (opt-out, availability,
        saturation, per-category capacity — E),
      - geographic gates (D),
      - budget gates (F).
    """
    if not seller_ids:
        return {}
    if config is None:
        from ..selectors import get_matching_config
        config = get_matching_config()

    reasons = dict(get_mandatory_ineligible_seller_ids(
        seller_ids, demand_data, config))

    outstanding = [sid for sid in seller_ids if sid not in reasons]
    if outstanding:
        from ..selectors import get_intelligence_blocked_seller_ids
        include_capacity = bool(config.get(
            "capacity_evaluation_enabled", True)) if config else True
        for sid in get_intelligence_blocked_seller_ids(
                outstanding, demand_data,
                include_capacity=include_capacity, config=config,
        ):
            reasons[sid] = "availability_or_capacity"

    outstanding = [sid for sid in seller_ids if sid not in reasons]
    if outstanding:
        for sid, reason in get_geo_ineligible_seller_ids(
                outstanding, demand_data).items():
            reasons[sid] = reason

    if include_budget:
        outstanding = [sid for sid in seller_ids if sid not in reasons]
        if outstanding:
            for sid, reason in get_budget_ineligible_seller_ids(
                    outstanding, demand_data, config).items():
                reasons[sid] = reason
    return reasons


# ── Offer-submission guard (acceptance criteria) ───────────────────────

def _offer_rejection_message(demand_data, reason):
    """Human-readable explanation for a blocked offer.

    ``is_demand_matchable`` returns stable machine reasons; sellers must
    not be told the generic "no longer accepting offers" when the real
    cause is that the demand is simply still awaiting moderation (which
    is indistinguishable from "closed" to the seller otherwise).
    """
    moderation_status = (demand_data or {}).get("moderation_status")
    if reason == "demand_missing":
        return "This request is no longer available."
    if reason == "demand_not_approved":
        return {
            "pending_review": (
                "This request is still awaiting review and is not "
                "accepting offers yet."),
            "revision_requested": (
                "This request is waiting for the buyer to make revisions "
                "and is not accepting offers yet."),
            "flagged": (
                "This request is under review and is not accepting "
                "offers right now."),
            "rejected": (
                "This request was not approved for the marketplace and "
                "is not accepting offers."),
        }.get(moderation_status,
               "This request has not been approved for the marketplace yet.")
    if reason == "demand_not_published":
        return "This request is private and is not accepting public offers."
    if reason == "demand_not_open":
        return "This request is closed and is no longer accepting offers."

    state = (reason or "").removeprefix("demand_state_")
    if reason and reason.startswith("demand_state_"):
        return {
            "draft": "This request is still being set up and is not "
                     "accepting offers yet.",
            "approved": "This request is being prepared for matching and "
                        "is not accepting offers yet.",
            "paused": "Matching for this request is currently paused and "
                      "is not accepting new offers.",
            "negotiating": "The buyer is already in active negotiation on "
                           "this request and is not accepting new offers.",
            "offer_accepted": "An offer has already been accepted on this "
                              "request, so it is no longer accepting offers.",
            "completed": "This request has already been fulfilled and is "
                         "closed.",
            "cancelled": "This request was cancelled by the buyer and is "
                         "no longer accepting offers.",
            "unknown": "This request is still being prepared and is not "
                       "accepting offers yet.",
        }.get(state, "This request is not accepting offers right now.")

    if reason and reason.startswith("buyer_"):
        return "This request cannot currently receive offers."
    return "This request is not accepting offers right now."


def _assert_seller_not_restricted(user, buyer_request, *, action):
    """Account/admin, category-authorisation and mutual-block gates.

    Shared by offer submission and buyer contact so both marketplace paths
    enforce the same exclusions. ``action`` completes the user-facing
    messages, e.g. "submit offers" or "message buyers".
    """
    from ..models import SellerMatchingStatus

    if _account_ineligible_reasons([user.id]).get(user.id):
        raise PermissionDenied(f"Your account cannot currently {action}.")

    admin = SellerMatchingStatus.objects.filter(seller_id=user.id).only(
        "suspended", "banned", "under_investigation",
        "whitelisted").first()
    if admin and not admin.whitelisted and (
            admin.banned or admin.suspended or admin.under_investigation):
        raise PermissionDenied(f"Your account cannot currently {action}.")

    # Per-category authorisation (always enforced, whitelist or not).
    if admin and category_blocked_for(admin, buyer_request.category_id):
        raise PermissionDenied(
            f"You are not authorised to {action} in this category.")

    # Mutual blocks.
    from accounts.models import UserBlock
    if UserBlock.objects.filter(
            Q(blocker_id=buyer_request.buyer_id, blocked_id=user.id)
            | Q(blocked_id=buyer_request.buyer_id, blocker_id=user.id)
    ).exists():
        raise PermissionDenied(f"You cannot {action} on this request.")


def _contact_rejection_message(demand_data, reason):
    """Human-readable reason for refusing to start a conversation."""
    if reason == "demand_missing":
        return "This request is no longer available."
    if reason == "demand_not_approved":
        moderation_status = (demand_data or {}).get("moderation_status")
        return {
            "pending_review": (
                "This request is still awaiting review and you cannot "
                "start a conversation about it yet."),
            "revision_requested": (
                "This request is waiting for the buyer to make revisions "
                "and you cannot start a conversation about it yet."),
            "flagged": (
                "This request is under review and you cannot start a "
                "conversation about it right now."),
            "rejected": (
                "This request was not approved for the marketplace and "
                "you cannot start a conversation about it."),
            "hidden": (
                "This request is hidden and you cannot start a "
                "conversation about it."),
        }.get(moderation_status,
              "This request has not been approved for the marketplace yet.")
    if reason == "demand_not_published":
        return "This request is private and you cannot start a conversation about it."
    if reason == "demand_not_open":
        return "This request is closed and you cannot start a conversation about it."
    if reason and reason.startswith("demand_state_"):
        return "This request is no longer accepting new conversations."
    if reason and reason.startswith("buyer_"):
        return "This buyer cannot receive messages right now."
    return "You cannot start a conversation about this request right now."


def assert_seller_can_start_conversation(user, buyer_request):
    """Server-side guard for starting a seller → buyer conversation.

    Mirrors the offer guard: the demand must still be visible and open, the
    seller must pass the mandatory account/admin gates, mutual blocks are
    refused and per-category authorisation is enforced. Raising here happens
    before the contact fee is charged.
    """
    from ..selectors import get_demand_data

    demand_data = get_demand_data(buyer_request.id)
    ok, reason = is_demand_matchable(demand_data)
    if not ok:
        raise ValidationError({
            "buyer_request": _contact_rejection_message(demand_data, reason)})

    _assert_seller_not_restricted(user, buyer_request, action="message buyers")


def assert_seller_can_offer(user, buyer_request):
    """Server-side guard for the marketplace offer endpoint.

    Enforces:
      - mandatory account/admin gates for the seller (an admin-banned,
        suspended, investigated or deactivated seller can never offer —
        old notifications and cached matches lose their power),
      - mutual user blocks (either direction),
      - per-category authorisation,
      - the demand is still matchable (B),
      - a seller holding a MATCHING notification for this demand is
        re-verified against the FULL eligibility engine at submission
        time, so a stale cached match cannot be used as an offering
        path once eligibility changed.

    Raises rest_framework.exceptions.ValidationError / PermissionDenied.
    Open-marketplace offering for sellers without matching notifications
    is intentionally preserved (that flow does not pass "through a
    matching opportunity").
    """
    from ..models import MatchNotificationLog
    from ..selectors import get_demand_data, get_matching_config

    demand_data = get_demand_data(buyer_request.id)
    config = get_matching_config()

    # The demand must still be accepting offers (B).
    ok, reason = is_demand_matchable(demand_data)
    if not ok:
        raise ValidationError({
            "buyer_request": _offer_rejection_message(demand_data, reason)})

    # Account / admin gates, category authorisation and mutual blocks.
    _assert_seller_not_restricted(user, buyer_request, action="submit offers")

    # Sellers who arrived through a matching notification are re-verified
    # against the full engine — an old notification is not a licence.
    notified = MatchNotificationLog.objects.filter(
        demand_id=buyer_request.id, seller_id=user.id).exists()
    if notified:
        ineligible = get_ineligible_seller_ids([user.id], demand_data, config)
        if user.id in ineligible:
            raise PermissionDenied(
                "Your offer opportunities from matching have ended for "
                "this request.")
