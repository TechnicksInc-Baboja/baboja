import mimetypes
import os

from django.contrib.auth.models import AnonymousUser
from django.core import signing
from django.db import transaction
from django.http import FileResponse, Http404
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import generics, permissions, status
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from accounts.permissions import has_staff_permission
from discovery.models import DiscoveryConfig
from marketplace.models import BuyerRequest

from .models import Story, StoryHide, StoryMedia, StoryReaction, StoryReport, StoryView
from .serializers import StoryReportSerializer, StorySerializer
from .services import (
    MAX_MEDIA_PER_STORY,
    expires_at_from,
    expiry_hours,
    is_visible_to,
    ranked_feed,
    read_story_media_token,
    story_queryset,
    validate_media,
)

MAX_BODY_LENGTH = 500


def _stories_enabled():
    return bool(DiscoveryConfig.load().stories_enabled)


def _get_viewable_story(request, pk):
    if not _stories_enabled():
        raise PermissionDenied("Stories are temporarily unavailable.")
    story = get_object_or_404(
        story_queryset(request.user).filter(is_deleted=False), pk=pk,
    )
    if not is_visible_to(story, request.user):
        raise Http404()
    return story


def _reload_story(request, pk):
    return story_queryset(request.user).filter(is_deleted=False).get(pk=pk)


class StoryListCreateView(generics.GenericAPIView):
    """Ranked Story feed (GET) and buyer Story creation (POST)."""

    serializer_class = StorySerializer
    permission_classes = (permissions.IsAuthenticated,)
    throttle_scope = "story_create"

    def get_throttles(self):
        if self.request.method == "POST":
            return [ScopedRateThrottle()]
        return []

    def get(self, request):
        enabled = DiscoveryConfig.load().stories_enabled
        stories = ranked_feed(request.user) if enabled else []
        page = self.paginate_queryset(stories)
        if page is not None:
            data = self.get_serializer(page, many=True).data
            response = self.get_paginated_response(data)
            response.data["expiry_hours"] = expiry_hours()
            response.data["enabled"] = enabled
            return response
        return Response({
            "results": self.get_serializer(stories, many=True).data,
            "expiry_hours": expiry_hours(),
            "enabled": enabled,
        })

    def post(self, request):
        user = request.user
        if not DiscoveryConfig.load().stories_enabled:
            raise PermissionDenied("Stories are temporarily unavailable.")
        if not user.is_buyer:
            raise PermissionDenied("Only buyer accounts can create Stories.")

        body = (request.data.get("body") or "").strip()
        if len(body) > MAX_BODY_LENGTH:
            raise ValidationError({"body": f"Keep Story text under {MAX_BODY_LENGTH} characters."})

        raw_demand = request.data.get("demand") or request.data.get("demand_id")
        try:
            demand_id = int(raw_demand)
        except (TypeError, ValueError):
            raise ValidationError({"demand": "Choose one of your demands for this Story."})

        demand = get_object_or_404(BuyerRequest, pk=demand_id, buyer=user)
        if demand.moderation_status != BuyerRequest.ModerationStatus.APPROVED:
            raise ValidationError({
                "demand": "This demand cannot be promoted right now. Choose an approved demand."
            })

        uploads = (
            request.FILES.getlist("media")
            or request.FILES.getlist("media[]")
            or request.FILES.getlist("file")
        )
        if not body and not uploads:
            raise ValidationError({"detail": "Add text, an image or a video to your Story."})
        if len(uploads) > MAX_MEDIA_PER_STORY:
            raise ValidationError({"media": f"Attach at most {MAX_MEDIA_PER_STORY} files."})

        media_types = [validate_media(upload) for upload in uploads]

        with transaction.atomic():
            story = Story.objects.create(
                creator=user,
                demand=demand,
                body=body,
                expires_at=expires_at_from(),
            )
            for upload, media_type in zip(uploads, media_types):
                StoryMedia.objects.create(story=story, media_type=media_type, file=upload)

        story = _reload_story(request, story.pk)
        return Response(
            self.get_serializer(story).data, status=status.HTTP_201_CREATED,
        )


class StoryMineView(APIView):
    """The creator's own Story history, including expired Stories."""

    permission_classes = (permissions.IsAuthenticated,)

    def get(self, request):
        stories = list(
            story_queryset(request.user)
            .filter(creator=request.user, is_deleted=False)
            .order_by("-created_at")[:100]
        )
        return Response({
            "count": len(stories),
            "results": StorySerializer(
                stories, many=True, context={"request": request},
            ).data,
            "expiry_hours": expiry_hours(),
        })


