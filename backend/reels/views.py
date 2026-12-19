import mimetypes
import os
import re
from datetime import timedelta

from django.contrib.auth.models import AnonymousUser
from django.core import signing
from django.db import transaction
from django.http import FileResponse, Http404, HttpResponse, StreamingHttpResponse
from django.shortcuts import get_object_or_404
from django.utils import timezone
from django.utils.http import content_disposition_header
from rest_framework import generics, permissions, status
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from accounts.permissions import has_staff_permission
from marketplace.models import BuyerRequest

from .models import (
    Reel,
    ReelComment,
    ReelReaction,
    ReelReport,
    ReelSave,
    ReelShare,
    ReelView,
)
from .serializers import ReelCommentSerializer, ReelReportSerializer, ReelSerializer
from .services import (
    MIN_VIEW_MS,
    ensure_reel_comment_access,
    get_reel_expiry_hours,
    get_reel_comment_access_fee,
    get_reel_comment_access_hours,
    get_reel_comment_access,
    get_reel_seller_post_fee,
    is_visible_to,
    parse_duration_ms,
    ranked_feed,
    read_reel_media_token,
    reel_limits,
    reel_queryset,
    validate_thumbnail,
    validate_video,
)

MAX_CAPTION_LENGTH = 300


def _file_chunks(file_obj, start, length):
    try:
        file_obj.seek(start)
        remaining = length
        while remaining:
            chunk = file_obj.read(min(64 * 1024, remaining))
            if not chunk:
                break
            remaining -= len(chunk)
            yield chunk
    finally:
        file_obj.close()


def _video_response(request, field, content_type):
    file_obj = field.open("rb")
    file_obj.seek(0, os.SEEK_END)
    size = file_obj.tell()
    file_obj.seek(0)
    filename = os.path.basename(field.name)
    range_header = request.headers.get("Range")
    match = re.fullmatch(r"bytes=(\d*)-(\d*)", range_header.strip()) if range_header else None

    if not match or not any(match.groups()):
        response = FileResponse(file_obj, content_type=content_type, filename=filename)
        response["Accept-Ranges"] = "bytes"
        return response

    first, last = match.groups()
    try:
        if first:
            start = int(first)
            end = int(last) if last else size - 1
        else:
            suffix_length = int(last)
            start = max(size - suffix_length, 0) if suffix_length else size
            end = size - 1
    except ValueError:
        response = FileResponse(file_obj, content_type=content_type, filename=filename)
        response["Accept-Ranges"] = "bytes"
        return response

    if size == 0 or start >= size or end < start:
        file_obj.close()
        response = HttpResponse(status=416, content_type=content_type)
        response["Accept-Ranges"] = "bytes"
        response["Content-Range"] = f"bytes */{size}"
        return response

    end = min(end, size - 1)
    length = end - start + 1
    response = StreamingHttpResponse(
        _file_chunks(file_obj, start, length),
        status=206,
        content_type=content_type,
    )
    response["Accept-Ranges"] = "bytes"
    response["Content-Length"] = str(length)
    response["Content-Range"] = f"bytes {start}-{end}/{size}"
    response["Content-Disposition"] = content_disposition_header(False, filename)
    return response


def _reels_enabled():
    return bool(reel_limits()["enabled"])


def _get_viewable_reel(request, pk):
    if not _reels_enabled():
        raise PermissionDenied("Reels are temporarily unavailable.")
    reel = get_object_or_404(
        reel_queryset(request.user).filter(is_deleted=False), pk=pk,
    )
    if not is_visible_to(reel, request.user):
        raise Http404()
    return reel


def _reload_reel(request, pk):
    return reel_queryset(request.user).filter(
        is_deleted=False,
        expires_at__gt=timezone.now(),
    ).get(pk=pk)


