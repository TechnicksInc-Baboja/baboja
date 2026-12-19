"""Reel visibility and ranked discovery.

A Reel is a visual explanation of an existing buyer demand. Demand state
(budget, quantity, specifications, location, status, offers) is read live
from the demand; nothing is copied onto the Reel.

The feed only ranks Reels whose demand is a genuine, current opportunity.
Historical Reels remain reachable through the creator's own history
(``/api/reels/mine/``).
"""

import os
import uuid
from datetime import timedelta

from urllib.parse import quote

from django.core import signing
from django.core.cache import cache
from django.db import transaction
from django.db.models import Count, F, Q, Sum
from django.urls import reverse
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from common.media import (
    image_signature_matches,
    video_duration_ms,
    video_signature_matches,
)
from platform_settings.fees import get_setting_decimal, get_setting_duration

from accounts.models import UserBlock
from discovery.config import (
    DEFAULT_REEL_WEIGHTS,
    effective_weights,
    reel_formats,
    weighted_sum,
)
from discovery.models import DiscoveryConfig
from discovery.scoring import category_affinity, profile_location
from marketplace.models import BuyerRequest, Offer
from marketplace.escrow import get_platform_wallet
from transactions.models import Transaction, Wallet

from .config import get_reel_expiry_hours, parse_reel_expiry_hours
from .models import Reel, ReelCommentAccess

FEED_CANDIDATE_LIMIT = 200
RANKED_CACHE_SECONDS = 60
FRESHNESS_HALF_LIFE_HOURS = 72.0
DEMAND_OFFER_WINDOW_DAYS = 14
DEMAND_INTERACTION_WINDOW_DAYS = 7

# Below this the player barely started; opening is not a view.
MIN_VIEW_MS = 1000

REEL_MEDIA_SALT = "reels.media"
REEL_MEDIA_URL_TTL = 60 * 60 * 24

# Section 8.4 defaults. Administrators tune these in DiscoveryConfig; a group
# that does not add up to 1.0 is normalised at scoring time.
SCORE_WEIGHTS = DEFAULT_REEL_WEIGHTS

DEFAULT_MAX_VIDEO_MB = 50
DEFAULT_MAX_DURATION_SECONDS = 60
MAX_THUMBNAIL_BYTES = 2 * 1024 * 1024

IMAGE_CONTENT_TYPES = {"image/jpeg", "image/png", "image/webp"}
IMAGE_EXTENSIONS = {".jpg", ".jpeg", ".png", ".webp"}
def get_reel_seller_post_fee():
    try:
        return get_setting_decimal("reel_seller_post_fee")
    except ValueError as exc:
        raise ValidationError({"detail": f"Reel posting fee setting is invalid: {exc}"}) from exc


def get_reel_comment_access_fee():
    try:
        return get_setting_decimal("reel_comment_access_fee")
    except ValueError as exc:
        raise ValidationError({"detail": f"Reel comment fee setting is invalid: {exc}"}) from exc


def get_reel_comment_access_hours():
    try:
        return get_setting_duration("reel_comment_access_hours")
    except ValueError as exc:
        raise ValidationError({"detail": f"Reel comment duration setting is invalid: {exc}"}) from exc


def update_active_reel_expirations(hours, now=None):
    hours = parse_reel_expiry_hours(hours)
    now = now or timezone.now()
    return Reel.objects.filter(
        is_deleted=False,
        expires_at__gt=now,
    ).update(expires_at=F("created_at") + timedelta(hours=hours))


def reel_limits():
    """Effective upload limits; bad stored values fall back to the defaults."""
    config = DiscoveryConfig.load()
    try:
        max_mb = int(config.reel_max_upload_mb)
    except (TypeError, ValueError):
        max_mb = DEFAULT_MAX_VIDEO_MB
    try:
        max_seconds = int(config.reel_max_duration_seconds)
    except (TypeError, ValueError):
        max_seconds = DEFAULT_MAX_DURATION_SECONDS
    max_mb = min(max(max_mb, 1), 500)
    max_seconds = min(max(max_seconds, 1), 600)
    return {
        "enabled": bool(config.reels_enabled),
        "max_video_mb": max_mb,
        "max_video_bytes": max_mb * 1024 * 1024,
        "max_duration_seconds": max_seconds,
        "max_duration_ms": max_seconds * 1000,
        "formats": reel_formats(config),
    }


