"""Administrative discovery controls (Section 13).

Settings reuse the staff permission system, the audit log and the existing
Story/Reel moderation models. Nothing here changes matching eligibility or
offer permissions.
"""
from datetime import timedelta

from django.db.models import Count, Q
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import permissions, status, views
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response

from accounts.audit import log_audit
from accounts.permissions import HasStaffPermission
from platform_settings.models import PlatformSetting

from . import analytics, ranking
from .config import WEIGHT_DEFAULTS, effective_weights
from .models import DiscoveryConfig
from .serializers_admin import (
    ContentActionSerializer,
    DiscoverySettingsSerializer,
    ReportReviewSerializer,
    TRENDING_WEIGHT_FIELDS,
)

STORY_EXPIRY_KEY = "story_expiry_hours"
MAX_ANALYTICS_DAYS = 365
MODERATION_WINDOW_DAYS = 30
SUSPICIOUS_VIEW_FLOOR = 20

CONFIG_FIELDS = tuple(field.name for field in DiscoveryConfig._meta.fields)


def _config():
    return DiscoveryConfig.objects.order_by("pk").first() or DiscoveryConfig.objects.create()


def _display_weights(raw, defaults):
    merged = effective_weights(raw, defaults)
    total = sum(merged.values()) or 1.0
    return {key: round(value / total, 6) for key, value in merged.items()}


def _settings_payload(config):
    from stories.services import expiry_hours

    data = {field: getattr(config, field) for field in CONFIG_FIELDS}
    for field, defaults in WEIGHT_DEFAULTS.items():
        data[field] = _display_weights(data[field], defaults)
    data["story_expiry_hours"] = expiry_hours()
    return data


def _story_duration():
    from stories.services import expiry_hours

    return expiry_hours()


def _set_story_duration(hours):
    setting, _ = PlatformSetting.objects.get_or_create(
        key=STORY_EXPIRY_KEY,
        defaults={
            "value": hours,
            "value_type": "decimal",
            "label": "Story duration (hours)",
        },
    )
    if setting.value != hours:
        setting.value = hours
        setting.save(update_fields=["value", "updated_at"])


