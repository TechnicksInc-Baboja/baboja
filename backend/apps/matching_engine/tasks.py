import logging

from .services.lock_service import matching_lock

logger = logging.getLogger(__name__)

try:
    from celery import shared_task
except ImportError:
    def shared_task(*args, **kwargs):
        def wrapper(fn):
            return fn
        return wrapper


# ── Core matching ───────────────────────────────────────────────────────

@shared_task(bind=True, max_retries=3, default_retry_delay=60)
def run_matching_task(self, demand_id):
    """Full matching cycle for a demand."""
    with matching_lock(f"demand:{demand_id}", timeout=300) as acquired:
        if not acquired:
            logger.info(f"Demand#{demand_id} matching already in progress — skipping")
            return {"demand_id": demand_id, "skipped": "locked"}

        from .services.matcher import Matcher
        engine = Matcher()
        try:
            scores = engine.run_for_demand(demand_id)
            logger.info(f"Matching demand#{demand_id}: {len(scores)} sellers scored")
            return {"demand_id": demand_id, "scored": len(scores)}
        except Exception as e:
            logger.error(f"Matching failed for demand#{demand_id}: {e}")
            if self.request.retries >= self.max_retries:
                # Phase 10 (F): final failure must be visible in the
                # admin monitoring surface, not only in worker logs.
                from .models import DemandMatchState, DemandStateLog
                DemandStateLog.objects.create(
                    demand_id=demand_id,
                    event=DemandStateLog.Event.MATCHING_FAILED,
                    metadata={"error": str(e)[:500]},
                )
                DemandMatchState.objects.filter(demand_id=demand_id).update(
                    last_run_at=None,
                )
            raise self.retry(exc=e)


# ── Demand intelligence ────────────────────────────────────────────────

@shared_task
def interpret_demand_task(demand_id):
    """AI-interpret a demand's structured requirements before matching.

    interpret_demand claims the row itself; the lock prevents two workers
    from extracting concurrently for the same demand.
    """
    with matching_lock(f"demand-interp:{demand_id}", timeout=300) as acquired:
        if not acquired:
            logger.info(f"Interpretation for demand#{demand_id} already in progress — skipping")
            return {"demand_id": demand_id, "skipped": "locked"}

        from .services.demand_intelligence import interpret_demand
        try:
            req = interpret_demand(demand_id)
            state = req.ai_interpretation if req else "missing"
            logger.info(f"Interpreted demand#{demand_id}: ai_interpretation={state}")
            return {"demand_id": demand_id, "ai_interpretation": state}
        except Exception as e:
            # interpret_demand records its own failure state; a crash here
            # must never hide the demand from deterministic matching.
            logger.error(f"Interpretation crashed for demand#{demand_id}: {e}")
            return {"demand_id": demand_id, "error": str(e)}


# ── Threshold expansion ─────────────────────────────────────────────────