def _extension(upload):
    return os.path.splitext(upload.name or "")[1].lower()


def _content_type(upload):
    return (getattr(upload, "content_type", "") or "").lower()


def validate_video(upload):
    limits = reel_limits()
    allowed = set(limits["formats"])
    extension = _extension(upload).lstrip(".")
    if extension not in allowed or not _content_type(upload).startswith("video/"):
        listed = ", ".join(fmt.upper() for fmt in limits["formats"])
        raise ValidationError({"video": f"Upload one of: {listed}."})
    if upload.size > limits["max_video_bytes"]:
        raise ValidationError({
            "video": f"Videos must be {limits['max_video_mb']} MB or smaller."
        })
    if not video_signature_matches(upload):
        raise ValidationError({"video": "That file is not a valid video."})


def validate_thumbnail(upload):
    if not upload:
        return
    if _content_type(upload) not in IMAGE_CONTENT_TYPES or _extension(upload) not in IMAGE_EXTENSIONS:
        raise ValidationError({"thumbnail": "Use a JPEG, PNG or WebP poster image."})
    if upload.size > MAX_THUMBNAIL_BYTES:
        raise ValidationError({"thumbnail": "Poster images must be 2 MB or smaller."})
    if not image_signature_matches(upload):
        raise ValidationError({"thumbnail": "That file is not a valid image."})


def parse_duration_ms(value, upload=None):
    try:
        reported = int(float(value))
    except (TypeError, ValueError):
        raise ValidationError({
            "duration_ms": "Report the video length in milliseconds."
        })
    max_ms = reel_limits()["max_duration_ms"]
    detected = video_duration_ms(upload) if upload is not None else None
    duration = detected or reported
    if duration < MIN_VIEW_MS or duration > max_ms:
        raise ValidationError({
            "duration_ms": (
                f"Reels must be between 1 second and {max_ms // 1000} seconds long."
            )
        })
    return duration


def _charge_reel_fee_locked(user, wallet, amount, reference_prefix):
    if wallet.status != Wallet.Status.ACTIVE:
        return {
            "paid": False,
            "status_code": 402,
            "detail": "Your wallet must be active to pay this Reel fee.",
        }
    if wallet.balance < amount:
        return {
            "paid": False,
            "status_code": 402,
            "detail": f"Insufficient wallet balance. ₦{amount} is required.",
            "fee": str(amount),
            "balance": str(wallet.balance),
        }

    platform_wallet = get_platform_wallet(create=True, lock=True)
    if platform_wallet is None:
        return {
            "paid": False,
            "status_code": 503,
            "detail": "Platform wallet is not configured. Please contact support.",
        }

    if wallet.pk == platform_wallet.pk:
        return {"paid": True, "amount_paid": "0.00", "balance": str(wallet.balance)}

    reference = f"{reference_prefix}_{uuid.uuid4().hex}"
    wallet.balance -= amount
    wallet.save(update_fields=("balance", "updated_at"))
    platform_wallet.balance += amount
    platform_wallet.save(update_fields=("balance", "updated_at"))
    Transaction.objects.create(
        wallet=wallet,
        type=Transaction.Type.REEL_FEE_DEBIT,
        amount=amount,
        status=Transaction.Status.COMPLETED,
        reference=reference,
    )
    Transaction.objects.create(
        wallet=platform_wallet,
        type=Transaction.Type.REEL_FEE_CREDIT,
        amount=amount,
        status=Transaction.Status.COMPLETED,
        reference=f"{reference}_PLATFORM",
    )
    return {
        "paid": True,
        "amount_paid": str(amount),
        "balance": str(wallet.balance),
    }


