import logging

from django.db import transaction
from django.db.models.signals import post_save, pre_save
from django.dispatch import receiver

logger = logging.getLogger(__name__)


# ── Pre-save stashers (to detect field changes) ────────────────────────

def _stash_buyer_request(sender, instance, **kwargs):
    if not instance.pk:
        instance._old_moderation_status = None
        instance._old_status = None
        return
    try:
        from marketplace.models import BuyerRequest
        old = BuyerRequest.objects.get(pk=instance.pk)
        instance._old_moderation_status = old.moderation_status
        instance._old_status = old.status
    except BuyerRequest.DoesNotExist:
        instance._old_moderation_status = None
        instance._old_status = None


def _stash_offer(sender, instance, **kwargs):
    if not instance.pk:
        instance._old_offer_status = None
        return
    try:
        from marketplace.models import Offer
        old = Offer.objects.get(pk=instance.pk)
        instance._old_offer_status = old.status
    except Offer.DoesNotExist:
        instance._old_offer_status = None


def _stash_order(sender, instance, **kwargs):
    if not instance.pk:
        instance._old_order_status = None
        return
    try:
        from marketplace.models import Order
        old = Order.objects.get(pk=instance.pk)
        instance._old_order_status = old.status
    except Order.DoesNotExist:
        instance._old_order_status = None


# ── Auto-transition helpers ────────────────────────────────────────────

def _dispatch_matching(demand_id):
    """Dispatch matching (async via Celery or sync fallback)."""
    try:
        from celery import current_app
        eager = current_app.conf.task_always_eager
    except (ImportError, Exception):
        eager = True

    if eager:
        from .services.matcher import Matcher
        Matcher().run_for_demand(demand_id)
    else:
        from .tasks import run_matching_task
        run_matching_task.delay(demand_id)


def _dispatch_demand_event(event, demand_id, seller_ids=None):
    """Dispatch a demand notification event (Phase 9), async first.

    Falls back to a synchronous call when Celery runs eagerly (tests /
    dev) so behaviour and assertions stay consistent.
    """
    _run_on_commit(
        _dispatch_demand_event_after_commit,
        event,
        demand_id,
        seller_ids,
    )


def _dispatch_demand_event_after_commit(event, demand_id, seller_ids=None):
    from .tasks import dispatch_demand_event_task
    try:
        from celery import current_app
        eager = current_app.conf.task_always_eager
    except Exception:
        eager = True

    try:
        if eager:
            return dispatch_demand_event_task(event, demand_id, seller_ids)
        return dispatch_demand_event_task.delay(event, demand_id, seller_ids)
    except Exception:
        logger.exception(
            f"Failed dispatching demand event '{event}' for demand#{demand_id}")
        return None


def _run_interpretation(demand_id):
    """Run AI demand interpretation, then let matching proceed.

    Eager path runs inline (tests/dev) and returns False so the caller
    still dispatches matching synchronously. In async mode the
    interpretation and matching tasks are chained so matching always
    sees the freshly interpreted structured fields; returns True to tell
    the caller matching is already dispatched.

    Never raises: interpret_demand records failures on the demand row
    and deterministic matching continues regardless.
    """
    try:
        from celery import current_app
        eager = current_app.conf.task_always_eager
    except (ImportError, Exception):
        eager = True

    if eager:
        from .services.demand_intelligence import interpret_demand
        interpret_demand(demand_id)
        return False

    from celery import chain
    from .tasks import interpret_demand_task, run_matching_task
    chain(
        interpret_demand_task.si(demand_id),
        run_matching_task.si(demand_id),
    ).delay()
    return True


def _run_matching_pipeline(demand_id):
    """Interpret a demand, then run matching. Safe to call after commit."""
    if not _run_interpretation(demand_id):
        _dispatch_matching(demand_id)


def _run_on_commit(func, *args, **kwargs):
    """Defer a side effect until the surrounding transaction commits.

    AI interpretation and matching make external calls (DeepSeek HTTP) and
    write many rows. Running them inside the caller's write transaction kept
    the SQLite write lock for minutes, so concurrent requests failed with
    "database is locked". Deferring keeps that transaction short.

    Failures are logged and swallowed: committed data must not turn into a
    500 response just because a background side effect failed.
    """
    def _safe_run():
        try:
            func(*args, **kwargs)
        except Exception:
            logger.exception(
                "Post-commit side effect %r failed",
                getattr(func, "__name__", func),
            )

    transaction.on_commit(_safe_run)


# ── 1. Moderation approved: DRAFT → APPROVED → MATCHING ───────────────