@shared_task(bind=True, max_retries=2, default_retry_delay=120)
def expand_threshold_task(self):
    """Every 24h: for each active MATCHING demand with no offers,
    reduce threshold by 5%, re-run matching.
    """
    with matching_lock("expand-thresholds", timeout=600) as acquired:
        if not acquired:
            logger.info("Threshold expansion already in progress — skipping")
            return {"expanded": 0, "skipped": "locked"}

        from .models import DemandMatchState, MatchOfferTracking
        from .services.matcher import Matcher
        engine = Matcher()
        results = []

        states = DemandMatchState.objects.filter(
            status=DemandMatchState.Status.MATCHING,
        )
        for state in states:
            has_offers = MatchOfferTracking.objects.filter(
                demand_id=state.demand_id,
                offer_status=MatchOfferTracking.OfferStatus.SENT,
            ).exists()
            if has_offers:
                continue

            new_threshold = engine.expand_threshold(state.demand_id)
            scores = engine.run_for_demand(state.demand_id)
            results.append({
                "demand_id": state.demand_id,
                "new_threshold": new_threshold,
                "scored": len(scores),
            })
            # Phase 9: buyer is told the matching wave expanded (newly
            # eligible sellers will be notified by the scheduled waves).
            from .services.notification_events import notify_demand_event
            notify_demand_event("matching_wave_expanded", state.demand_id)

            # Phase 10 (C): reminder policy — optionally remind already
            # notified sellers after the response window without a
            # response. Deduplicated through NotificationDispatch; each
            # expansion counts as one episode, so "single" reminds once
            # and "repeated" reminds on every expansion.
            policy = engine.config.get("reminder_policy", "none")
            if policy != "none":
                from .models import DemandStateLog as _DSL
                expansions = _DSL.objects.filter(
                    demand_id=state.demand_id,
                    event=_DSL.Event.MATCHING_STARTED,
                    metadata__threshold_expanded=True,
                ).count()
                if policy == "single" and expansions > 1:
                    pass
                else:
                    notify_demand_event(
                        "opportunity_reminder", state.demand_id,
                        include_buyer=False,
                    )
            logger.info(f"Expanded threshold for demand#{state.demand_id} → {new_threshold}")

        return {"expanded": len(results), "details": results}


# ── Demand event dispatch (Phase 9) ───────────────────────────────────

@shared_task
def dispatch_demand_event_task(event, demand_id, seller_ids=None, extra=None):
    """Background dispatch for a demand notification event (Phase 9).

    Called from signals and admin views so notification composition
    never blocks the web request. notification_events.notify_demand_event
    deduplicates through NotificationDispatch, so retries of this task
    never send the same notification twice.
    """
    from .services.notification_events import notify_demand_event
    return notify_demand_event(event, demand_id, seller_ids=seller_ids,
                               extra=extra)


# ── Pause matching ──────────────────────────────────────────────────────

@shared_task
def pause_matching_task(demand_id, reason="offer_received"):
    """Pause matching when an offer arrives or demand enters NEGOTIATING."""
    with matching_lock(f"pause:{demand_id}", timeout=120) as acquired:
        if not acquired:
            logger.info(f"Pause for demand#{demand_id} already in progress — skipping")
            return {"demand_id": demand_id, "skipped": "locked"}

        from marketplace.models import BuyerRequest
        from marketplace.rounds import (
            MAX_SELLERS_PER_ROUND,
            has_accepted_offer,
            pending_offer_count,
        )
        from .models import (DemandMatchState, DemandStateLog, MatchNotificationLog,
                             NotificationWave)
        from .selectors import get_demand_data
        from .services.notification_events import notify_demand_event

        buyer_request = BuyerRequest.objects.filter(pk=demand_id).first()
        if (
            buyer_request is None
            or has_accepted_offer(buyer_request)
            or pending_offer_count(buyer_request) < MAX_SELLERS_PER_ROUND
        ):
            return {"demand_id": demand_id, "cancelled_waves": 0, "skipped": True}

        demand = get_demand_data(demand_id)

        state = DemandMatchState.objects.filter(demand_id=demand_id).first()
        if state is None or state.status != DemandMatchState.Status.MATCHING:
            logger.info(f"Demand#{demand_id} status={getattr(state, 'status', None)} — cannot transition to NEGOTIATING")
            return {"demand_id": demand_id, "cancelled_waves": 0, "skipped": True}

        try:
            state.transition_to(DemandMatchState.Status.NEGOTIATING, reason=reason)
        except ValueError as e:
            logger.warning(f"Demand#{demand_id} transition failed: {e}")
            return {"demand_id": demand_id, "cancelled_waves": 0, "error": str(e)}

        cancelled = NotificationWave.objects.filter(
            demand_id=demand_id,
            status=NotificationWave.Status.PENDING,
        ).update(status=NotificationWave.Status.CANCELLED)

        # Phase 9: buyer "offer received" + seller "negotiation started"
        # events, deduplicated so task retries never duplicate them, and
        # push-dispatched through the real device-token pipeline.
        notify_demand_event("offer_received", demand_id, include_buyer=True)
        notify_demand_event(
            "negotiation_started", demand_id, include_buyer=False,
            seller_ids=list(
                MatchNotificationLog.objects.filter(demand_id=demand_id)
                .values_list("seller_id", flat=True).distinct()
            ),
        )

        return {"demand_id": demand_id, "cancelled_waves": cancelled}