class ReelListCreateView(generics.GenericAPIView):
    """Ranked Reels feed (GET) and buyer Reel creation (POST)."""

    serializer_class = ReelSerializer
    permission_classes = (permissions.IsAuthenticated,)
    throttle_scope = "reel_create"

    def get_throttles(self):
        if self.request.method == "POST":
            return [ScopedRateThrottle()]
        return []

    def get(self, request):
        limits = reel_limits()
        reels = ranked_feed(request.user) if limits["enabled"] else []
        page = self.paginate_queryset(reels)
        if page is not None:
            data = self.get_serializer(page, many=True).data
            response = self.get_paginated_response(data)
            response.data.update(self._feed_meta())
            return response
        return Response({
            "results": self.get_serializer(reels, many=True).data,
            **self._feed_meta(),
        })

    @staticmethod
    def _feed_meta():
        limits = reel_limits()
        return {
            "enabled": limits["enabled"],
            "max_duration_ms": limits["max_duration_ms"],
            "max_duration_seconds": limits["max_duration_seconds"],
            "max_video_bytes": limits["max_video_bytes"],
            "max_video_mb": limits["max_video_mb"],
            "allowed_video_formats": list(limits["formats"]),
            "seller_post_fee": str(get_reel_seller_post_fee()),
            "reel_duration_hours": get_reel_expiry_hours(),
            "seller_reel_duration_hours": get_reel_expiry_hours(),
            "comment_access_fee": str(get_reel_comment_access_fee()),
            "comment_access_hours": get_reel_comment_access_hours(),
        }

    def post(self, request):
        user = request.user
        if not reel_limits()["enabled"]:
            raise PermissionDenied("Reels are temporarily unavailable.")
        if not user.is_buyer:
            if user.is_seller:
                raise PermissionDenied("Sellers can view buyer Reels but cannot post Reels.")
            raise PermissionDenied("Only buyer accounts can create Reels.")

        caption = (request.data.get("caption") or "").strip()
        if len(caption) > MAX_CAPTION_LENGTH:
            raise ValidationError({
                "caption": f"Keep the caption under {MAX_CAPTION_LENGTH} characters."
            })

        demand = None
        raw_demand = request.data.get("demand") or request.data.get("demand_id")
        try:
            demand_id = int(raw_demand)
        except (TypeError, ValueError):
            raise ValidationError({
                "demand": "Choose one of your demands for this Reel."
            })
        demand = get_object_or_404(BuyerRequest, pk=demand_id, buyer=user)
        if demand.moderation_status != BuyerRequest.ModerationStatus.APPROVED:
            raise ValidationError({
                "demand": (
                    "This demand cannot be promoted right now. "
                    "Choose an approved demand."
                )
            })

        upload = (
            request.FILES.get("video")
            or request.FILES.get("file")
        )
        if not upload:
            raise ValidationError({"video": "A Reel needs a short video."})
        validate_video(upload)

        duration_ms = parse_duration_ms(request.data.get("duration_ms"), upload)

        now = timezone.now()
        expires_at = now + timedelta(hours=get_reel_expiry_hours())
        with transaction.atomic():
            reel = Reel.objects.create(
                creator=user,
                demand=demand,
                caption=caption,
                video=upload,
                duration_ms=duration_ms,
                expires_at=expires_at,
                created_at=now,
            )

        reel = _reload_reel(request, reel.pk)
        return Response(
            self.get_serializer(reel).data, status=status.HTTP_201_CREATED,
        )


class ReelMineView(APIView):
    """The buyer's own unexpired Reels, including unavailable demands."""

    permission_classes = (permissions.IsAuthenticated,)

    def get(self, request):
        if request.user.is_seller and not request.user.is_buyer:
            raise PermissionDenied("Sellers can only view buyer Reels.")
        reels = list(
            reel_queryset(request.user)
            .filter(
                creator=request.user,
                is_deleted=False,
                expires_at__gt=timezone.now(),
            )
            .order_by("-created_at")[:100]
        )
        return Response({
            "count": len(reels),
            "results": ReelSerializer(
                reels, many=True, context={"request": request},
            ).data,
        })


class ReelCommentAccessView(APIView):
    permission_classes = (permissions.IsAuthenticated,)

    def get(self, request):
        access = get_reel_comment_access(request.user)
        wallet = getattr(request.user, "wallet", None)
        return Response({
            "has_access": access is not None,
            "expires_at": access.expires_at if access else None,
            "fee": str(get_reel_comment_access_fee()),
            "duration_hours": get_reel_comment_access_hours(),
            "balance": str(wallet.balance) if wallet else "0.00",
        })

    def post(self, request):
        if not _reels_enabled():
            raise PermissionDenied("Reels are temporarily unavailable.")
        result = ensure_reel_comment_access(request.user)
        if not result["has_access"]:
            return Response(
                result,
                status=result.get("status_code", status.HTTP_402_PAYMENT_REQUIRED),
            )
        return Response(result, status=status.HTTP_200_OK)


