from rest_framework import generics, permissions, status
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle

from django.contrib.auth import get_user_model
from django.shortcuts import get_object_or_404
from django.utils import timezone
from django.db.models import Count, Q

from accounts.permissions import IsChief, has_staff_permission

from ..models import (AdminActionLog, AiEmbeddingError,
                      BuyerMatchingStatus, DemandMatchState, DemandSellerExclusion,
                      DemandStateLog, MatchNotificationLog, MatchingConfig,
                      MatchOfferTracking, NotificationWave,
                      NotificationWaveLog, Rule, ScoreRecord,
                      SellerMatchingStatus, SellerTrustScore,
                      TrustSnapshot)
from ..selectors import (get_demand_buyer_id, get_demand_data,
                          get_demand_offers, get_matching_config)
from ..services.admin_actions import log_admin_action
from ..services.matcher import Matcher
from ..services.monitoring import (build_demand_inspection,
                                    build_monitor_data,
                                    build_seller_inspection,
                                    recent_admin_actions)
from ..services.trust_engine import TrustEngine
from ..tasks import (dispatch_demand_event_task, notify_admin_restriction_task,
                     regenerate_embeddings_task, run_matching_task, send_wave)
from .permissions import (CanConfigureMatching, CanOverrideMatching,
                          CanReadMatchingAnalytics)
from .serializers import (AdminActionLogSerializer,
                           AiEmbeddingErrorSerializer,
                           BuyerMatchingStatusSerializer,
                           DemandMatchStateSerializer,
                           DemandSellerExclusionSerializer,
                           DemandStateLogSerializer,
                           MatchingConfigSerializer,
                           MatchNotificationLogSerializer,
                           MatchOfferTrackingSerializer,
                           NotificationWaveLogSerializer,
                           NotificationWaveSerializer, RuleSerializer,
                           ScoreRecordSerializer,
                           SellerMatchingStatusSerializer,
                           SellerTrustScoreSerializer,
                           TrustSnapshotSerializer)

# Phase 10 (J): permission bundles. Read-only analytics endpoints use
# READ_PERMS; configuration changes require CHANGE_PERMS; sensitive
# overrides (threshold override, force restart, exclusions, manual
# trust edits, embedding regeneration, demand interventions) require
# OVERRIDE_PERMS.
READ_PERMS = (IsChief, CanReadMatchingAnalytics)
CHANGE_PERMS = (IsChief, CanConfigureMatching)
OVERRIDE_PERMS = (IsChief, CanOverrideMatching)


# ── Rules ──────────────────────────────────────────────────────────────

class RuleListCreateView(generics.ListCreateAPIView):
    queryset = Rule.objects.all()
    serializer_class = RuleSerializer
    permission_classes = (IsChief,)
    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = 'matching_admin'


class RuleDetailView(generics.RetrieveUpdateDestroyAPIView):
    queryset = Rule.objects.all()
    serializer_class = RuleSerializer
    permission_classes = (IsChief,)
    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = 'matching_admin'


# ── Scores ─────────────────────────────────────────────────────────────

class ScoreListView(generics.ListAPIView):
    queryset = ScoreRecord.objects.all()
    serializer_class = ScoreRecordSerializer
    permission_classes = (IsChief,)
    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = 'matching_admin'


class ScoreDetailView(generics.RetrieveAPIView):
    queryset = ScoreRecord.objects.all()
    serializer_class = ScoreRecordSerializer
    permission_classes = (IsChief,)
    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = 'matching_admin'


# ── Waves ──────────────────────────────────────────────────────────────

class NotificationWaveListCreateView(generics.ListCreateAPIView):
    queryset = NotificationWave.objects.all()
    serializer_class = NotificationWaveSerializer
    permission_classes = (IsChief,)
    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = 'matching_admin'


class NotificationWaveDetailView(generics.RetrieveUpdateAPIView):
    queryset = NotificationWave.objects.all()
    serializer_class = NotificationWaveSerializer
    permission_classes = (IsChief,)
    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = 'matching_admin'


class NotificationWaveLogListView(generics.ListAPIView):
    queryset = NotificationWaveLog.objects.all()
    serializer_class = NotificationWaveLogSerializer
    permission_classes = (IsChief,)
    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = 'matching_admin'


# ── Trust ──────────────────────────────────────────────────────────────

class TrustSnapshotListView(generics.ListAPIView):
    queryset = TrustSnapshot.objects.all()
    serializer_class = TrustSnapshotSerializer
    permission_classes = (IsChief,)
    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = 'matching_admin'