# ── Wave dispatch ───────────────────────────────────────────────────────

@shared_task(bind=True, max_retries=3, default_retry_delay=120)
def send_wave(self, wave_id):
    """Send a specific notification wave."""
    with matching_lock(f"wave:{wave_id}", timeout=300) as acquired:
        if not acquired:
            logger.info(f"Wave#{wave_id} already sending — skipping")
            return {"wave_id": wave_id, "skipped": "locked"}

        from .services.matcher import Matcher
        engine = Matcher()
        try:
            engine.send_wave(wave_id)
            logger.info(f"Wave#{wave_id} sent")
            return {"wave_id": wave_id}
        except Exception as e:
            logger.error(f"Wave#{wave_id} failed: {e}")
            raise self.retry(exc=e)


@shared_task
def send_pending_waves():
    """Send all waves past their scheduled time."""
    with matching_lock("pending-waves", timeout=300) as acquired:
        if not acquired:
            logger.info("Pending waves dispatch already in progress — skipping")
            return {"status": "skipped", "reason": "locked"}

        from .services.matcher import Matcher
        Matcher().send_pending_waves()
        return {"status": "ok"}


# ── Trust score maintenance ─────────────────────────────────────────────

@shared_task
def update_trust_scores():
    """Periodic trust score recalculation for all sellers."""
    with matching_lock("trust-scores", timeout=600) as acquired:
        if not acquired:
            logger.info("Trust score update already in progress — skipping")
            return {"computed": 0, "decayed": 0, "skipped": "locked"}

        from .services.trust_engine import TrustEngine
        from .models import ScoreRecord
        engine = TrustEngine()
        seller_ids = set(
            ScoreRecord.objects.values_list("seller_id", flat=True).distinct()
        )
        results = engine.compute_all_sellers(list(seller_ids))
        decayed = engine.decay_old_snapshots()
        return {"computed": len(results), "decayed": decayed}


# ── Continuous matching ─────────────────────────────────────────────

@shared_task
def continuous_matching_task():
    """Every 10 min: re-run matching for MATCHING demands that need attention.

    Targets demands that are in MATCHING state and either:
    - Have zero ScoreRecords (never matched before)
    - Haven't been re-run in ≥ 1 hour (last_run_at is null or older)
    """
    with matching_lock("continuous-matching", timeout=600) as acquired:
        if not acquired:
            logger.info("Continuous matching already in progress — skipping")
            return {"matched": 0, "skipped": "locked"}

        from django.utils import timezone
        from datetime import timedelta
        from .models import DemandMatchState, ScoreRecord
        from .services.matcher import Matcher
        from .selectors import get_matching_config

        config = get_matching_config()
        if not config.get("matching_enabled", True):
            logger.info("Matching disabled globally — skipping continuous matching")
            return {"matched": 0, "skipped": "disabled"}

        if config.get("matching_paused", False):
            logger.info("Matching paused globally — skipping continuous matching")
            return {"matched": 0, "skipped": "paused"}

        cutoff = timezone.now() - timedelta(hours=1)
        engine = Matcher()
        results = []

        states = DemandMatchState.objects.filter(
            status=DemandMatchState.Status.MATCHING,
        )

        for state in states:
            needs_rerun = False

            # Never matched: no ScoreRecords
            has_scores = ScoreRecord.objects.filter(demand_id=state.demand_id).exists()
            if not has_scores:
                needs_rerun = True

            # Stale: last_run_at is null or older than 1 hour
            if state.last_run_at is None or state.last_run_at < cutoff:
                needs_rerun = True

            if not needs_rerun:
                continue

            try:
                scores = engine.run_for_demand(state.demand_id)
                results.append({
                    "demand_id": state.demand_id,
                    "scored": len(scores),
                })
                logger.info(
                    f"Continuous match demand#{state.demand_id}: "
                    f"{len(scores)} sellers scored"
                )
            except Exception as e:
                logger.error(
                    f"Continuous match failed for demand#{state.demand_id}: {e}"
                )

        return {"matched": len(results), "details": results}