class AdminDiscoverySettingsView(views.APIView):
    permission_classes = (permissions.IsAuthenticated, HasStaffPermission)
    required_staff_permission = "manage_discovery"

    def get(self, request):
        return Response(_settings_payload(_config()))

    def patch(self, request):
        config = _config()
        if not isinstance(request.data, dict):
            raise ValidationError({"detail": "Send a settings object."})
        serializer = DiscoverySettingsSerializer(data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        allowed = set(serializer.fields)
        unknown = sorted(set(request.data) - allowed)
        if unknown:
            raise ValidationError({
                "detail": f"Unknown settings: {', '.join(unknown)}.",
            })
        if not serializer.validated_data:
            raise ValidationError({"detail": "Provide at least one setting."})

        data = dict(serializer.validated_data)
        story_hours = data.pop("story_expiry_hours", None)

        if any(field in data for field in TRENDING_WEIGHT_FIELDS):
            values = {
                field: float(data.get(field, getattr(config, field)))
                for field in TRENDING_WEIGHT_FIELDS
            }
            total = sum(value for value in values.values() if value > 0)
            if total <= 0:
                raise ValidationError({
                    "trending_engagement_weight": (
                        "At least one trending weight must be greater than zero."
                    ),
                })
            for field, value in values.items():
                data[field] = round(max(0.0, value) / total, 6)

        changes = {}
        for field, value in data.items():
            previous = getattr(config, field)
            if previous != value:
                changes[field] = {"from": previous, "to": value}
                setattr(config, field, value)
        if changes:
            config.save()

        if story_hours is not None and _story_duration() != story_hours:
            changes["story_expiry_hours"] = {
                "from": _story_duration(), "to": story_hours,
            }
            _set_story_duration(story_hours)

        if changes:
            log_audit(
                request.user,
                action="discovery_settings_updated",
                action_group="staff",
                resource_type="discovery_config",
                resource_id=config.pk,
                description="Updated discovery settings.",
                details={"changes": changes},
                request=request,
            )
        return Response(_settings_payload(_config()))


class AdminDiscoveryAnalyticsView(views.APIView):
    permission_classes = (permissions.IsAuthenticated, HasStaffPermission)
    required_staff_permission = "view_reports"

    def get(self, request):
        raw = request.query_params.get("days") or 30
        try:
            days = int(raw)
        except (TypeError, ValueError):
            raise ValidationError({"days": "Must be a whole number of days."})
        if not 1 <= days <= MAX_ANALYTICS_DAYS:
            raise ValidationError({
                "days": f"Must be between 1 and {MAX_ANALYTICS_DAYS}."
            })
        return Response(analytics.discovery_report(days))


class AdminDiscoveryRankingComparisonView(views.APIView):
    """Read-only old-vs-new Feed order comparison (Section 20).

    Serves the same live candidates twice: once in the original newest-first
    order and once through the current ranking configuration. Nothing is
    written, cached or served to ordinary users, so an administrator can
    review the reordering before raising the rollout share.
    """

    permission_classes = (permissions.IsAuthenticated, HasStaffPermission)
    required_staff_permission = "view_reports"

    @staticmethod
    def _overlap(legacy, ranked, k):
        if k <= 0 or not legacy or not ranked:
            return 0.0
        left = {demand.id for demand in legacy[:k]}
        right = {demand.id for demand in ranked[:k]}
        return round(len(left & right) / k, 4)

    @staticmethod
    def _payload(rows):
        return [{"id": demand.id, "title": demand.title} for demand in rows]

    def get(self, request):
        tab = (request.query_params.get("tab") or "for-you").strip()
        if tab not in ranking.FEED_TABS:
            raise ValidationError({
                "tab": f"Must be one of {', '.join(ranking.FEED_TABS)}."
            })

        raw_category = (request.query_params.get("category") or "").strip()
        if raw_category and not raw_category.isdigit():
            raise ValidationError({"category": "Category must be an id."})
        category_id = int(raw_category) if raw_category else None

        budget = (request.query_params.get("budget") or "").strip()
        if budget and budget not in ranking.BUDGET_BANDS:
            raise ValidationError({"budget": "Must be low, mid or high."})

        ordering = (request.query_params.get("ordering") or "").strip()
        if ordering not in ("", "created_at", "-offer_count"):
            ordering = ""

        raw_limit = request.query_params.get("limit") or 25
        try:
            limit = int(raw_limit)
        except (TypeError, ValueError):
            raise ValidationError({"limit": "Must be a whole number."})
        if not 1 <= limit <= 100:
            raise ValidationError({"limit": "Must be between 1 and 100."})

        location = (request.query_params.get("location") or "").strip()
        if tab == "nearby" and not location:
            location = scoring.profile_location(request.user)

        config, legacy, ranked = ranking.comparison_orders(
            request.user,
            tab=tab,
            category_id=category_id,
            location=location,
            budget=budget,
            search=(request.query_params.get("search") or "").strip()[:120],
            ordering=ordering,
            limit=limit,
        )
        legacy_by_id = {demand.id: index for index, demand in enumerate(legacy)}
        shared = set(legacy_by_id) & {demand.id for demand in ranked}
        rank_changed = sum(
            1 for index, demand in enumerate(ranked)
            if demand.id in legacy_by_id and legacy_by_id[demand.id] != index
        )

        return Response({
            "viewer_role": ranking.viewer_role(request.user),
            "tab": tab,
            "served_mode": ranking.feed_mode(request.user, config),
            "ranking_enabled": bool(config.ranking_enabled),
            "rollout_percent": int(config.ranking_rollout_percent or 0),
            "candidate_count": len(set(legacy_by_id) | {row.id for row in ranked}),
            "limit": limit,
            "metrics": {
                "shared": len(shared),
                "overlap_at_10": self._overlap(legacy, ranked, min(10, limit)),
                "overlap_at_25": self._overlap(legacy, ranked, min(25, limit)),
                "rank_changed": rank_changed,
            },
            "legacy": self._payload(legacy),
            "ranked": self._payload(ranked),
        })


# ── Moderation ───────────────────────────────────────────────────────────────


def _report_payload(content, report):
    if content == "story":
        target = report.story
        return {
            "id": report.pk,
            "content": "story",
            "reason": report.reason,
            "details": report.details,
            "status": report.status,
            "created_at": report.created_at,
            "reviewed_at": report.reviewed_at,
            "reviewed_by": (
                report.reviewed_by.email if report.reviewed_by_id else ""
            ),
            "resolution_note": report.resolution_note,
            "reporter": report.reporter.email,
            "target": {
                "id": target.pk,
                "label": target.body[:120] or "Story",
                "creator": target.creator.email,
                "demand": target.demand_id,
                "demand_title": target.demand.title,
                "demand_status": target.demand.status,
                "moderation_status": target.moderation_status,
                "is_deleted": target.is_deleted,
            },
        }
    target = report.reel
    return {
        "id": report.pk,
        "content": "reel",
        "reason": report.reason,
        "details": report.details,
        "status": report.status,
        "created_at": report.created_at,
        "reviewed_at": report.reviewed_at,
        "reviewed_by": report.reviewed_by.email if report.reviewed_by_id else "",
        "resolution_note": report.resolution_note,
        "reporter": report.reporter.email,
        "target": {
            "id": target.pk,
            "label": target.caption[:120] or "Reel",
            "creator": target.creator.email,
            "demand": target.demand_id,
            "demand_title": target.demand.title,
            "demand_status": target.demand.status,
            "moderation_status": target.moderation_status,
            "is_deleted": target.is_deleted,
        },
    }


def _content_model(content):
    if content == "story":
        from stories.models import Story

        return Story
    if content == "reel":
        from reels.models import Reel

        return Reel
    raise ValidationError({"content": "Must be story or reel."})


class AdminDiscoveryReportListView(views.APIView):
    permission_classes = (permissions.IsAuthenticated, HasStaffPermission)
    required_staff_permission = "moderate_content"

    def get(self, request):
        from reels.models import ReelReport
        from stories.models import StoryReport

        content = (request.query_params.get("content") or "all").strip()
        state = (request.query_params.get("status") or "").strip()
        if content not in ("all", "story", "reel"):
            raise ValidationError({"content": "Must be all, story or reel."})
        if state and state not in ("pending", "reviewed", "actioned"):
            raise ValidationError({"status": "Unknown report status."})

        results = []
        if content in ("all", "story"):
            qs = StoryReport.objects.select_related(
                "story__creator", "story__demand", "reporter", "reviewed_by",
            )
            if state:
                qs = qs.filter(status=state)
            results.extend(
                _report_payload("story", report)
                for report in qs.order_by("-created_at")[:200]
            )
        if content in ("all", "reel"):
            qs = ReelReport.objects.select_related(
                "reel__creator", "reel__demand", "reporter", "reviewed_by",
            )
            if state:
                qs = qs.filter(status=state)
            results.extend(
                _report_payload("reel", report)
                for report in qs.order_by("-created_at")[:200]
            )
        results.sort(key=lambda row: row["created_at"], reverse=True)
        return Response({
            "count": len(results),
            "results": results,
            "reasons": sorted({row["reason"] for row in results}),
        })


class AdminDiscoveryReportReviewView(views.APIView):
    permission_classes = (permissions.IsAuthenticated, HasStaffPermission)
    required_staff_permission = "moderate_content"

    def post(self, request, content, pk):
        from reels.models import ReelReport
        from stories.models import StoryReport

        _content_model(content)
        serializer = ReportReviewSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        action = serializer.validated_data["action"]
        note = serializer.validated_data.get("note", "")

        model = StoryReport if content == "story" else ReelReport
        related = "story__demand" if content == "story" else "reel__demand"
        report = get_object_or_404(
            model.objects.select_related(related), pk=pk,
        )
        if report.status != model.Status.PENDING and action == "dismiss":
            raise ValidationError({"detail": "This report has already been reviewed."})

        target = report.story if content == "story" else report.reel
        report.status = (
            model.Status.REVIEWED if action == "dismiss" else model.Status.ACTIONED
        )
        report.reviewed_by = request.user
        report.reviewed_at = timezone.now()
        report.resolution_note = note
        report.save(update_fields=[
            "status", "reviewed_by", "reviewed_at", "resolution_note",
        ])

        if action == "remove":
            # Suspension hides the content everywhere while preserving it for
            # review and appeals; a separate "remove" action soft-deletes.
            target.moderation_status = target.ModerationStatus.SUSPENDED
            target.save(update_fields=["moderation_status", "updated_at"])

        log_audit(
            request.user,
            action=f"{content}_report_{action}",
            action_group="moderation",
            resource_type=content,
            resource_id=target.pk,
            resource_ref=str(target.pk),
            description=f"{action.title()} reported {content}.",
            details={"report": report.pk, "note": note},
            request=request,
        )
        return Response(_report_payload(content, report))


class AdminDiscoveryContentActionView(views.APIView):
    permission_classes = (permissions.IsAuthenticated, HasStaffPermission)
    required_staff_permission = "moderate_content"

    def post(self, request, content, pk):
        model = _content_model(content)
        serializer = ContentActionSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        action = serializer.validated_data["action"]
        note = serializer.validated_data.get("note", "")

        target = get_object_or_404(model, pk=pk)
        if action == "suspend":
            target.moderation_status = model.ModerationStatus.SUSPENDED
            fields = ["moderation_status", "updated_at"]
        elif action == "restore":
            target.moderation_status = model.ModerationStatus.APPROVED
            fields = ["moderation_status", "updated_at"]
        else:
            target.moderation_status = model.ModerationStatus.SUSPENDED
            target.is_deleted = True
            target.deleted_at = timezone.now()
            fields = ["moderation_status", "is_deleted", "deleted_at", "updated_at"]
        target.save(update_fields=fields)

        log_audit(
            request.user,
            action=f"{content}_{action}",
            action_group="moderation",
            resource_type=content,
            resource_id=target.pk,
            resource_ref=str(target.pk),
            description=f"{action.title()}d {content}.",
            details={"note": note},
            request=request,
        )
        return Response({
            "content": content,
            "id": target.pk,
            "action": action,
            "moderation_status": target.moderation_status,
            "is_deleted": target.is_deleted,
        })


class AdminDiscoveryUnavailableContentView(views.APIView):
    permission_classes = (permissions.IsAuthenticated, HasStaffPermission)
    required_staff_permission = "moderate_content"

    def get(self, request):
        from reels.models import Reel
        from stories.models import Story
        from marketplace.models import BuyerRequest

        demand_unavailable = ~Q(
            demand__status=BuyerRequest.Status.OPEN,
            demand__is_public=True,
            demand__moderation_status=BuyerRequest.ModerationStatus.APPROVED,
        )
        now = timezone.now()
        results = []
        for content, model in (("story", Story), ("reel", Reel)):
            rows = model.objects.select_related("creator", "demand").filter(
                is_deleted=False,
            ).filter(demand_unavailable).order_by("-created_at")[:100]
            for row in rows:
                reasons = []
                if row.demand.status != BuyerRequest.Status.OPEN:
                    reasons.append(f"demand {row.demand.status}")
                if not row.demand.is_public:
                    reasons.append("demand not public")
                if row.demand.moderation_status != BuyerRequest.ModerationStatus.APPROVED:
                    reasons.append("demand not approved")
                results.append({
                    "content": content,
                    "id": row.pk,
                    "creator": row.creator.email,
                    "demand": row.demand_id,
                    "demand_title": row.demand.title,
                    "demand_status": row.demand.status,
                    "moderation_status": row.moderation_status,
                    "created_at": row.created_at,
                    "reasons": reasons,
                })
        return Response({
            "count": len(results),
            "results": results,
            "note": "These items are no longer promoted as current opportunities.",
        })


class AdminDiscoverySuspiciousEngagementView(views.APIView):
    """Flag-only view of engagement that looks implausible for review."""

    permission_classes = (permissions.IsAuthenticated, HasStaffPermission)
    required_staff_permission = "moderate_content"

    def get(self, request):
        from reels.models import Reel, ReelReaction, ReelSave, ReelShare
        from stories.models import Story, StoryReaction

        raw = request.query_params.get("days") or MODERATION_WINDOW_DAYS
        try:
            days = int(raw)
        except (TypeError, ValueError):
            raise ValidationError({"days": "Must be a whole number of days."})
        if not 1 <= days <= MAX_ANALYTICS_DAYS:
            raise ValidationError({
                "days": f"Must be between 1 and {MAX_ANALYTICS_DAYS}."
            })
        since = timezone.now() - timedelta(days=days)

        reels = []
        for reel in Reel.objects.filter(is_deleted=False, created_at__gte=since)[:500]:
            views = reel.views.aggregate(
                total=Count("id"),
                completed=Count("id", filter=Q(completed=True)),
            )
            view_count = views["total"] or 0
            if view_count < SUSPICIOUS_VIEW_FLOOR:
                continue
            watched_ms = sum(reel.views.values_list("watched_ms", flat=True))
            completion_rate = round((views["completed"] or 0) * 100.0 / view_count, 1)
            average_watched_ms = round(watched_ms / view_count)
            interactions = (
                ReelReaction.objects.filter(reel=reel).count()
                + ReelSave.objects.filter(reel=reel).count()
                + ReelShare.objects.filter(reel=reel).count()
            )
            flags = []
            if completion_rate < 5.0:
                flags.append("views_without_completion")
            if average_watched_ms < 1000:
                flags.append("views_without_watch_time")
            if interactions == 0:
                flags.append("high_views_no_interactions")
            if not flags:
                continue
            reels.append({
                "id": reel.pk,
                "creator": reel.creator.email,
                "demand": reel.demand_id,
                "views": view_count,
                "completion_rate": completion_rate,
                "average_watched_ms": average_watched_ms,
                "interactions": interactions,
                "flags": flags,
            })

        stories = []
        for story in Story.objects.filter(is_deleted=False, created_at__gte=since)[:500]:
            view_count = story.views.count()
            if view_count < 50:
                continue
            interactions = StoryReaction.objects.filter(story=story).count()
            if interactions == 0:
                stories.append({
                    "id": story.pk,
                    "creator": story.creator.email,
                    "demand": story.demand_id,
                    "views": view_count,
                    "interactions": 0,
                    "flags": ["high_views_no_reactions"],
                })

        reels.sort(key=lambda row: row["views"], reverse=True)
        stories.sort(key=lambda row: row["views"], reverse=True)
        return Response({
            "window_days": days,
            "note": (
                "Flags are review signals, not proof of manipulation. "
                "Deduplication already limits repeated impressions per actor."
            ),
            "reels": reels[:100],
            "stories": stories[:100],
        })