class ReelCommentListCreateView(APIView):
    permission_classes = (permissions.IsAuthenticated,)
    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = "reel_action"

    def get(self, request, pk):
        reel = _get_viewable_reel(request, pk)
        comments = list(
            reel.comments.select_related("user").order_by("-created_at")[:100]
        )
        return Response({
            "count": reel.comments.count(),
            "results": ReelCommentSerializer(comments, many=True).data,
        })

    def post(self, request, pk):
        reel = _get_viewable_reel(request, pk)
        content = (request.data.get("content") or "").strip()
        if not content:
            raise ValidationError({"content": "Write a comment before posting."})
        if len(content) > 1000:
            raise ValidationError({"content": "Comments must be 1000 characters or fewer."})

        if (
            reel.creator.is_buyer
            and reel.creator_id != request.user.pk
            and get_reel_comment_access(request.user) is None
        ):
            return Response({
                "code": "reel_comment_access_required",
                "detail": (
                    f"Pay ₦{get_reel_comment_access_fee()} once to comment on "
                    f"buyer Reels for {get_reel_comment_access_hours()} hours."
                ),
                "fee": str(get_reel_comment_access_fee()),
                "duration_hours": get_reel_comment_access_hours(),
            }, status=status.HTTP_402_PAYMENT_REQUIRED)

        comment = ReelComment.objects.create(
            reel=reel, user=request.user, content=content,
        )
        return Response({
            **ReelCommentSerializer(comment).data,
            "comment_count": reel.comments.count(),
        }, status=status.HTTP_201_CREATED)


class ReelDetailView(APIView):
    permission_classes = (permissions.IsAuthenticated,)

    def get(self, request, pk):
        reel = _get_viewable_reel(request, pk)
        return Response(ReelSerializer(reel, context={"request": request}).data)

    def delete(self, request, pk):
        reel = get_object_or_404(Reel, pk=pk)
        if reel.is_deleted:
            raise Http404()
        if reel.creator_id != request.user.pk and not has_staff_permission(request.user, "moderate_content"):
            raise PermissionDenied("Only the Reel owner can delete it.")
        Reel.objects.filter(pk=reel.pk).update(
            is_deleted=True, deleted_at=timezone.now(),
        )
        return Response(status=status.HTTP_204_NO_CONTENT)


class ReelMediaFileView(APIView):
    """Serve a Reel video/poster from a signed, expiring link.

    The public media tree refuses this path; a token is only issued by a
    serializer for a viewer who can already see the Reel. Deleted, suspended,
    blocked or no-longer-visible Reels return 404 even with an old token.
    """

    permission_classes = (permissions.AllowAny,)
    authentication_classes = ()

    def get(self, request, pk, kind):
        if kind not in ("video", "thumbnail"):
            raise Http404()
        token = request.query_params.get("token", "")
        try:
            payload = read_reel_media_token(token)
        except signing.BadSignature as exc:
            raise PermissionDenied(
                "This media link is invalid or has expired."
            ) from exc
        if payload.get("reel_id") != pk or payload.get("kind") != kind:
            raise PermissionDenied("This media link is invalid or has expired.")

        reel = get_object_or_404(
            Reel.objects.select_related("creator", "demand"), pk=pk,
        )
        if not _reels_enabled():
            raise Http404()
        viewer_id = payload.get("viewer_id")
        viewer = AnonymousUser()
        if viewer_id is not None:
            from accounts.models import User

            viewer = User.objects.filter(pk=viewer_id).first() or AnonymousUser()
        if not is_visible_to(reel, viewer):
            raise Http404()

        field = reel.video if kind == "video" else reel.thumbnail
        if not field:
            raise Http404()
        content_type, _ = mimetypes.guess_type(field.name)
        if kind == "video":
            return _video_response(
                request, field, content_type or "application/octet-stream",
            )
        return FileResponse(
            field.open("rb"),
            content_type=content_type or "application/octet-stream",
            filename=os.path.basename(field.name),
        )


class ReelThumbnailView(APIView):
    """Attach the poster frame generated by the uploader (owner only)."""

    permission_classes = (permissions.IsAuthenticated,)
    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = "reel_action"

    def post(self, request, pk):
        reel = get_object_or_404(
            Reel,
            pk=pk,
            is_deleted=False,
            expires_at__gt=timezone.now(),
        )
        if reel.creator_id != request.user.pk:
            raise PermissionDenied("Only the Reel owner can set its poster.")
        upload = (
            request.FILES.get("thumbnail")
            or request.FILES.get("image")
            or request.FILES.get("file")
        )
        if not upload:
            raise ValidationError({"thumbnail": "Choose a poster image."})
        validate_thumbnail(upload)

        old = reel.thumbnail.name if reel.thumbnail else ""
        reel.thumbnail = upload
        reel.save(update_fields=["thumbnail", "updated_at"])
        if old and old != reel.thumbnail.name:
            reel.thumbnail.storage.delete(old)

        return Response(
            ReelSerializer(reel, context={"request": request}).data,
            status=status.HTTP_200_OK,
        )