# ── Contact fee expiry notifications ─────────────────────────────────

@shared_task
def notify_contact_expiry_task():
    """Daily: notify buyers and sellers about expiring contact access."""
    from datetime import timedelta

    from django.db.models import F
    from django.utils import timezone

    from marketplace.models import Notification
    from transactions.models import (
        BuyerContactAccessGrant,
        SellerContactAccess,
        Transaction,
    )
    from transactions.utils import get_buyer_contact_access_expiry

    now = timezone.now()
    window_end = now + timedelta(hours=24)

    # 1. Expiring within 24h
    expiring = SellerContactAccess.objects.filter(
        expires_at__gt=now,
        expires_at__lte=window_end,
    ).select_related("seller").order_by("seller", "-expires_at")

    notified = set()
    for access in expiring:
        if access.seller_id in notified:
            continue
        notified.add(access.seller_id)

        has_renewed = SellerContactAccess.objects.filter(
            seller=access.seller, expires_at__gt=window_end
        ).exists()
        if has_renewed:
            continue

        if not Notification.objects.filter(
            recipient=access.seller,
            type=Notification.Type.CONTACT_FEE_EXPIRING,
            reference_id=access.id,
        ).exists():
            Notification.objects.create(
                recipient=access.seller,
                type=Notification.Type.CONTACT_FEE_EXPIRING,
                title="Contact Access Expiring Soon",
                message="Your buyer contact access expires in less than 24 hours. Renew now to continue contacting buyers.",
                reference_id=access.id,
            )

    # 2. Already expired (within the last 7 days)
    cutoff = now - timedelta(days=7)
    expired_sellers = set()
    expired_accesses = SellerContactAccess.objects.filter(
        expires_at__lt=now,
        expires_at__gte=cutoff,
    ).select_related("seller").order_by("seller", "-expires_at")

    for access in expired_accesses:
        if access.seller_id in expired_sellers:
            continue
        expired_sellers.add(access.seller_id)

        has_renewed = SellerContactAccess.objects.filter(
            seller=access.seller, expires_at__gt=now
        ).exists()
        if has_renewed:
            continue

        if not Notification.objects.filter(
            recipient=access.seller,
            type=Notification.Type.CONTACT_FEE_EXPIRED,
            reference_id=access.id,
        ).exists():
            Notification.objects.create(
                recipient=access.seller,
                type=Notification.Type.CONTACT_FEE_EXPIRED,
                title="Contact Access Expired",
                message="Your buyer contact access has expired. Renew now to continue messaging and submitting offers.",
                reference_id=access.id,
            )

    buyer_accesses = {}
    paid_accesses = Transaction.objects.filter(
        type=Transaction.Type.CONTACT_FEE_DEBIT,
        status=Transaction.Status.COMPLETED,
        reference__startswith="BUYER_CONTACT_FEE_",
        buyer_contact_access_expires_at__gte=cutoff,
        buyer_contact_access_expires_at__lte=window_end,
        contact_access_invalidated_at__isnull=True,
    ).filter(
        buyer_contact_access_expires_at__gt=F("created_at"),
    ).select_related("wallet__user").order_by(
        "wallet__user_id", "-buyer_contact_access_expires_at",
    )
    for payment in paid_accesses:
        buyer_accesses.setdefault(payment.wallet.user_id, {
            "buyer": payment.wallet.user,
            "accesses": [],
        })["accesses"].append((
            payment.buyer_contact_access_expires_at,
            payment.pk,
        ))

    granted_accesses = BuyerContactAccessGrant.objects.filter(
        expires_at__gte=cutoff,
        expires_at__lte=window_end,
        created_at__lte=now,
    ).filter(
        expires_at__gt=F("created_at"),
    ).select_related("buyer").order_by("buyer_id", "-expires_at")
    for access in granted_accesses:
        buyer_accesses.setdefault(access.buyer_id, {
            "buyer": access.buyer,
            "accesses": [],
        })["accesses"].append((access.expires_at, access.pk))

    expiring_buyers = set()
    expired_buyers = set()
    for buyer_id, data in buyer_accesses.items():
        data["accesses"].sort(reverse=True)
        buyer = data["buyer"]
        active_expiry = get_buyer_contact_access_expiry(buyer)
        if active_expiry is not None:
            if active_expiry > window_end:
                continue
            matching_access = next(
                (
                    (expiry, access_id)
                    for expiry, access_id in data["accesses"]
                    if expiry == active_expiry
                ),
                None,
            )
            if matching_access is None:
                continue
            expiry, access_id = matching_access
            if expiry > now:
                if not Notification.objects.filter(
                    recipient=buyer,
                    type=Notification.Type.CONTACT_FEE_EXPIRING,
                    reference_id=access_id,
                ).exists():
                    Notification.objects.create(
                        recipient=buyer,
                        type=Notification.Type.CONTACT_FEE_EXPIRING,
                        title="Contact Access Expiring Soon",
                        message="Your contact access expires in less than 24 hours. Renew to continue messaging and calling.",
                        reference_id=access_id,
                    )
                    expiring_buyers.add(buyer_id)
                continue

        expired_access = next(
            (
                (expiry, access_id)
                for expiry, access_id in data["accesses"]
                if cutoff <= expiry <= now
            ),
            None,
        )
        if expired_access is None:
            continue
        _, access_id = expired_access
        if not Notification.objects.filter(
            recipient=buyer,
            type=Notification.Type.CONTACT_FEE_EXPIRED,
            reference_id=access_id,
        ).exists():
            Notification.objects.create(
                recipient=buyer,
                type=Notification.Type.CONTACT_FEE_EXPIRED,
                title="Contact Access Expired",
                message="Your contact access has expired. Renew to continue messaging and calling.",
                reference_id=access_id,
            )
            expired_buyers.add(buyer_id)

    return {
        "expiring_notified": len(notified) + len(expiring_buyers),
        "expired_notified": len(expired_sellers) + len(expired_buyers),
    }