class TrustRecalculateView(generics.GenericAPIView):
    permission_classes = (IsChief, CanOverrideMatching)
    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = 'matching_admin'

    def post(self, request, seller_id=None):
        from ..services.trust_engine import TrustEngine
        engine = TrustEngine()
        if seller_id:
            snapshot = engine.compute_for_seller(seller_id)
            log_admin_action(request.user, "recalculate_trust_score",
                             "seller", seller_id,
                             reason=request.data.get("reason", ""))
            return Response(TrustSnapshotSerializer(snapshot).data)
        seller_ids = list(
            ScoreRecord.objects.values_list("seller_id", flat=True).distinct()
        )
        results = engine.compute_all_sellers(seller_ids)
        log_admin_action(request.user, "recalculate_trust_scores_all",
                         "matching_engine", "all",
                         reason=request.data.get("reason", ""),
                         metadata={"computed": len(results)})
        return Response({"computed": len(results)})


# ── Demand Logs ────────────────────────────────────────────────────────

class DemandStateLogListView(generics.ListAPIView):
    queryset = DemandStateLog.objects.all()
    serializer_class = DemandStateLogSerializer
    permission_classes = (IsChief,)
    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = 'matching_admin'


# ── Config ─────────────────────────────────────────────────────────────

class MatchingConfigView(generics.RetrieveUpdateAPIView):
    queryset = MatchingConfig.objects.all()
    serializer_class = MatchingConfigSerializer
    permission_classes = (IsChief, CanConfigureMatching)
    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = 'matching_admin'

    def get_object(self):
        obj, _ = MatchingConfig.objects.get_or_create(pk=1)
        return obj

    def perform_update(self, serializer):
        previous = {
            f: getattr(serializer.instance, f)
            for f in serializer.fields
            if hasattr(serializer.instance, f)
        }
        instance = serializer.save()
        changed = {
            f: {"from": previous.get(f), "to": getattr(instance, f)}
            for f in serializer.validated_data
        }
        log_admin_action(
            self.request.user,
            "config_update",
            "matching_config",
            instance.pk,
            reason=self.request.data.get("reason", ""),
            metadata={"changed": {k: str(v) for k, v in changed.items()}},
        )

    def get(self, request, *args, **kwargs):
        self.get_object()  # ensure the singleton row exists
        return self.retrieve(request, *args, **kwargs)


# ── Actions ────────────────────────────────────────────────────────────

class RunMatchingView(generics.GenericAPIView):
    permission_classes = (IsChief,)
    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = 'matching_admin'

    def post(self, request, demand_id):
        run_matching_task.delay(demand_id)
        return Response({"status": "matching started", "demand_id": demand_id})


class RunWaveView(generics.GenericAPIView):
    permission_classes = (IsChief,)
    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = 'matching_admin'

    def post(self, request, wave_id):
        send_wave.delay(wave_id)
        return Response({"status": "wave sending", "wave_id": wave_id})


class DemandHealthView(generics.GenericAPIView):
    permission_classes = (IsChief,)
    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = 'matching_admin'

    def get(self, request, demand_id):
        from datetime import timedelta
        from django.utils import timezone
        demand = get_demand_data(demand_id)
        if not demand:
            raise ValidationError({"detail": "Demand not found."})
        now = timezone.now()
        days_open = (now - timezone.datetime.strptime(
            str(demand.get("created_at", now)), "%Y-%m-%d %H:%M:%S"
        ).replace(tzinfo=now.tzinfo)).days if isinstance(demand.get("created_at"), str) else 0
        scores = ScoreRecord.objects.filter(demand_id=demand_id)
        waves = NotificationWave.objects.filter(demand_id=demand_id)
        return Response({
            "demand_id": demand_id,
            "status": demand.get("status"),
            "days_open": days_open,
            "sellers_scored": scores.count(),
            "wave_count": waves.count(),
            "has_active_scores": scores.filter(total_score__gte=50).exists(),
            "needs_attention": days_open > 7 and scores.count() == 0,
        })


class SummaryView(generics.GenericAPIView):
    permission_classes = (IsChief,)
    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = 'matching_admin'

    def get(self, request):
        config = MatchingConfig.objects.first()
        return Response({
            "total_scores": ScoreRecord.objects.count(),
            "total_waves": NotificationWave.objects.count(),
            "total_trust_snapshots": TrustSnapshot.objects.count(),
            "total_rules": Rule.objects.count(),
            "active_rules": Rule.objects.filter(is_active=True).count(),
            "config": MatchingConfigSerializer(config).data if config else None,
        })


# ── Demand Match State ────────────────────────────────────────────────