def charge_reel_post_fee(user):
    """Charge one seller-posting fee, with both wallet movements atomic."""
    fee = get_reel_seller_post_fee()
    with transaction.atomic():
        try:
            wallet = Wallet.objects.select_for_update().get(user_id=user.pk)
        except Wallet.DoesNotExist:
            return {
                "paid": False,
                "status_code": 402,
                "detail": "No wallet found. Add funds before posting a Reel.",
                "fee": str(fee),
            }
        return _charge_reel_fee_locked(
            user, wallet, fee, "REEL_POST",
        )


def get_reel_comment_access(user, now=None):
    now = now or timezone.now()
    return (
        ReelCommentAccess.objects.filter(user=user, expires_at__gt=now)
        .order_by("-expires_at")
        .first()
    )


def ensure_reel_comment_access(user):
    """Purchase one configured window for commenting on buyer Reels."""
    fee = get_reel_comment_access_fee()
    duration_hours = get_reel_comment_access_hours()
    now = timezone.now()
    with transaction.atomic():
        try:
            wallet = Wallet.objects.select_for_update().get(user_id=user.pk)
        except Wallet.DoesNotExist:
            return {
                "has_access": False,
                "status_code": 402,
                "detail": "No wallet found. Add funds to unlock Reel comments.",
                "fee": str(fee),
                "duration_hours": duration_hours,
            }

        access = get_reel_comment_access(user, now=now)
        if access:
            return {
                "has_access": True,
                "expires_at": access.expires_at.isoformat(),
                "amount_paid": str(access.amount_paid),
                "fee": str(fee),
                "duration_hours": duration_hours,
            }

        payment = _charge_reel_fee_locked(
            user, wallet, fee, "REEL_COMMENT_ACCESS",
        )
        if not payment["paid"]:
            return {
                "has_access": False,
                **payment,
                "fee": str(fee),
                "duration_hours": duration_hours,
            }

        access = ReelCommentAccess.objects.create(
            user=user,
            expires_at=now + timedelta(hours=duration_hours),
            amount_paid=payment["amount_paid"],
        )
        return {
            "has_access": True,
            "expires_at": access.expires_at.isoformat(),
            "amount_paid": payment["amount_paid"],
            "fee": str(fee),
            "duration_hours": duration_hours,
        }


def reel_media_path(reel_id, kind, viewer_id=None):
    """Signed, expiring path for a Reel video or poster."""
    token = signing.dumps(
        {"reel_id": reel_id, "kind": kind, "viewer_id": viewer_id},
        salt=REEL_MEDIA_SALT,
    )
    return (
        f"{reverse('reel-media', args=[reel_id, kind])}"
        f"?token={quote(token, safe='')}"
    )


def read_reel_media_token(token):
    return signing.loads(
        token, salt=REEL_MEDIA_SALT, max_age=REEL_MEDIA_URL_TTL,
    )


def blocked_creator_ids(user):
    if user is None or not user.is_authenticated:
        return set()
    forward = UserBlock.objects.filter(blocker=user).values_list("blocked_id", flat=True)
    backward = UserBlock.objects.filter(blocked=user).values_list("blocker_id", flat=True)
    return set(forward) | set(backward)


def _creator_eligible():
    from accounts.models import User

    return Q(
        creator__is_buyer=True,
        creator__account_status=User.AccountStatus.ACTIVE,
    )


def _seller_eligible():
    from accounts.models import User

    return Q(
        creator__is_seller=True,
        creator__account_status=User.AccountStatus.ACTIVE,
    )


def active_demand_filter():
    """A demand that can still be promoted as a current opportunity."""
    return Q(
        demand__status=BuyerRequest.Status.OPEN,
        demand__is_public=True,
        demand__moderation_status=BuyerRequest.ModerationStatus.APPROVED,
    )