def on_moderation_approved(sender, instance, **kwargs):
    """When moderation_status changes to APPROVED, transition DRAFT→APPROVED→MATCHING."""
    from marketplace.models import BuyerRequest
    if not isinstance(instance, BuyerRequest):
        return

    old = getattr(instance, "_old_moderation_status", None)
    new = instance.moderation_status
    if old == new:
        return
    if new != "approved":
        return

    from .selectors import transition_demand_state
    from .models import DemandMatchState

    state, err = transition_demand_state(
        instance.id, DemandMatchState.Status.APPROVED,
        reason="moderation_approved",
    )
    if err:
        logger.warning(f"Demand#{instance.id} moderation→APPROVED transition failed: {err}")
        return

    # Auto-advance APPROVED → MATCHING and kick off matching
    state, err = transition_demand_state(
        instance.id, DemandMatchState.Status.MATCHING,
        reason="auto_start",
    )
    if err:
        logger.warning(f"Demand#{instance.id} APPROVED→MATCHING transition failed: {err}")
        return

    _run_on_commit(_run_matching_pipeline, instance.id)


# ── 2. Offer accepted: NEGOTIATING → OFFER_ACCEPTED ──────────────────

def on_offer_accepted(sender, instance, **kwargs):
    """When an offer status changes to ACCEPTED, transition to OFFER_ACCEPTED."""
    from marketplace.models import Offer
    if not isinstance(instance, Offer):
        return

    old = getattr(instance, "_old_offer_status", None)
    new = instance.status
    if old == new:
        return
    if new != Offer.Status.ACCEPTED:
        return

    from .selectors import transition_demand_state
    from .models import DemandMatchState

    state = DemandMatchState.objects.filter(demand_id=instance.buyer_request_id).first()
    if state and state.status == DemandMatchState.Status.OFFER_ACCEPTED:
        return
    state, err = transition_demand_state(
        instance.buyer_request_id,
        DemandMatchState.Status.OFFER_ACCEPTED,
        reason="offer_accepted",
    )
    if err:
        logger.warning(f"Demand#{instance.buyer_request_id} → OFFER_ACCEPTED failed: {err}")


# ── 3. Offer withdrawn/rejected: NEGOTIATING → MATCHING (re-open) ─────

def on_offer_removed(sender, instance, **kwargs):
    """When an offer is rejected/withdrawn, re-open matching if a slot is free."""
    from marketplace.models import BuyerRequest, Offer
    if not isinstance(instance, Offer):
        return

    old = getattr(instance, "_old_offer_status", None)
    new = instance.status
    if old == new:
        return
    if new not in (Offer.Status.REJECTED, Offer.Status.WITHDRAWN):
        return

    if not instance.buyer_request_id:
        return

    from marketplace.rounds import (
        MAX_SELLERS_PER_ROUND,
        has_accepted_offer,
        pending_offer_count,
        rejected_seller_count,
    )

    buyer_request = BuyerRequest.objects.get(pk=instance.buyer_request_id)
    if has_accepted_offer(buyer_request):
        return
    if pending_offer_count(buyer_request) >= MAX_SELLERS_PER_ROUND:
        return
    if (
        rejected_seller_count(buyer_request) >= MAX_SELLERS_PER_ROUND
        and not buyer_request.offers.filter(
            marketplace_round=buyer_request.marketplace_round,
            status=Offer.Status.PENDING,
        ).exists()
    ):
        return

    from .selectors import transition_demand_state
    from .models import DemandMatchState

    state = DemandMatchState.objects.filter(demand_id=buyer_request.id).first()
    if state and state.status in (DemandMatchState.Status.NEGOTIATING, DemandMatchState.Status.PAUSED):
        state, err = transition_demand_state(
            buyer_request.id,
            DemandMatchState.Status.MATCHING,
            reason="seller_slot_reopened",
        )
        if err:
            logger.info(f"Demand#{buyer_request.id} → MATCHING skipped: {err}")
            return
        _run_on_commit(_dispatch_matching, buyer_request.id)


# ── 4. Order completed: OFFER_ACCEPTED → COMPLETED ────────────────────

def on_order_completed(sender, instance, **kwargs):
    """When an order is completed, transition to COMPLETED terminal state."""
    from marketplace.models import Order, OrderStatus
    if not isinstance(instance, Order):
        return

    old = getattr(instance, "_old_order_status", None)
    new = instance.status
    if old == new:
        return
    if new != OrderStatus.COMPLETED:
        return

    from marketplace.models import BuyerRequest
    from marketplace.rounds import maybe_complete_demand

    buyer_request_id = getattr(instance, "buyer_request_id", None) or (
        instance.offer.buyer_request_id if instance.offer else None
    )
    if not buyer_request_id:
        return

    buyer_request = BuyerRequest.objects.get(pk=buyer_request_id)
    maybe_complete_demand(buyer_request)


# ── 5. Buyer request cancelled: Any → CANCELLED ───────────────────────