class StoryDetailView(APIView):
    permission_classes = (permissions.IsAuthenticated,)

    def get(self, request, pk):
        story = _get_viewable_story(request, pk)
        return Response(StorySerializer(story, context={"request": request}).data)

    def delete(self, request, pk):
        story = get_object_or_404(Story, pk=pk)
        if story.is_deleted:
            raise Http404()
        if story.creator_id != request.user.pk and not has_staff_permission(request.user, "moderate_content"):
            raise PermissionDenied("Only the Story owner can delete it.")
        Story.objects.filter(pk=story.pk).update(
            is_deleted=True, deleted_at=timezone.now(),
        )
        return Response(status=status.HTTP_204_NO_CONTENT)


class StoryMediaFileView(APIView):
    """Serve Story media from a signed, expiring link.

    The public media tree refuses this path, so a file is only reachable when
    the API issued a token for the viewer who may see the Story. Deleted,
    suspended, expired and blocked-creator Stories stay inaccessible even
    through an old token.
    """

    permission_classes = (permissions.AllowAny,)
    authentication_classes = ()

    def get(self, request, pk):
        token = request.query_params.get("token", "")
        try:
            payload = read_story_media_token(token)
        except signing.BadSignature as exc:
            raise PermissionDenied(
                "This media link is invalid or has expired."
            ) from exc
        if payload.get("media_id") != pk:
            raise PermissionDenied("This media link is invalid or has expired.")

        media = get_object_or_404(
            StoryMedia.objects.select_related("story", "story__creator", "story__demand"),
            pk=pk,
        )
        story = media.story
        if not _stories_enabled():
            raise Http404()
        viewer_id = payload.get("viewer_id")
        viewer = AnonymousUser()
        if viewer_id is not None:
            from accounts.models import User

            viewer = User.objects.filter(pk=viewer_id).first() or AnonymousUser()
        if not is_visible_to(story, viewer) or not media.file:
            raise Http404()

        content_type, _ = mimetypes.guess_type(media.file.name)
        return FileResponse(
            media.file.open("rb"),
            content_type=content_type or "application/octet-stream",
            filename=os.path.basename(media.file.name),
        )


class StoryViewCreateView(APIView):
    permission_classes = (permissions.IsAuthenticated,)
    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = "story_action"

    def post(self, request, pk):
        story = _get_viewable_story(request, pk)
        if story.creator_id != request.user.pk:
            StoryView.objects.get_or_create(story=story, viewer=request.user)
        return Response({
            "viewed": True,
            "view_count": story.views.count(),
        })


class StoryReactionView(APIView):
    permission_classes = (permissions.IsAuthenticated,)
    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = "story_action"

    def post(self, request, pk):
        story = _get_viewable_story(request, pk)
        if story.creator_id == request.user.pk:
            raise ValidationError({"detail": "You cannot react to your own Story."})
        reaction = request.data.get("reaction") or StoryReaction.Kind.LIKE
        if reaction not in StoryReaction.Kind.values:
            raise ValidationError({"reaction": "Unsupported reaction."})
        StoryReaction.objects.update_or_create(
            story=story, user=request.user, defaults={"reaction": reaction},
        )
        return Response({
            "my_reaction": reaction,
            "reaction_count": story.reactions.count(),
        })

    def delete(self, request, pk):
        story = _get_viewable_story(request, pk)
        StoryReaction.objects.filter(story=story, user=request.user).delete()
        return Response({
            "my_reaction": None,
            "reaction_count": story.reactions.count(),
        })


class StoryHideView(APIView):
    permission_classes = (permissions.IsAuthenticated,)
    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = "story_action"

    def post(self, request, pk):
        story = _get_viewable_story(request, pk)
        if story.creator_id == request.user.pk:
            raise ValidationError({"detail": "You cannot hide your own Story."})
        _, created = StoryHide.objects.get_or_create(story=story, user=request.user)
        return Response(
            {"hidden": True},
            status=status.HTTP_201_CREATED if created else status.HTTP_200_OK,
        )

    def delete(self, request, pk):
        story = _get_viewable_story(request, pk)
        StoryHide.objects.filter(story=story, user=request.user).delete()
        return Response({"hidden": False})


class StoryReportView(APIView):
    permission_classes = (permissions.IsAuthenticated,)
    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = "story_report"

    def post(self, request, pk):
        story = _get_viewable_story(request, pk)
        if story.creator_id == request.user.pk:
            raise ValidationError({"detail": "You cannot report your own Story."})
        reason = request.data.get("reason")
        if reason not in StoryReport.Reason.values:
            raise ValidationError({"reason": "Choose a valid report reason."})
        details = (request.data.get("details") or "").strip()[:500]
        report, created = StoryReport.objects.get_or_create(
            story=story, reporter=request.user,
            defaults={"reason": reason, "details": details},
        )
        if not created:
            raise ValidationError({"detail": "You already reported this Story."})
        return Response(
            StoryReportSerializer(report).data,
            status=status.HTTP_201_CREATED,
        )