def reel_queryset(viewer=None):
    from django.db.models import Prefetch

    from .models import ReelReaction, ReelSave

    qs = Reel.objects.select_related("creator", "demand", "demand__category")
    if viewer is not None and viewer.is_authenticated:
        # Two tiny lookups instead of one query per Reel in the serializer.
        qs = qs.prefetch_related(
            Prefetch(
                "reactions",
                queryset=ReelReaction.objects.filter(user=viewer),
                to_attr="viewer_reactions",
            ),
            Prefetch(
                "saves",
                queryset=ReelSave.objects.filter(user=viewer),
                to_attr="viewer_saves",
            ),
        )
    return qs


def _candidate_queryset(user, now=None):
    """Live eligibility plus the eager relations every card needs."""
    now = now or timezone.now()
    qs = reel_queryset(user).filter(
        is_deleted=False,
        expires_at__gt=now,
        moderation_status=Reel.ModerationStatus.APPROVED,
    ).exclude(creator=user)
    if getattr(user, "is_buyer", False):
        qs = qs.filter(
            (_creator_eligible() & active_demand_filter())
            | Q(
                _seller_eligible(),
                demand__isnull=True,
            )
        )
    else:
        qs = qs.filter(_creator_eligible(), active_demand_filter())
    blocked = blocked_creator_ids(user)
    if blocked:
        qs = qs.exclude(creator_id__in=blocked)
    return qs.order_by("-created_at")


def feed_candidates(user, now=None):
    """Approved Reels on current opportunities, excluding own and blocked."""
    return list(_candidate_queryset(user, now=now)[:FEED_CANDIDATE_LIMIT])


def collect_stats(reels, now=None):
    """Playback and interaction totals for a candidate list.

    Aggregates are computed per table and keyed by Reel/demand, so combining
    them never multiplies rows the way stacked joins would.
    """
    now = now or timezone.now()
    from .models import ReelReaction, ReelSave, ReelShare, ReelView

    stats = {
        reel.pk: {
            "view_count": 0,
            "watched_ms_total": 0,
            "completed_views": 0,
            "like_count": 0,
            "save_count": 0,
            "share_count": 0,
            "comment_count": 0,
            "demand_activity_raw": 0.0,
        }
        for reel in reels
    }
    ids = list(stats)
    if not ids:
        return stats

    for row in (
        ReelView.objects.filter(reel_id__in=ids, watched_ms__gte=MIN_VIEW_MS)
        .values("reel_id")
        .annotate(
            views=Count("id"),
            watched=Sum("watched_ms"),
            completed=Count("id", filter=Q(completed=True)),
        )
    ):
        entry = stats[row["reel_id"]]
        entry["view_count"] = row["views"] or 0
        entry["watched_ms_total"] = row["watched"] or 0
        entry["completed_views"] = row["completed"] or 0

    for model, key in ((ReelReaction, "like_count"), (ReelSave, "save_count")):
        for row in (
            model.objects.filter(reel_id__in=ids)
            .values("reel_id")
            .annotate(total=Count("id"))
        ):
            stats[row["reel_id"]][key] = row["total"] or 0

    for row in (
        ReelShare.objects.filter(reel_id__in=ids)
        .values("reel_id")
        .annotate(total=Count("id"))
    ):
        stats[row["reel_id"]]["share_count"] = row["total"] or 0

    for row in (
        Reel.objects.filter(pk__in=ids)
        .values("id")
        .annotate(total=Count("comments"))
    ):
        stats[row["id"]]["comment_count"] = row["total"] or 0

    demand_ids = {reel.demand_id for reel in reels if reel.demand_id}
    offers = {
        row["buyer_request_id"]: row["total"]
        for row in (
            Offer.objects.filter(
                buyer_request_id__in=demand_ids,
                created_at__gte=now - timedelta(days=DEMAND_OFFER_WINDOW_DAYS),
            )
            .exclude(status=Offer.Status.WITHDRAWN)
            .values("buyer_request_id")
            .annotate(total=Count("id"))
        )
    }
    interactions = {}
    if demand_ids:
        from discovery.models import DemandInteraction

        interactions = {
            row["demand_id"]: row["total"]
            for row in (
                DemandInteraction.objects.filter(
                    demand_id__in=demand_ids,
                    created_at__gte=now - timedelta(days=DEMAND_INTERACTION_WINDOW_DAYS),
                )
                .values("demand_id")
                .annotate(total=Count("id"))
            )
        }

    for reel in reels:
        # Offers weigh more than passive interactions: somebody is actively
        # competing for the demand.
        stats[reel.pk]["demand_activity_raw"] = (
            offers.get(reel.demand_id, 0) * 2.0 + interactions.get(reel.demand_id, 0)
        )

    return stats