class DemandMatchStateDetailView(generics.GenericAPIView):
    permission_classes = (permissions.IsAuthenticated,)
    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = 'matching_status'

    def _get_buyer_id(self, demand_id):
        buyer_id = get_demand_buyer_id(demand_id)
        if buyer_id is None:
            raise ValidationError({"detail": "Demand not found."})
        return buyer_id

    def get(self, request, demand_id):
        buyer_id = self._get_buyer_id(demand_id)
        if buyer_id != request.user.id and not has_staff_permission(request.user, "manage_demands"):
            raise ValidationError({"detail": "Not your demand."})
        state, _ = DemandMatchState.objects.get_or_create(
            demand_id=demand_id,
            defaults={"status": DemandMatchState.Status.DRAFT},
        )
        return Response(DemandMatchStateSerializer(state).data)

    def patch(self, request, demand_id):
        buyer_id = self._get_buyer_id(demand_id)
        if buyer_id != request.user.id and not has_staff_permission(request.user, "view_demands"):
            raise ValidationError({"detail": "Not your demand."})

        state, _ = DemandMatchState.objects.get_or_create(
            demand_id=demand_id,
            defaults={"status": DemandMatchState.Status.DRAFT},
        )
        new_status = request.data.get("status")
        if new_status not in DemandMatchState.Status.values:
            raise ValidationError({
                "detail": f"Invalid status. Choose from {DemandMatchState.Status.values}",
            })

        try:
            state.transition_to(new_status)
        except ValueError as e:
            allowed = DemandMatchState.ALLOWED_TRANSITIONS.get(state.status, [])
            raise ValidationError({
                "detail": str(e),
                "current_status": state.status,
                "allowed_transitions": allowed,
            })

        return Response(DemandMatchStateSerializer(state).data)


# ── Admin: Seller Trust Score ─────────────────────────────────────────

class AdminSellerTrustScoreListView(generics.ListAPIView):
    queryset = SellerTrustScore.objects.all()
    serializer_class = SellerTrustScoreSerializer
    permission_classes = (IsChief,)
    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = 'matching_admin'


class AdminSellerTrustScoreDetailView(generics.RetrieveUpdateAPIView):
    queryset = SellerTrustScore.objects.all()
    serializer_class = SellerTrustScoreSerializer
    permission_classes = (IsChief,)
    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = 'matching_admin'

    def perform_update(self, serializer):
        instance = serializer.save()
        TrustSnapshot.objects.create(
            seller_id=instance.seller_id,
            total_score=instance.trust_score,
            factors={
                "manual_override": True,
                "admin_id": self.request.user.id,
            },
        )