def on_demand_cancelled(sender, instance, **kwargs):
    """When a buyer request is cancelled, transition to CANCELLED terminal state."""
    from marketplace.models import BuyerRequest
    if not isinstance(instance, BuyerRequest):
        return

    old = getattr(instance, "_old_status", None)
    new = instance.status
    if old == new:
        return
    if new != BuyerRequest.Status.CANCELLED:
        return

    from .selectors import transition_demand_state
    from .models import DemandMatchState, NotificationWave

    NotificationWave.objects.filter(
        demand_id=instance.id,
        status=NotificationWave.Status.PENDING,
    ).update(status=NotificationWave.Status.CANCELLED)

    state, err = transition_demand_state(
        instance.id,
        DemandMatchState.Status.CANCELLED,
        reason="buyer_cancelled",
    )
    if err:
        logger.warning(f"Demand#{instance.id} → CANCELLED failed: {err}")
        return

    # Phase 9: demand closed — buyer and already-notified sellers learn
    # the opportunity no longer accepts offers.
    _dispatch_demand_event("demand_closed", instance.id)


# ── Existing: Demand created (set DRAFT) ───────────────────────────────

def match_on_demand_created(sender, instance, created, **kwargs):
    """Set DRAFT state when a buyer request is created.

    If the demand is already OPEN with approved moderation,
    auto-advance DRAFT → APPROVED → MATCHING and dispatch matching.
    """
    if not created:
        return
    from marketplace.models import BuyerRequest
    if not isinstance(instance, BuyerRequest):
        return

    from .models import DemandMatchState
    DemandMatchState.objects.get_or_create(
        demand_id=instance.id,
        defaults={"status": DemandMatchState.Status.DRAFT},
    )

    # If the demand is already live, auto-start matching
    if instance.status == BuyerRequest.Status.OPEN and instance.moderation_status == "approved":
        from .selectors import transition_demand_state

        state, err = transition_demand_state(
            instance.id, DemandMatchState.Status.APPROVED,
            reason="auto_start_from_created",
        )
        if err:
            logger.warning(f"Demand#{instance.id} DRAFT→APPROVED auto failed: {err}")
            return

        state, err = transition_demand_state(
            instance.id, DemandMatchState.Status.MATCHING,
            reason="auto_start_from_created",
        )
        if err:
            logger.warning(f"Demand#{instance.id} APPROVED→MATCHING auto failed: {err}")
            return

        _run_on_commit(_run_matching_pipeline, instance.id)


# ── Existing: Offer received → pause matching ──────────────────────────

def pause_on_offer(sender, instance, created, **kwargs):
    """Pause matching when an offer is created (if in MATCHING state)."""
    if not created:
        return
    from marketplace.models import Offer
    if not isinstance(instance, Offer):
        return

    from .models import DemandMatchState
    from marketplace.rounds import MAX_SELLERS_PER_ROUND, pending_offer_count

    if pending_offer_count(instance.buyer_request) < MAX_SELLERS_PER_ROUND:
        return
    state = DemandMatchState.objects.filter(demand_id=instance.buyer_request_id).first()
    if state and state.status != DemandMatchState.Status.MATCHING:
        return

    from .tasks import pause_matching_task
    _run_on_commit(
        pause_matching_task.delay,
        instance.buyer_request_id,
        reason="offer_received",
    )


# ── Register signals ────────────────────────────────────────────────────

def connect_signals():
    """Register signals. Call from AppConfig.ready()."""
    from marketplace.models import BuyerRequest, Offer, Order

    # Pre-save stashers
    pre_save.connect(
        _stash_buyer_request, sender=BuyerRequest,
        dispatch_uid="matching_stash_buyer_request", weak=False,
    )
    pre_save.connect(
        _stash_offer, sender=Offer,
        dispatch_uid="matching_stash_offer", weak=False,
    )
    pre_save.connect(
        _stash_order, sender=Order,
        dispatch_uid="matching_stash_order", weak=False,
    )

    # Auto-transitions
    post_save.connect(
        on_moderation_approved, sender=BuyerRequest,
        dispatch_uid="matching_moderation_approved", weak=False,
    )
    post_save.connect(
        on_offer_accepted, sender=Offer,
        dispatch_uid="matching_offer_accepted", weak=False,
    )
    post_save.connect(
        on_offer_removed, sender=Offer,
        dispatch_uid="matching_offer_removed", weak=False,
    )
    post_save.connect(
        on_order_completed, sender=Order,
        dispatch_uid="matching_order_completed", weak=False,
    )
    post_save.connect(
        on_demand_cancelled, sender=BuyerRequest,
        dispatch_uid="matching_demand_cancelled", weak=False,
    )

    # Existing handlers
    post_save.connect(
        match_on_demand_created, sender=BuyerRequest,
        dispatch_uid="matching_engine_match_on_demand_created", weak=False,
    )
    post_save.connect(
        pause_on_offer, sender=Offer,
        dispatch_uid="matching_engine_pause_on_offer", weak=False,
    )

    logger.info("Matching engine signals registered")