def _freshness(created_at, now, half_life_hours=FRESHNESS_HALF_LIFE_HOURS):
    age_hours = max(0.0, (now - created_at).total_seconds() / 3600.0)
    half_life = max(1.0, float(half_life_hours))
    return 100.0 * (0.5 ** (age_hours / half_life))


def _normalise(value, maximum):
    if maximum <= 0:
        return 0.0
    return min(100.0, max(0.0, value / maximum * 100.0))


def rank_reels(user, reels, now=None):
    """Score each Reel with the Section 8.4 formula and sort descending.

    Every component is normalised to 0–100 before weighting. Rate-based
    signals (likes, comments, shares, saves, demand activity) are normalised against the best
    candidate in the same batch, so a small feed is not punished for low
    absolute volume.
    """
    now = now or timezone.now()
    if not reels:
        return []

    stats = collect_stats(reels, now=now)
    config = DiscoveryConfig.load()
    weights = effective_weights(
        getattr(config, "reel_weights", None), SCORE_WEIGHTS,
    )
    half_life = getattr(
        config, "reel_freshness_half_life_hours", FRESHNESS_HALF_LIFE_HOURS,
    )
    affinity = category_affinity(user)
    affinity_max = max(affinity.values()) if affinity else 0.0
    location_hint = (profile_location(user) or "").lower()

    raw = []
    for reel in reels:
        entry = stats[reel.pk]
        # Serializer reads these without issuing a query per Reel.
        reel.stats = entry
        views = entry["view_count"]
        duration = max(int(reel.duration_ms or 0), 1)

        category = (
            affinity.get(reel.demand.category_id, 0.0) / affinity_max * 100.0
            if affinity_max and reel.demand else 0.0
        )
        location = (
            100.0
            if (
                reel.demand and location_hint
                and location_hint in (reel.demand.location or "").lower()
            )
            else 0.0
        )
        relevance = (category + location) / 2.0

        # Playback progress, not opens: a Reel tapped and abandoned watched
        # almost nothing and scores almost nothing.
        average_watched = entry["watched_ms_total"] / views if views else 0.0
        watch_time = min(100.0, average_watched / duration * 100.0)
        completion = entry["completed_views"] / views * 100.0 if views else 0.0

        share_rate = entry["share_count"] / views if views else 0.0
        save_rate = entry["save_count"] / views if views else 0.0
        like_rate = entry["like_count"] / views if views else 0.0
        comment_rate = entry["comment_count"] / views if views else 0.0

        raw.append({
            "reel": reel,
            "relevance": relevance,
            "watch_time": watch_time,
            "completion": completion,
            "share_rate": share_rate,
            "save_rate": save_rate,
            "like_rate": like_rate,
            "comment_rate": comment_rate,
            "freshness": _freshness(reel.created_at, now, half_life),
            "demand_activity": entry["demand_activity_raw"],
        })

    share_max = max(row["share_rate"] for row in raw)
    save_max = max(row["save_rate"] for row in raw)
    like_max = max(row["like_rate"] for row in raw)
    comment_max = max(row["comment_rate"] for row in raw)
    activity_max = max(row["demand_activity"] for row in raw)

    scored = []
    for row in raw:
        components = {
            "relevance": row["relevance"],
            "watch_time": row["watch_time"],
            "completion": row["completion"],
            "share_rate": _normalise(row["share_rate"], share_max),
            "save_rate": _normalise(row["save_rate"], save_max),
            "like_rate": _normalise(row["like_rate"], like_max),
            "comment_rate": _normalise(row["comment_rate"], comment_max),
            "freshness": row["freshness"],
            "demand_activity": _normalise(row["demand_activity"], activity_max),
        }
        score = weighted_sum(components, weights)
        scored.append((score, row["reel"].created_at, row["reel"]))

    scored.sort(key=lambda row: (row[0], row[1]), reverse=True)

    for score, _, reel in scored:
        # Exposed for debugging and for clients that want to explain ranking.
        reel.rank_score = round(score, 2)

    return [reel for _, _, reel in scored]