class AdminTrustAdjustView(generics.GenericAPIView):
    permission_classes = (IsChief, CanOverrideMatching)
    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = 'matching_admin'

    def post(self, request):
        seller_id = request.data.get("seller_id")
        trust_score = request.data.get("trust_score")
        reason = request.data.get("reason", "")

        if not seller_id or trust_score is None:
            return Response(
                {"detail": "seller_id and trust_score are required"},
                status=status.HTTP_400_BAD_REQUEST,
            )
        try:
            trust_score = float(trust_score)
        except (TypeError, ValueError):
            return Response(
                {"detail": "trust_score must be a number"},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if not (0 <= trust_score <= 100):
            return Response(
                {"detail": "trust_score must be between 0 and 100"},
                status=status.HTTP_400_BAD_REQUEST,
            )

        score, created = SellerTrustScore.objects.update_or_create(
            seller_id=seller_id,
            defaults={"trust_score": trust_score},
        )
        TrustSnapshot.objects.create(
            seller_id=seller_id,
            total_score=trust_score,
            factors={
                "manual_override": True,
                "admin_id": request.user.id,
                "reason": reason,
            },
        )
        log_admin_action(request.user, "adjust_trust_score", "seller",
                         seller_id, reason=reason,
                         metadata={"trust_score": trust_score})
        return Response(SellerTrustScoreSerializer(score).data)


# ── Admin: Match Notification Logs ─────────────────────────────────────

class AdminMatchNotificationLogListView(generics.ListAPIView):
    queryset = MatchNotificationLog.objects.all()
    serializer_class = MatchNotificationLogSerializer
    permission_classes = (IsChief,)
    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = 'matching_admin'


class AdminMatchNotificationLogDetailView(generics.RetrieveAPIView):
    queryset = MatchNotificationLog.objects.all()
    serializer_class = MatchNotificationLogSerializer
    permission_classes = (IsChief,)
    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = 'matching_admin'


# ── Admin: Match Offer Tracking ────────────────────────────────────────

class AdminMatchOfferTrackingListView(generics.ListAPIView):
    queryset = MatchOfferTracking.objects.all()
    serializer_class = MatchOfferTrackingSerializer
    permission_classes = (IsChief,)
    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = 'matching_admin'


class AdminMatchOfferTrackingDetailView(generics.RetrieveAPIView):
    queryset = MatchOfferTracking.objects.all()
    serializer_class = MatchOfferTrackingSerializer
    permission_classes = (IsChief,)
    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = 'matching_admin'


# ── Matching Global Status ────────────────────────────────────────────

class MatchingGlobalStatusView(generics.GenericAPIView):
    permission_classes = (IsChief,)
    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = 'matching_admin'

    def get(self, request):
        config = MatchingConfig.objects.first()
        active_demands = DemandMatchState.objects.filter(
            is_active=True
        ).count()
        scored_today = ScoreRecord.objects.filter(
            created_at__date=timezone.now().date()
        ).values("seller_id").distinct().count()
        return Response({
            "matching_enabled": config.matching_enabled if config else True,
            "matching_paused": config.matching_paused if config else False,
            "active_demands": active_demands,
            "sellers_scored_today": scored_today,
        })


class MatchingPauseView(generics.GenericAPIView):
    permission_classes = (IsChief, CanConfigureMatching)
    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = 'matching_admin'

    def post(self, request):
        config, _ = MatchingConfig.objects.get_or_create(pk=1)
        config.matching_paused = True
        config.save(update_fields=("matching_paused",))
        log_admin_action(request.user, "matching_pause", "matching_config",
                         config.pk, reason=request.data.get("reason", ""))
        return Response({"status": "matching paused"})


class MatchingResumeView(generics.GenericAPIView):
    permission_classes = (IsChief, CanConfigureMatching)
    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = 'matching_admin'

    def post(self, request):
        config, _ = MatchingConfig.objects.get_or_create(pk=1)
        config.matching_paused = False
        config.save(update_fields=("matching_paused",))
        log_admin_action(request.user, "matching_resume", "matching_config",
                         config.pk, reason=request.data.get("reason", ""))
        return Response({"status": "matching resumed"})


class MatchingEnableDisableView(generics.GenericAPIView):
    """Phase 10 (A): explicit enable/disable matching global controls."""

    permission_classes = (IsChief, CanConfigureMatching)
    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = 'matching_admin'

    def post(self, request, action):
        if action not in ("enable", "disable"):
            return Response(
                {"detail": "action must be 'enable' or 'disable'"},
                status=status.HTTP_400_BAD_REQUEST,
            )
        config, _ = MatchingConfig.objects.get_or_create(pk=1)
        config.matching_enabled = action == "enable"
        config.save(update_fields=("matching_enabled",))
        log_admin_action(
            request.user, f"matching_{action}", "matching_config", config.pk,
            reason=request.data.get("reason", ""))
        return Response({"status": f"matching {action}d",
                         "matching_enabled": config.matching_enabled})


class MatchingMonitorView(generics.GenericAPIView):
    """Phase 10 (F): live monitoring snapshot."""

    permission_classes = (IsChief, CanReadMatchingAnalytics)
    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = 'matching_admin'

    def get(self, request):
        return Response(build_monitor_data())


class MatchingDemandInspectionView(generics.GenericAPIView):
    """Phase 10 (H): full demand inspection."""

    permission_classes = (IsChief, CanReadMatchingAnalytics)
    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = 'matching_admin'

    def get(self, request, demand_id):
        data = build_demand_inspection(demand_id)
        if data is None:
            return Response(
                {"detail": "Demand not found."},
                status=status.HTTP_404_NOT_FOUND,
            )
        return Response(data)


class MatchingSellerInspectionListView(generics.ListAPIView):
    """Phase 10 (G): per-seller inspection aggregates."""

    permission_classes = (IsChief, CanReadMatchingAnalytics)
    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = 'matching_admin'

    def get(self, request):
        seller_ids = request.query_params.getlist("seller_id")
        if seller_ids:
            ids = []
            for raw in seller_ids:
                try:
                    ids.append(int(raw))
                except (TypeError, ValueError):
                    pass
            data = build_seller_inspection(ids)
        else:
            data = build_seller_inspection()
        return Response(data)


class MatchingAdminActionLogView(generics.ListAPIView):
    """Phase 10 (I): audit trail of administrator matching actions."""

    permission_classes = (IsChief, CanReadMatchingAnalytics)
    serializer_class = AdminActionLogSerializer
    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = 'matching_admin'

    def get_queryset(self):
        qs = AdminActionLog.objects.all().order_by("-created_at")
        target_type = self.request.query_params.get("target_type")
        action = self.request.query_params.get("action")
        if target_type:
            qs = qs.filter(target_type=target_type)
        if action:
            qs = qs.filter(action=action)
        return qs


class MatchingDemandExcludeSellerView(generics.GenericAPIView):
    """Phase 10 (I): exclude a seller from one demand (requires reason)."""

    permission_classes = (IsChief, CanOverrideMatching)
    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = 'matching_admin'

    def post(self, request, demand_id):
        seller_id = request.data.get("seller_id")
        reason = (request.data.get("reason") or "").strip()
        if not seller_id or not reason:
            return Response(
                {"detail": "seller_id and reason are required."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if get_demand_buyer_id(demand_id) is None:
            return Response(
                {"detail": "Demand not found."},
                status=status.HTTP_404_NOT_FOUND,
            )
        from django.contrib.auth import get_user_model
        if not get_user_model().objects.filter(pk=seller_id).exists():
            return Response(
                {"detail": "Seller not found."},
                status=status.HTTP_404_NOT_FOUND,
            )
        exclusion, created = DemandSellerExclusion.objects.get_or_create(
            demand_id=demand_id, seller_id=seller_id,
            defaults={
                "reason": reason,
                "excluded_by": request.user,
            },
        )
        log_admin_action(
            request.user, "exclude_seller_from_demand", "demand_seller",
            f"{demand_id}:{seller_id}", reason=reason,
            metadata={"created": created},
        )
        if created:
            # The seller's open opportunity on this demand is over.
            dispatch_demand_event_task.delay(
                "opportunity_cancelled_admin", demand_id,
                seller_ids=[seller_id],
                extra={"reason": "an administrator exclusion on this demand"},
            )
        return Response(
            DemandSellerExclusionSerializer(exclusion).data,
            status=status.HTTP_201_CREATED if created
            else status.HTTP_200_OK,
        )


class MatchingDemandReevaluateView(generics.GenericAPIView):
    """Phase 10 (I): re-evaluate seller eligibility for a demand."""

    permission_classes = (IsChief, CanOverrideMatching)
    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = 'matching_admin'

    def post(self, request, demand_id):
        from ..services.eligibility import get_ineligible_seller_ids
        demand = get_demand_data(demand_id)
        if not demand:
            return Response(
                {"detail": "Demand not found."},
                status=status.HTTP_404_NOT_FOUND,
            )
        seller_ids = list(
            ScoreRecord.objects.filter(demand_id=demand_id)
            .values_list("seller_id", flat=True).distinct()
        )
        config = get_matching_config()
        reasons = get_ineligible_seller_ids(seller_ids, demand, config)
        log_admin_action(
            request.user, "reevaluate_eligibility", "demand", demand_id,
            reason=request.data.get("reason", ""),
            metadata={"ineligible_count": len(reasons)},
        )
        return Response({
            "demand_id": demand_id,
            "sellers_evaluated": len(seller_ids),
            "ineligible_sellers": {str(k): v for k, v in reasons.items()},
        })


class MatchingAIConfigView(generics.GenericAPIView):
    """Phase 10 (E): AI configuration info — never exposes secrets."""

    permission_classes = (IsChief, CanReadMatchingAnalytics)
    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = 'matching_admin'

    def get(self, request):
        from ..services.ai_client import AIClient
        from .serializers import SUPPORTED_EMBEDDING_MODELS
        config = get_matching_config()
        info = AIClient.backend_info(config)
        ai_client = AIClient(config=config)
        info.update({
            "supported_models": SUPPORTED_EMBEDDING_MODELS,
            "provider_configured": ai_client.is_available(),
            "provider": "deepseek" if ai_client.is_available() else None,
        })
        return Response(info)


class MatchingAIErrorsView(generics.ListAPIView):
    """Phase 10 (E): recent embedding generation errors."""

    permission_classes = (IsChief, CanReadMatchingAnalytics)
    serializer_class = AiEmbeddingErrorSerializer
    queryset = AiEmbeddingError.objects.all()
    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = 'matching_admin'

    def get_queryset(self):
        return AiEmbeddingError.objects.all().order_by("-created_at")[:100]


class MatchingAIRegenerateView(generics.GenericAPIView):
    """Phase 10 (E): trigger a safe embedding regeneration (requires reason)."""

    permission_classes = (IsChief, CanOverrideMatching)
    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = 'matching_admin'

    def post(self, request):
        reason = (request.data.get("reason") or "").strip()
        if not reason:
            return Response(
                {"detail": "A reason is required to regenerate embeddings."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        log_admin_action(
            request.user, "regenerate_embeddings", "matching_ai", "1",
            reason=reason)
        task = regenerate_embeddings_task.delay()
        return Response({
            "status": "regeneration queued",
            "task_id": task.id,
            "message": (
                "Matching will be re-run for every demand in the MATCHING "
                "state using the configured embedding model."),
        })


# ── Consumer-facing: Start / Status / Offers ─────────────────────────

class MatchingStartView(generics.GenericAPIView):
    permission_classes = (permissions.IsAuthenticated,)
    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = 'matching_start'

    def post(self, request):
        demand_id = request.data.get("demand_id")
        if not demand_id:
            return Response(
                {"detail": "demand_id is required"},
                status=status.HTTP_400_BAD_REQUEST,
            )
        buyer_id = get_demand_buyer_id(demand_id)
        if buyer_id is None:
            raise ValidationError({"detail": "Demand not found."})
        if buyer_id != request.user.id and not has_staff_permission(request.user, "view_demands"):
            return Response(
                {"detail": "Not your demand."},
                status=status.HTTP_403_FORBIDDEN,
            )
        state, _ = DemandMatchState.objects.get_or_create(
            demand_id=demand_id,
            defaults={"status": DemandMatchState.Status.DRAFT},
        )
        try:
            state.transition_to(DemandMatchState.Status.MATCHING, reason="user_start")
        except ValueError:
            pass  # already in MATCHING or further
        run_matching_task.delay(demand_id)
        return Response({
            "status": "matching_started",
            "demand_id": demand_id,
        })


class MatchingStatusView(generics.GenericAPIView):
    permission_classes = (permissions.IsAuthenticated,)
    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = 'matching_status'

    def get(self, request, demand_id):
        buyer_id = get_demand_buyer_id(demand_id)
        if buyer_id is None:
            raise ValidationError({"detail": "Demand not found."})
        if buyer_id != request.user.id and not has_staff_permission(request.user, "manage_demands"):
            return Response(
                {"detail": "Not your demand."},
                status=status.HTTP_403_FORBIDDEN,
            )
        state, _ = DemandMatchState.objects.get_or_create(
            demand_id=demand_id,
            defaults={"status": DemandMatchState.Status.DRAFT},
        )
        scores = ScoreRecord.objects.filter(demand_id=demand_id)
        # Phase 11: recent matching history, additive to the original
        # contract (buyer dashboard "matching history where appropriate").
        history = [
            {
                "event": e.event,
                "detail": (e.metadata or {}).get("reason")
                or (e.metadata or {}).get("detail"),
                "created_at": e.created_at,
            }
            for e in DemandStateLog.objects.filter(demand_id=demand_id)
            .order_by("-created_at")[:10]
        ]
        return Response({
            "demand_id": demand_id,
            "status": state.status,
            "is_active": state.is_active,
            "current_threshold": state.current_threshold,
            "last_run_at": state.last_run_at,
            "cycle_count": state.cycle_count,
            "sellers_scored": scores.count(),
            "history": history,
        })


class MatchingOffersView(generics.GenericAPIView):
    permission_classes = (permissions.IsAuthenticated,)
    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = 'matching_status'

    def get(self, request, demand_id):
        buyer_id = get_demand_buyer_id(demand_id)
        if buyer_id is None:
            raise ValidationError({"detail": "Demand not found."})
        if buyer_id != request.user.id and not has_staff_permission(request.user, "view_offers"):
            return Response(
                {"detail": "Not your demand."},
                status=status.HTTP_403_FORBIDDEN,
            )
        offers = get_demand_offers(demand_id)
        return Response(offers)


# ── Admin: SellerMatchingStatus ──────────────────────────────────────

class AdminSellerMatchingStatusListView(generics.ListCreateAPIView):
    queryset = SellerMatchingStatus.objects.all()
    serializer_class = SellerMatchingStatusSerializer
    permission_classes = (IsChief,)
    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = 'matching_admin'


class AdminSellerMatchingStatusDetailView(generics.RetrieveUpdateAPIView):
    queryset = SellerMatchingStatus.objects.all()
    serializer_class = SellerMatchingStatusSerializer
    permission_classes = (IsChief,)
    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = 'matching_admin'


class AdminSellerMatchingStatusActionView(generics.GenericAPIView):
    permission_classes = (IsChief,)
    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = 'matching_admin'

    def post(self, request, seller_id, action):
        valid_actions = ("suspend", "ban", "whitelist", "investigate")
        if action not in valid_actions:
            return Response(
                {"detail": f"Invalid action. Choose from {valid_actions}"},
                status=status.HTTP_400_BAD_REQUEST,
            )
        # seller_id is a loose integer key; make sure it points at a real user
        # instead of creating orphan status rows for typo'd IDs.
        get_object_or_404(get_user_model(), pk=seller_id)
        status_obj, _ = SellerMatchingStatus.objects.get_or_create(
            seller_id=seller_id,
        )
        toggle_map = {
            "suspend": "suspended",
            "ban": "banned",
            "whitelist": "whitelisted",
            "investigate": "under_investigation",
        }
        field = toggle_map[action]
        current = getattr(status_obj, field)
        setattr(status_obj, field, not current)
        status_obj.save(update_fields=(field, "updated_at"))

        log_admin_action(
            request.user, f"seller_{action}", "seller", seller_id,
            reason=request.data.get("reason", ""),
            metadata={field: getattr(status_obj, field)})

        # Phase 9: activating a matching restriction cancels the seller's
        # open opportunities (they are excluded from further matching and
        # re-checked out of pending waves at dispatch time).
        if action in ("suspend", "ban") and getattr(status_obj, field):
            notify_admin_restriction_task.delay(seller_id, action)

        return Response(SellerMatchingStatusSerializer(status_obj).data)


# ── Admin: Buyer Matching Status ──────────────────────────────────────


class AdminBuyerMatchingStatusListView(generics.ListCreateAPIView):
    queryset = BuyerMatchingStatus.objects.select_related("buyer").all()
    serializer_class = BuyerMatchingStatusSerializer
    permission_classes = (IsChief,)
    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = 'matching_admin'


class AdminBuyerMatchingStatusDetailView(generics.RetrieveUpdateAPIView):
    queryset = BuyerMatchingStatus.objects.select_related("buyer").all()
    serializer_class = BuyerMatchingStatusSerializer
    permission_classes = (IsChief,)
    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = 'matching_admin'


class AdminBuyerMatchingStatusActionView(generics.GenericAPIView):
    permission_classes = (IsChief,)
    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = 'matching_admin'

    def post(self, request, buyer_id, action):
        valid_actions = ("suspend", "ban", "whitelist", "investigate")
        if action not in valid_actions:
            return Response(
                {"detail": f"Invalid action. Choose from {valid_actions}"},
                status=status.HTTP_400_BAD_REQUEST,
            )
        from django.contrib.auth import get_user_model
        UserModel = get_user_model()
        try:
            user = UserModel.objects.get(pk=buyer_id)
        except UserModel.DoesNotExist:
            return Response({"detail": "Buyer not found."}, status=404)
        status_obj, _ = BuyerMatchingStatus.objects.get_or_create(
            buyer=user,
        )
        toggle_map = {
            "suspend": "suspended",
            "ban": "banned",
            "whitelist": "whitelisted",
            "investigate": "under_investigation",
        }
        field = toggle_map[action]
        current = getattr(status_obj, field)
        setattr(status_obj, field, not current)
        status_obj.save(update_fields=(field, "updated_at"))
        log_admin_action(
            request.user, f"buyer_{action}", "buyer", buyer_id,
            reason=request.data.get("reason", ""),
            metadata={field: getattr(status_obj, field)})
        return Response(BuyerMatchingStatusSerializer(status_obj).data)


# ── Admin: Demand Controls ───────────────────────────────────────────

class AdminDemandForceRestartView(generics.GenericAPIView):
    permission_classes = (IsChief, CanOverrideMatching)
    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = 'matching_admin'

    def post(self, request, demand_id):
        state, _ = DemandMatchState.objects.get_or_create(
            demand_id=demand_id,
            defaults={"status": DemandMatchState.Status.DRAFT},
        )
        try:
            state.transition_to(DemandMatchState.Status.MATCHING, reason="admin_force_restart")
        except ValueError:
            return Response(
                {"detail": f"Cannot restart demand#{demand_id} from state {state.status}."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        log_admin_action(request.user, "restart_matching", "demand", demand_id,
                         reason=request.data.get("reason", ""))
        run_matching_task.delay(demand_id)
        return Response({
            "status": "force_restart",
            "demand_id": demand_id,
            "new_state": state.status,
        })


class AdminDemandOverrideThresholdView(generics.GenericAPIView):
    permission_classes = (IsChief, CanOverrideMatching)
    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = 'matching_admin'

    def post(self, request, demand_id):
        threshold = request.data.get("threshold")
        if threshold is None:
            return Response(
                {"detail": "threshold is required"},
                status=status.HTTP_400_BAD_REQUEST,
            )
        try:
            threshold = float(threshold)
        except (TypeError, ValueError):
            return Response(
                {"detail": "threshold must be a number"},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if not (0 <= threshold <= 1):
            return Response(
                {"detail": "threshold must be between 0 and 1"},
                status=status.HTTP_400_BAD_REQUEST,
            )
        state, _ = DemandMatchState.objects.get_or_create(
            demand_id=demand_id,
            defaults={"status": DemandMatchState.Status.DRAFT},
        )
        state.current_threshold = threshold
        state.save(update_fields=("current_threshold",))
        DemandStateLog.objects.create(
            demand_id=demand_id,
            event=DemandStateLog.Event.CREATED,
            metadata={
                "action": "override_threshold",
                "new_threshold": threshold,
                "admin_id": request.user.id,
            },
        )
        log_admin_action(request.user, "override_threshold", "demand",
                         demand_id, reason=request.data.get("reason", ""),
                         metadata={"threshold": threshold})
        return Response({"demand_id": demand_id, "current_threshold": threshold})


class AdminDemandPauseView(generics.GenericAPIView):
    permission_classes = (IsChief, CanOverrideMatching)
    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = 'matching_admin'

    def post(self, request, demand_id):
        state = DemandMatchState.objects.filter(demand_id=demand_id).first()
        if not state:
            return Response({"detail": f"Demand#{demand_id} has no match state."}, status=status.HTTP_404_NOT_FOUND)
        try:
            state.transition_to(DemandMatchState.Status.PAUSED, reason="admin_pause")
        except ValueError:
            return Response(
                {"detail": f"Cannot pause demand#{demand_id} from state {state.status}."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        # Phase 9: opportunity paused — buyer and notified sellers.
        dispatch_demand_event_task.delay("demand_paused", demand_id)
        log_admin_action(request.user, "pause_demand", "demand", demand_id,
                         reason=request.data.get("reason", ""))
        return Response({"status": "paused", "demand_id": demand_id, "new_state": state.status})


class AdminDemandResumeView(generics.GenericAPIView):
    permission_classes = (IsChief, CanOverrideMatching)
    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = 'matching_admin'

    def post(self, request, demand_id):
        state = DemandMatchState.objects.filter(demand_id=demand_id).first()
        if not state:
            return Response({"detail": f"Demand#{demand_id} has no match state."}, status=status.HTTP_404_NOT_FOUND)
        try:
            state.transition_to(DemandMatchState.Status.MATCHING, reason="admin_resume")
        except ValueError:
            return Response(
                {"detail": f"Cannot resume demand#{demand_id} from state {state.status}."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        # Phase 9: matching resumed — buyer and notified sellers.
        dispatch_demand_event_task.delay("demand_resumed", demand_id)
        run_matching_task.delay(demand_id)
        log_admin_action(request.user, "resume_demand", "demand", demand_id,
                         reason=request.data.get("reason", ""))
        return Response({"status": "resumed", "demand_id": demand_id, "new_state": state.status})


class AdminDemandHealthListView(generics.GenericAPIView):
    permission_classes = (IsChief,)
    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = 'matching_admin'

    def get(self, request):
        from datetime import timedelta
        states = DemandMatchState.objects.filter(is_active=True).order_by("-created_at")
        now = timezone.now()
        results = []
        for state in states:
            demand = get_demand_data(state.demand_id)
            days_open = 0
            if demand and isinstance(demand.get("created_at"), str):
                try:
                    created = timezone.datetime.strptime(
                        str(demand["created_at"]), "%Y-%m-%d %H:%M:%S"
                    ).replace(tzinfo=now.tzinfo)
                    days_open = (now - created).days
                except (ValueError, TypeError):
                    days_open = 0
            scores = ScoreRecord.objects.filter(demand_id=state.demand_id)
            waves = NotificationWave.objects.filter(demand_id=state.demand_id)
            results.append({
                "demand_id": state.demand_id,
                "status": state.status,
                "days_open": days_open,
                "sellers_scored": scores.count(),
                "wave_count": waves.count(),
                "has_active_scores": scores.filter(total_score__gte=50).exists(),
                "needs_attention": days_open > 7 and scores.count() == 0,
                "current_threshold": state.current_threshold,
            })
        return Response(results)


# ── Seller-owned read-only views ──────────────────────────────────────

class MySellerTrustScoreView(generics.GenericAPIView):
    permission_classes = (permissions.IsAuthenticated,)
    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = 'matching_status'

    def get(self, request):
        score = SellerTrustScore.objects.filter(
            seller_id=request.user.id
        ).first()
        if not score:
            return Response({"score": None, "message": "No trust data yet."})
        return Response(SellerTrustScoreSerializer(score).data)


class MyMatchNotificationLogsView(generics.GenericAPIView):
    permission_classes = (permissions.IsAuthenticated,)
    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = 'matching_status'

    def get(self, request):
        from datetime import timedelta

        from marketplace.models import BuyerRequest

        logs = MatchNotificationLog.objects.filter(
            seller_id=request.user.id
        ).order_by("-sent_at")

        # Phase 11: additive seller-facing fields on top of the existing
        # MatchNotificationLog contract — demand summary, offer status and
        # the opportunity expiration derived from the admin-configured
        # response window. No trust/scoring internals are exposed.
        config = get_matching_config()
        window_hours = int(config.get("wave_interval_hours", 24) or 24)
        now = timezone.now()

        demand_ids = {log.demand_id for log in logs}
        demand_rows = BuyerRequest.objects.filter(id__in=demand_ids).values(
            "id", "title", "budget",
            "buyer__first_name", "buyer__last_name", "buyer__email",
        )
        demand_map = {
            row["id"]: {
                "title": row["title"],
                "budget": row["budget"],
                "buyer_name": (
                    f"{row['buyer__first_name']} {row['buyer__last_name']}".strip()
                    or row["buyer__email"]
                ),
            }
            for row in demand_rows
        }
        offer_status_map = {
            t.demand_id: t.offer_status
            for t in MatchOfferTracking.objects.filter(
                seller_id=request.user.id, demand_id__in=demand_ids)
        }

        rows = []
        for log in logs:
            row = MatchNotificationLogSerializer(log).data
            demand = demand_map.get(log.demand_id)
            row["demand_title"] = demand["title"] if demand else None
            row["demand_budget"] = str(demand["budget"]) if demand else None
            row["buyer_name"] = (
                demand["buyer_name"] if demand else None)
            row["offer_status"] = offer_status_map.get(log.demand_id)
            if log.status == MatchNotificationLog.Status.SENT and log.sent_at:
                expires_at = log.sent_at + timedelta(hours=window_hours)
                remaining = (expires_at - now).total_seconds() / 3600
                row["expires_at"] = expires_at
                row["expires_in_hours"] = max(0.0, round(remaining, 1))
            else:
                row["expires_at"] = None
                row["expires_in_hours"] = None
            row["response_window_hours"] = window_hours
            rows.append(row)
        return Response(rows)


class MyMatchOfferTrackingView(generics.GenericAPIView):
    permission_classes = (permissions.IsAuthenticated,)
    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = 'matching_status'

    def get(self, request):
        from marketplace.models import BuyerRequest
        tracking = MatchOfferTracking.objects.filter(
            seller_id=request.user.id
        ).order_by("-created_at")
        demand_ids = {t.demand_id for t in tracking}
        demand_map = {
            d.id: d for d in BuyerRequest.objects.filter(id__in=demand_ids)
            .only("id", "title")
        }
        rows = []
        for t in tracking:
            row = MatchOfferTrackingSerializer(t).data
            row["demand_title"] = (
                demand_map[t.demand_id].title if t.demand_id in demand_map
                else None)
            rows.append(row)
        return Response(rows)