class ReelViewCreateView(APIView):
    """Record actual playback progress, not just an open.

    ``watched_ms`` only grows and ``completed`` only turns on, so rewatching
    or a late duplicate report cannot lower a Reel's signals.
    """

    permission_classes = (permissions.IsAuthenticated,)
    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = "reel_action"

    def post(self, request, pk):
        reel = _get_viewable_reel(request, pk)
        if reel.creator_id == request.user.pk:
            return Response({
                "recorded": False,
                "view_count": reel.views.filter(watched_ms__gte=MIN_VIEW_MS).count(),
            })

        try:
            watched_ms = int(request.data.get("watched_ms") or 0)
        except (TypeError, ValueError):
            watched_ms = 0
        watched_ms = min(max(watched_ms, 0), int(reel.duration_ms or 0))
        completed = bool(request.data.get("completed"))

        view = ReelView.objects.filter(reel=reel, viewer=request.user).first()
        if view is None and watched_ms < MIN_VIEW_MS:
            return Response({
                "recorded": False,
                "reason": "too_short",
                "view_count": reel.views.filter(watched_ms__gte=MIN_VIEW_MS).count(),
            })
        view, _ = ReelView.objects.get_or_create(reel=reel, viewer=request.user)
        update_fields = []
        if watched_ms > view.watched_ms:
            view.watched_ms = watched_ms
            update_fields.append("watched_ms")
        if completed and not view.completed:
            view.completed = True
            update_fields.append("completed")
        if update_fields:
            update_fields.append("updated_at")
            view.save(update_fields=update_fields)

        return Response({
            "recorded": True,
            "view_count": reel.views.filter(watched_ms__gte=MIN_VIEW_MS).count(),
            "watched_ms": view.watched_ms,
            "completed": view.completed,
        })


class ReelLikeView(APIView):
    permission_classes = (permissions.IsAuthenticated,)
    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = "reel_action"

    def post(self, request, pk):
        reel = _get_viewable_reel(request, pk)
        if reel.creator_id == request.user.pk:
            raise ValidationError({"detail": "You cannot like your own Reel."})
        ReelReaction.objects.get_or_create(
            reel=reel, user=request.user,
            defaults={"reaction": ReelReaction.Kind.LIKE},
        )
        return Response({"liked": True, "like_count": reel.reactions.count()})

    def delete(self, request, pk):
        reel = _get_viewable_reel(request, pk)
        ReelReaction.objects.filter(reel=reel, user=request.user).delete()
        return Response({"liked": False, "like_count": reel.reactions.count()})


class ReelSaveView(APIView):
    permission_classes = (permissions.IsAuthenticated,)
    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = "reel_action"

    def post(self, request, pk):
        reel = _get_viewable_reel(request, pk)
        ReelSave.objects.get_or_create(reel=reel, user=request.user)
        return Response({"saved": True, "save_count": reel.saves.count()})

    def delete(self, request, pk):
        reel = _get_viewable_reel(request, pk)
        ReelSave.objects.filter(reel=reel, user=request.user).delete()
        return Response({"saved": False, "save_count": reel.saves.count()})


class ReelShareView(APIView):
    permission_classes = (permissions.IsAuthenticated,)
    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = "reel_action"

    def post(self, request, pk):
        reel = _get_viewable_reel(request, pk)
        # One share per viewer per day: repeated taps must not inflate rank.
        recorded = False
        if reel.creator_id != request.user.pk:
            already = ReelShare.objects.filter(
                reel=reel, user=request.user, created_at__date=timezone.localdate(),
            ).exists()
            if not already:
                ReelShare.objects.create(reel=reel, user=request.user)
                recorded = True
        return Response({
            "recorded": recorded,
            "share_count": reel.shares.count(),
        })


class ReelReportView(APIView):
    permission_classes = (permissions.IsAuthenticated,)
    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = "reel_report"

    def post(self, request, pk):
        reel = _get_viewable_reel(request, pk)
        if reel.creator_id == request.user.pk:
            raise ValidationError({"detail": "You cannot report your own Reel."})
        reason = request.data.get("reason")
        if reason not in ReelReport.Reason.values:
            raise ValidationError({"reason": "Choose a valid report reason."})
        details = (request.data.get("details") or "").strip()[:500]
        report, created = ReelReport.objects.get_or_create(
            reel=reel, reporter=request.user,
            defaults={"reason": reason, "details": details},
        )
        if not created:
            raise ValidationError({"detail": "You already reported this Reel."})
        return Response(
            ReelReportSerializer(report).data,
            status=status.HTTP_201_CREATED,
        )