# ── Opportunity expiring notifications (Phase 9) ──────────────────────

@shared_task
def notify_expiring_opportunities_task(window_hours=24):
    """Periodic: alert buyer + notified sellers as an opportunity nears
    its expiration (delivery deadline within ``window_hours``).

    Deduplication via NotificationDispatch means the task can safely run
    on any schedule (or be repeated) without duplicates.
    """
    with matching_lock("expiring-opportunities", timeout=600) as acquired:
        if not acquired:
            logger.info("Expiring-opportunity dispatch already in progress — skipping")
            return {"skipped": "locked"}

        from datetime import timedelta

        from django.utils import timezone

        from marketplace.models import BuyerRequest

        from .models import DemandMatchState
        from .services.notification_events import (expiration_line,
                                                   notify_demand_event)

        now = timezone.now()
        window_end = now + timedelta(hours=window_hours)

        demands = BuyerRequest.objects.filter(
            delivery_deadline__gt=now,
            delivery_deadline__lte=window_end,
            status=BuyerRequest.Status.OPEN,
            moderation_status=BuyerRequest.ModerationStatus.APPROVED,
        ).only("id", "delivery_deadline")

        matching_ids = set(
            DemandMatchState.objects.filter(
                demand_id__in=[d.id for d in demands],
                status=DemandMatchState.Status.MATCHING,
            ).values_list("demand_id", flat=True)
        )

        notified_buyers = 0
        notified_sellers = 0
        for demand in demands:
            if demand.id not in matching_ids:
                continue
            result = notify_demand_event(
                "opportunity_expiring", demand.id,
                extra={"expires_at": expiration_line({
                    "delivery_deadline": demand.delivery_deadline.isoformat(),
                })},
            )
            if result.get("buyer") and result["buyer"] != {"skipped": "already_dispatched"}:
                notified_buyers += 1
            for s in result.get("sellers", []):
                if s.get("results") != {"skipped": "already_dispatched"}:
                    notified_sellers += 1

        return {
            "demands_window": len(matching_ids),
            "buyers_notified": notified_buyers,
            "sellers_notified": notified_sellers,
        }


