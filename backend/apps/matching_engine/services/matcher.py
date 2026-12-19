import logging
from datetime import timedelta
from decimal import Decimal

from django.db.models import F, Q
from django.utils import timezone

from ..models import (DemandMatchState, DemandStateLog, MatchNotificationLog,
                      NotificationWave, NotificationWaveLog, ScoreRecord)
from ..selectors import (get_demand_data, get_eligible_seller_ids,
                         get_intelligence_blocked_seller_ids,
                         get_matching_config, get_seller_data)
from .ai_client import AIClient
from .notification_service import NotificationService
from .scoring import compute_factor_scores, compute_weighted_v2

logger = logging.getLogger(__name__)

# Legacy step constants retained for historical wave-data interpretation.
# Since Phase 10 (C) wave thresholds come from MatchingConfig
# (threshold_reduction / threshold_min / sellers_per_wave).
STEP_OFFSETS = [0, -5, -10, -20, -30, -40]
MIN_THRESHOLD = 30  # floor in 0–100 scale
BASE_DEFAULT = 0.90  # default current_threshold in 0.0–1.0


class Matcher:
    """Orchestrator: filters sellers, scores via AI + weighted formula, applies threshold waves."""

    def __init__(self):
        self.config = get_matching_config()
        self.ai = AIClient(config=self.config)

    # ── Step 1-5: Core pipeline ──────────────────────────────────────

    def run_for_demand(self, demand_id):
        """Full 6-step matching pipeline for a single demand."""
        demand = get_demand_data(demand_id)
        if not demand:
            logger.warning(f"Demand {demand_id} not found")
            return []

        if not self.config.get("matching_enabled", True):
            logger.info(f"Matching disabled globally — skipping demand#{demand_id}")
            return []

        if self.config.get("matching_paused", False):
            logger.info(f"Matching paused globally — skipping demand#{demand_id}")
            return []

        state, _ = DemandMatchState.objects.get_or_create(
            demand_id=demand_id,
            defaults={"status": DemandMatchState.Status.DRAFT},
        )

        if state.status != DemandMatchState.Status.MATCHING:
            logger.info(f"Demand#{demand_id} status={state.status} ≠ MATCHING — skipping matching")
            return []

        # Phase 4 (B): the demand must be approved, published, open and
        # belong to a matching-capable buyer. MATCHING stays the single
        # "actively looking" definition; these are the hard flags around it.
        from .eligibility import is_demand_matchable
        eligible, reason = is_demand_matchable(
            demand, state_status=state.status)
        if not eligible:
            logger.info(f"Demand#{demand_id} not matchable ({reason}) — skipping matching")
            return []

        self._log_event(demand_id, DemandStateLog.Event.MATCHING_STARTED)

        # Step 1: Filter eligible sellers
        seller_ids = get_eligible_seller_ids(demand)
        if not seller_ids:
            logger.info(f"No eligible sellers for demand #{demand_id}")
            self._log_event(demand_id, DemandStateLog.Event.MATCHING_COMPLETED,
                            {"sellers_scored": 0})
            return []

        sellers = get_seller_data(seller_ids, demand.get("category_id"))

        # Step 2: Compute AI similarity
        if sellers and self.config.get("semantic_matching_enabled", True):
            demand_vec = self.ai.embed_demand(demand)
            seller_vectors = self.ai.embed_sellers(sellers)
            for seller, seller_vec in zip(sellers, seller_vectors):
                seller["ai_similarity"] = self.ai.compute_similarity(
                    demand_vec, seller_vec
                )
        else:
            for seller in sellers:
                seller["ai_similarity"] = 0.0

        # Step 3: Compute final weighted score
        for s in sellers:
            s["total_score"] = self._compute_final_score(s, demand)

        sellers.sort(key=lambda x: x["total_score"], reverse=True)

        # Step 4-5: Save scores + schedule threshold waves
        self._save_scores(demand_id, demand.get("buyer_id"),
                          demand.get("category_id"), sellers)
        self._schedule_threshold_waves(demand_id, float(state.current_threshold))

        state.last_run_at = timezone.now()
        DemandMatchState.objects.filter(demand_id=demand_id).update(
            last_run_at=timezone.now(),
            cycle_count=F("cycle_count") + 1,
        )

        self._log_event(demand_id, DemandStateLog.Event.MATCHING_COMPLETED,
                        {"sellers_scored": len(sellers)})

        # Notify buyer that matching found sellers (Phase 9: exact spec
        # copy, deduplicated, pushed through the real device-token
        # pipeline and recorded on NotificationDispatch).
        if sellers:
            from .notification_events import notify_demand_event
            notify_demand_event("sellers_matched", demand_id)

        return [{"seller_id": s["id"], "score": s["total_score"],
                  "ai_similarity": s.get("ai_similarity")} for s in sellers]

    def score_single_seller(self, demand_id, seller_id):
        """Score one seller for a demand (e.g. when they make an offer)."""
        demand = get_demand_data(demand_id)
        if not demand:
            return None
        sellers = get_seller_data([seller_id], demand.get("category_id"))
        if not sellers:
            return None
        s = sellers[0]
        s["ai_similarity"] = self.ai.compute_match_similarity(demand, s)
        s["total_score"] = self._compute_final_score(s, demand)
        return s

    # ── Weighted scoring formula ─────────────────────────────────────

    def _compute_final_score(self, seller, demand=None):
        """Weighted supplier-recommendation blend of AI and profile factors.

        Formula (deterministic; the AI term is a similarity input, never an
        override of eligibility or thresholds):

            sw * ai + (1 - sw) * Σ (w_i / Σw) * factor_i

        ``sw`` is ``similarity_weight``; the ten ``weight_*`` fields on
        MatchingConfig supply ``w_i`` for the factor scores produced by
        scoring.compute_factor_scores. With the shipped defaults the
        non-AI term reduces to the legacy even split over trust / rating /
        delivery / response / subscription, so existing rankings are
        preserved exactly until an admin raises a new factor weight.
        """
        factors = {
            "trust": seller.get("trust_score", 0) or 0,
            "feedback": seller.get("rating", 0) or 0,
            "delivery": seller.get("on_time_delivery_rate", 0) or 0,
            "response": seller.get("response_rate", 0) or 0,
            "subscription": seller.get("subscription_score", 0) or 0,
        }
        factors.update(compute_factor_scores(seller, demand))

        # Stash for ScoreRecord persistence (see _save_scores).
        seller["factor_scores"] = factors
        seller["workload_headroom"] = factors["workload"]

        weights = {
            "trust": self.config["weight_trust"],
            "feedback": self.config["weight_feedback"],
            "delivery": self.config["weight_delivery"],
            "response": self.config["weight_response"],
            "subscription": self.config["weight_subscription"],
            "category_fit": self.config["weight_category_fit"],
            "location_fit": self.config["weight_location"],
            "budget_fit": self.config["weight_budget"],
            "completion": self.config["weight_completion"],
            "workload": self.config["weight_workload"],
            # Phase 10 (B): availability as a configurable ranking factor.
            "availability": self.config.get("weight_availability", 0.0),
        }
        # Phase 10 (A): reputation-based ranking can be globally disabled.
        # This only removes reputation from the RANKING blend — hard
        # eligibility gates (admin flags, verification, exclusions) are
        # unaffected.
        if not self.config.get("reputation_ranking_enabled", True):
            weights["trust"] = 0.0
            weights["feedback"] = 0.0
        return compute_weighted_v2(
            seller.get("ai_similarity", 0.0),
            factors,
            weights,
            similarity_weight=self.config.get("similarity_weight", 0.40),
        )

    # ── Threshold wave scheduling ────────────────────────────────────

    def _schedule_threshold_waves(
            self, demand_id, base_threshold=None):
        """Schedule progressive waves from a dynamic base threshold (0.0–1.0).

        ``base_threshold`` is a fraction (0.90 = 90%); wave thresholds
        live on the 0–100 ScoreRecord scale, so it is converted to
        percentage points here.

        Phase 10 (C): wave thresholds come from the admin configuration
        — each wave reduces the previous threshold by
        ``threshold_reduction`` percentage points until ``threshold_min``
        is reached, and each wave caps notified sellers at
        ``sellers_per_wave``.
        """
        if base_threshold is None:
            base_threshold = float(
                self.config.get("threshold_default", 0.90))
        base = float(base_threshold) * 100
        scores = ScoreRecord.objects.filter(demand_id=demand_id).order_by("-total_score")
        if not scores.exists():
            return []

        base_min = float(self.config.get("threshold_min", 0.30)) * 100
        reduction = float(self.config.get("threshold_reduction", 0.05)) * 100
        max_sellers = int(self.config.get("sellers_per_wave", 10) or 10)
        max_waves = self.config["max_waves_per_demand"]
        waves = []
        notified_seller_ids = set()

        for i in range(max_waves):
            threshold = max(base - reduction * i, base_min)
            eligible = [
                s for s in scores
                if float(s.total_score) >= threshold
                and s.seller_id not in notified_seller_ids
            ][:max_sellers]
            if not eligible:
                continue

            # Idempotent scheduling: repeated matching runs for the same
            # demand must not crash on the (demand_id, wave_number) unique
            # constraint. An existing pending wave keeps its original
            # schedule; a previously sent/completed wave is never re-created.
            wave, created = NotificationWave.objects.get_or_create(
                demand_id=demand_id,
                wave_number=i + 1,
                defaults={
                    "status": NotificationWave.Status.PENDING,
                    "min_score": Decimal(str(threshold)),
                    "max_sellers": len(eligible),
                    "delay_minutes": self.config["wave_interval_minutes"],
                    "scheduled_at": timezone.now() + timedelta(
                        minutes=self.config["wave_interval_minutes"] * i
                    ),
                },
            )
            if created:
                waves.append(wave)
            notified_seller_ids.update(s.seller_id for s in eligible)

        return waves

    def send_wave(self, wave_id):
        """Send notifications for a wave, checking MatchNotificationLog for dedup."""
        if self.config.get("matching_paused", False):
            logger.info("Matching paused globally — skipping wave send")
            return

        try:
            wave = NotificationWave.objects.get(id=wave_id)
        except NotificationWave.DoesNotExist:
            return

        if wave.status != NotificationWave.Status.PENDING:
            return

        wave.status = NotificationWave.Status.SENDING
        wave.save(update_fields=("status",))

        threshold = float(wave.min_score) if wave.min_score else 0
        all_scores = ScoreRecord.objects.filter(
            demand_id=wave.demand_id,
            total_score__gte=threshold,
        ).order_by("-total_score")

        demand = get_demand_data(wave.demand_id)
        demand_title = demand["title"] if demand else f"Demand #{wave.demand_id}"

        already_sent = set(
            MatchNotificationLog.objects.filter(
                demand_id=wave.demand_id,
            ).values_list("seller_id", flat=True)
        )

        # Phase 4 (B): a demand that is no longer matchable (moderation
        # hidden, unapproved, unpublished, closed, buyer blocked, ...) can
        # never dispatch a wave — pending waves are cancelled outright.
        from .eligibility import (
            get_mandatory_ineligible_seller_ids,
            is_demand_matchable,
        )
        matchable, match_reason = is_demand_matchable(demand or {})
        if not matchable:
            if wave.status == NotificationWave.Status.SENDING:
                wave.status = NotificationWave.Status.CANCELLED
                wave.save(update_fields=("status",))
            logger.info(
                f"Wave#{wave.id} cancelled: demand#{wave.demand_id} not "
                f"matchable ({match_reason})")
            return

        wave_seller_ids = set(all_scores.values_list("seller_id", flat=True))

        # Phase 4 (A): one unified deterministic gate across account
        # status, admin flags, category authorisation/availability and
        # user blocks.
        config = self.config
        blocked_ids = set(
            get_mandatory_ineligible_seller_ids(
                wave_seller_ids, demand or {}, config))

        # Re-check deterministic profile + availability gates at dispatch
        # time (same source of truth as get_eligible_seller_ids) so a
        # seller who opted out, declared BUSY/UNAVAILABLE, saturated their
        # declared capacity or lacks category capacity after scoring is
        # never notified by a pending wave. Phase 10: the capacity
        # evaluation switch can turn the capacity portion off globally.
        blocked_ids.update(
            get_intelligence_blocked_seller_ids(
                list(wave_seller_ids), demand or {},
                config=config,
                include_capacity=config.get("capacity_evaluation_enabled", True),
            )
        )

        # Geography (D) and budget (F) re-verified at dispatch as well.
        # Phase 10: geographic evaluation can be switched off globally.
        from .eligibility import (
            get_budget_ineligible_seller_ids,
            get_geo_ineligible_seller_ids,
        )
        outstanding = [sid for sid in wave_seller_ids if sid not in blocked_ids]
        if config.get("geographic_evaluation_enabled", True):
            for sid, reason in get_geo_ineligible_seller_ids(outstanding, demand or {}).items():
                blocked_ids.add(sid)
        outstanding = [sid for sid in wave_seller_ids if sid not in blocked_ids]
        for sid in get_budget_ineligible_seller_ids(
                outstanding, demand or {}, config):
            blocked_ids.add(sid)

        sent = 0
        svc = NotificationService()
        from .notification_events import (build_seller_match_message,
                                          build_seller_match_title)
        for score in all_scores:
            if score.seller_id in already_sent:
                continue

            if score.seller_id in blocked_ids:
                logger.info(
                    f"Skipping blocked seller#{score.seller_id} in wave#{wave.id}"
                )
                MatchNotificationLog.objects.create(
                    demand_id=wave.demand_id,
                    seller_id=score.seller_id,
                    threshold_used=threshold,
                    status=MatchNotificationLog.Status.SENT,
                )
                continue

            try:
                # Phase 9: the seller opportunity message carries the
                # full requirement set (title, category, quantity,
                # delivery location, budget per privacy rules,
                # opportunity link, expiration time).
                results = svc.notify(
                    event="new_match_found",
                    recipient_id=score.seller_id,
                    title=build_seller_match_title(demand),
                    message=build_seller_match_message(
                        demand, score=score.total_score
                    ),
                    reference_id=wave.demand_id,
                    demand_title=demand_title,
                )
                # A rate-limit/spam skip returns a dict, not an ID — only
                # a real in-app notification marks the seller notified.
                nid = results.get("in_app")
                if not isinstance(nid, int):
                    nid = None

                NotificationWaveLog.objects.create(
                    wave=wave,
                    seller_id=score.seller_id,
                    score_record=score,
                    notification_id=nid,
                    delivered=nid is not None,
                )

                MatchNotificationLog.objects.create(
                    demand_id=wave.demand_id,
                    seller_id=score.seller_id,
                    threshold_used=threshold,
                    status=MatchNotificationLog.Status.SENT,
                )

                if nid:
                    score.is_notified = True
                    score.notified_at = timezone.now()
                    score.save(update_fields=("is_notified", "notified_at"))
                    sent += 1

            except Exception as e:
                NotificationWaveLog.objects.create(
                    wave=wave,
                    seller_id=score.seller_id,
                    score_record=score,
                    delivered=False,
                    error_message=str(e),
                )
                logger.error(f"Wave #{wave.id} notify seller#{score.seller_id}: {e}")

        wave.status = NotificationWave.Status.COMPLETED
        wave.sent_count = sent
        wave.sent_at = timezone.now()
        wave.save(update_fields=("status", "sent_count", "sent_at"))

        self._log_event(wave.demand_id, DemandStateLog.Event.WAVE_SENT, {
            "wave_number": wave.wave_number,
            "threshold": threshold,
            "sent_count": sent,
            "wave_id": wave.id,
        })

    def send_pending_waves(self):
        """Send all waves that are due."""
        now = timezone.now()
        for wave in NotificationWave.objects.filter(
            status=NotificationWave.Status.PENDING,
            scheduled_at__lte=now,
        ):
            self.send_wave(wave.id)

    # ── Threshold expansion ──────────────────────────────────────────

    def expand_threshold(self, demand_id):
        """Reduce current_threshold by the configured reduction until the
        configured minimum (Phase 10 C).

        Behaviour at the minimum threshold follows
        ``min_threshold_policy``:
          - keep_matching: keep the demand active at the minimum
            threshold (waves continue to run there),
          - cancel_matching: auto-close matching once the floor is
            reached.
        """
        state = DemandMatchState.objects.get(demand_id=demand_id)

        if state.status != DemandMatchState.Status.MATCHING:
            logger.info(f"Demand#{demand_id} status={state.status} — skipping threshold expansion")
            return float(state.current_threshold)

        reduction = float(self.config.get("threshold_reduction", 0.05))
        min_threshold = float(self.config.get("threshold_min", 0.30))
        policy = self.config.get("min_threshold_policy", "keep_matching")

        new_threshold = round(
            max(float(state.current_threshold) - reduction, min_threshold), 4,
        )

        if new_threshold <= min_threshold and policy == "cancel_matching":
            state.current_threshold = new_threshold
            state.is_active = False
            state.save(update_fields=("current_threshold", "is_active"))
            self._log_event(demand_id, DemandStateLog.Event.AUTO_CLOSED, {
                "reason": "threshold_floor_reached",
                "threshold": new_threshold,
            })
        else:
            state.current_threshold = new_threshold
            state.save(update_fields=("current_threshold",))
            self._log_event(demand_id, DemandStateLog.Event.MATCHING_STARTED, {
                "threshold_expanded": True,
                "new_threshold": new_threshold,
            })

        return new_threshold

    # ── Internal helpers ─────────────────────────────────────────────

    def _save_scores(self, demand_id, buyer_id, category_id, sellers):
        """Bulk save score records."""
        ScoreRecord.objects.filter(demand_id=demand_id).delete()
        objs = [
            ScoreRecord(
                demand_id=demand_id,
                seller_id=s["id"],
                buyer_id=buyer_id,
                category_id=category_id,
                total_score=Decimal(str(round(s["total_score"], 2))),
                ai_score=Decimal(str(
                    round(max(0.0, min(100.0, float(s.get("ai_similarity", 0) * 100))), 2)
                )),
                rule_scores=self._build_rule_scores(s),
            )
            for s in sellers
        ]
        ScoreRecord.objects.bulk_create(objs)

    @staticmethod
    def _build_rule_scores(s):
        """Flatten a seller's score components for ScoreRecord.rule_scores.

        Legacy keys keep their original names so historical records and
        admin tooling keep working; scoring-v2 factors are additive.
        """
        rule_scores = {
            "ai_similarity": float(s.get("ai_similarity", 0)),
            "trust_score": float(s.get("trust_score", 0)),
            "rating": float(s.get("rating", 0) or 0),
            "delivery_performance": float(s.get("on_time_delivery_rate", 0) or 0),
            "response_rate": float(s.get("response_rate", 0) or 0),
            "subscription_score": float(s.get("subscription_score", 0) or 0),
        }
        for name, value in (s.get("factor_scores") or {}).items():
            rule_scores[f"factor_{name}"] = round(float(value or 0), 2)
        return rule_scores

    def _log_event(self, demand_id, event, metadata=None):
        DemandStateLog.objects.create(
            demand_id=demand_id,
            event=event,
            metadata=metadata or {},
        )

    def get_top_scores(self, demand_id, limit=10, min_score=None):
        qs = ScoreRecord.objects.filter(demand_id=demand_id)
        if min_score is not None:
            qs = qs.filter(total_score__gte=min_score)
        return list(qs.order_by("-total_score")[:limit])