def _ranked_cache_key(user):
    config = DiscoveryConfig.load()
    stamp = getattr(config, "updated_at", None)
    return f"discovery:reels:{user.pk}:{stamp.isoformat() if stamp else 'default'}"


def ranked_feed(user, now=None):
    """Ranked Reels with a short ID/score cache.

    Cache hits still re-query the live candidate filters, so a Reel whose
    demand becomes fulfilled, whose showcase expires, or that is
    deleted/suspended/blocked, is not served from the cached ranking. Stats
    are fetched once per page batch.
    """
    now = now or timezone.now()
    cache_key = _ranked_cache_key(user)
    cached = cache.get(cache_key)
    if cached is not None:
        ids = [row["id"] for row in cached]
        reels = _candidate_queryset(user, now=now).filter(pk__in=ids)
        by_id = {reel.pk: reel for reel in reels}
        ordered = [by_id[pk] for pk in ids if pk in by_id]
        stats = collect_stats(ordered, now=now)
        scores = {row["id"]: row["score"] for row in cached}
        for reel in ordered:
            reel.stats = stats[reel.pk]
            reel.rank_score = scores.get(reel.pk)
        return ordered

    ranked = rank_reels(user, feed_candidates(user, now=now), now=now)
    # An empty order can never be re-hydrated, so caching it would hide a Reel
    # whose demand reopens until the TTL expires.
    if ranked:
        cache.set(
            cache_key,
            [{"id": reel.pk, "score": getattr(reel, "rank_score", None)} for reel in ranked],
            RANKED_CACHE_SECONDS,
        )
    return ranked


def is_visible_to(reel, viewer):
    """One Reel as seen by one viewer.

    Buyer creators can view their Reels while they are active, even when the
    linked demand is no longer an opportunity. Sellers cannot view seller
    Reels; they see buyer Reels attached to current, public, approved demands.
    Buyers can also see seller showcases.
    """
    now = timezone.now()
    if reel.is_deleted:
        return False
    if reel.expires_at is None or reel.expires_at <= now:
        return False
    if reel.moderation_status != Reel.ModerationStatus.APPROVED:
        return False
    if (
        getattr(viewer, "is_seller", False)
        and not getattr(viewer, "is_buyer", False)
        and reel.creator.is_seller
    ):
        return False
    if reel.creator_id == viewer.pk:
        return True
    from accounts.models import User

    if reel.creator.account_status != User.AccountStatus.ACTIVE:
        return False
    if reel.demand_id is not None:
        if not reel.creator.is_buyer:
            return False
        if reel.demand.buyer_id != reel.creator_id:
            return False
        if not reel.demand.is_public:
            return False
        if reel.demand.status != BuyerRequest.Status.OPEN:
            return False
        if reel.demand.moderation_status != BuyerRequest.ModerationStatus.APPROVED:
            return False
    elif reel.creator.is_seller:
        if not getattr(viewer, "is_buyer", False):
            return False
        if reel.demand_id is not None:
            return False
    else:
        return False
    return viewer.pk not in blocked_creator_ids(reel.creator)