# ── Administrative-restriction cancellation (Phase 9) ─────────────────

@shared_task
def notify_admin_restriction_task(seller_id, action):
    """Tell a seller their open match opportunities were cancelled.

    Fired when an administrator activates a matching restriction
    (suspend / ban) on the seller: every demand they were matched on and
    that is still actively matching now excludes them, so those
    opportunities are cancelled for them.
    """
    from .models import DemandMatchState, MatchNotificationLog
    from .services.notification_events import notify_demand_event

    if action not in ("suspend", "ban"):
        return {"seller_id": seller_id, "notified": 0}

    reason = ("an administrative restriction (suspension)" if action == "suspend"
              else "an administrative restriction (account ban)")

    active_states = DemandMatchState.objects.filter(
        status__in=(
            DemandMatchState.Status.MATCHING,
            DemandMatchState.Status.NEGOTIATING,
        ),
    ).values_list("demand_id", flat=True)

    demand_ids = list(
        MatchNotificationLog.objects.filter(
            seller_id=seller_id,
            demand_id__in=active_states,
        ).values_list("demand_id", flat=True).distinct()
    )

    notified = 0
    for demand_id in demand_ids:
        result = notify_demand_event(
            "opportunity_cancelled_admin", demand_id,
            include_buyer=False,
            seller_ids=[seller_id],
            extra={"reason": reason},
        )
        for s in result.get("sellers", []):
            if s.get("results") != {"skipped": "already_dispatched"}:
                notified += 1

    return {"seller_id": seller_id, "action": action, "notified": notified}


# ── Safe embedding regeneration (Phase 10 E) ──────────────────────────

@shared_task(bind=True, max_retries=2, default_retry_delay=120)
def regenerate_embeddings_task(self):
    """Safe, idempotent embedding regeneration (admin-triggered).

    Embeddings are produced on the fly per run by AIClient, so
    "regeneration" means re-opening the encoder under the configured
    model and re-running the full matching pipeline for every demand
    that is currently MATCHING. Nothing else reads or writes provider
    secrets, and the whole loop is guarded by the advisory lock so an
    interrupted run can simply be triggered again.
    """
    with matching_lock("regenerate-embeddings", timeout=1800) as acquired:
        if not acquired:
            logger.info("Embedding regeneration already in progress — skipping")
            return {"skipped": "locked"}

        from .models import DemandMatchState
        from .services.matcher import Matcher

        config_run = None
        engine = Matcher()
        config_run = engine.config
        if not config_run.get("enable_ai_matching", True) or \
                not config_run.get("semantic_matching_enabled", True):
            return {"skipped": "semantic_matching_disabled"}

        state_ids = list(
            DemandMatchState.objects.filter(
                status=DemandMatchState.Status.MATCHING,
            ).values_list("demand_id", flat=True)
        )
        re_embedded = 0
        failed = []
        for demand_id in state_ids:
            with matching_lock(f"demand:{demand_id}", timeout=300) as ok:
                if not ok:
                    failed.append({"demand_id": demand_id, "error": "locked"})
                    continue
            run_engine = Matcher()  # fresh encoder under current config
            try:
                run_engine.run_for_demand(demand_id)
                re_embedded += 1
            except Exception as e:
                logger.error(f"Embedding regeneration demand#{demand_id}: {e}")
                failed.append({"demand_id": demand_id, "error": str(e)[:200]})
        return {"re_embedded": re_embedded, "failed": failed}
