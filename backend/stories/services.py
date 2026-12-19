"""Story visibility, ranking and expiry.

Expiry is enforced here, on every read, from the stored ``expires_at``.
Clients may hide or grey out a Story with a timer, but they are never the
authority — an expired Story is inactive even if a client still shows it.
"""

import os
from datetime import timedelta
from urllib.parse import quote

from django.core import signing
from django.core.cache import cache
from django.db.models import Count, Prefetch, Q
from django.urls import reverse
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from common.media import image_signature_matches, video_signature_matches

from accounts.models import Follow, UserBlock
from discovery.config import (
    DEFAULT_STORY_WEIGHTS,
    effective_weights,
    weighted_sum,
)
from discovery.models import DiscoveryConfig
from discovery.scoring import category_affinity, profile_location
from marketplace.models import BuyerRequest
from platform_settings.models import PlatformSetting

from .models import (Story, StoryHide, StoryMedia, StoryReaction, StoryView)

DEFAULT_EXPIRY_HOURS = 24
MIN_EXPIRY_HOURS = 1
MAX_EXPIRY_HOURS = 168

MAX_MEDIA_PER_STORY = 4
MAX_IMAGE_BYTES = 8 * 1024 * 1024
MAX_VIDEO_BYTES = 25 * 1024 * 1024

STORY_MEDIA_SALT = "stories.media"
STORY_MEDIA_URL_TTL = 60 * 60 * 24

IMAGE_CONTENT_TYPES = {"image/jpeg", "image/png", "image/webp", "image/gif"}
VIDEO_CONTENT_TYPES = {"video/mp4", "video/webm", "video/quicktime"}
IMAGE_EXTENSIONS = {".jpg", ".jpeg", ".png", ".webp", ".gif"}
VIDEO_EXTENSIONS = {".mp4", ".webm", ".mov"}

STORY_SETTING_KEY = "story_expiry_hours"
FEED_CANDIDATE_LIMIT = 200
RANKED_CACHE_SECONDS = 60

DEFAULT_FRESHNESS_HALF_LIFE_HOURS = 6.0

FOLLOW_WEIGHT = DEFAULT_STORY_WEIGHTS["followed"]
RECENCY_WEIGHT = DEFAULT_STORY_WEIGHTS["recency"]
RELEVANCE_WEIGHT = DEFAULT_STORY_WEIGHTS["relevance"]
LOCATION_WEIGHT = DEFAULT_STORY_WEIGHTS["location"]


def expiry_hours():
    """Administrator-configured Story lifetime, clamped to a sane range."""
    raw = PlatformSetting.get_value(STORY_SETTING_KEY, DEFAULT_EXPIRY_HOURS)
    try:
        hours = float(raw)
    except (TypeError, ValueError):
        return float(DEFAULT_EXPIRY_HOURS)
    return min(max(hours, float(MIN_EXPIRY_HOURS)), float(MAX_EXPIRY_HOURS))


def expires_at_from(now=None):
    return (now or timezone.now()) + timedelta(hours=expiry_hours())


def validate_media(upload):
    """Return the StoryMedia type for an upload, or raise a field error."""
    extension = os.path.splitext(upload.name or "")[1].lower()
    content_type = (getattr(upload, "content_type", "") or "").lower()

    if content_type in IMAGE_CONTENT_TYPES and extension in IMAGE_EXTENSIONS:
        if upload.size > MAX_IMAGE_BYTES:
            raise ValidationError({"media": "Images must be 8 MB or smaller."})
        if not image_signature_matches(upload):
            raise ValidationError({"media": "That file is not a valid image."})
        return StoryMedia.MediaType.IMAGE
    if content_type in VIDEO_CONTENT_TYPES and extension in VIDEO_EXTENSIONS:
        if upload.size > MAX_VIDEO_BYTES:
            raise ValidationError({"media": "Videos must be 25 MB or smaller."})
        if not video_signature_matches(upload):
            raise ValidationError({"media": "That file is not a valid video."})
        return StoryMedia.MediaType.VIDEO
    raise ValidationError({
        "media": "Unsupported file. Use JPEG/PNG/WebP/GIF images or MP4/WebM/MOV video."
    })


def story_media_path(media_id, viewer_id=None):
    """Signed, expiring path for one Story media file."""
    token = signing.dumps(
        {"media_id": media_id, "viewer_id": viewer_id},
        salt=STORY_MEDIA_SALT,
    )
    return (
        f"{reverse('story-media', args=[media_id])}"
        f"?token={quote(token, safe='')}"
    )


def read_story_media_token(token):
    return signing.loads(
        token, salt=STORY_MEDIA_SALT, max_age=STORY_MEDIA_URL_TTL,
    )


def blocked_creator_ids(user):
    if user is None or not user.is_authenticated:
        return set()
    forward = UserBlock.objects.filter(blocker=user).values_list("blocked_id", flat=True)
    backward = UserBlock.objects.filter(blocked=user).values_list("blocker_id", flat=True)
    return set(forward) | set(backward)


def story_queryset(viewer=None):
    """Stories with everything a card/viewer needs. Counts stay one query."""
    qs = Story.objects.select_related(
        "creator", "demand", "demand__category",
    ).prefetch_related("media")
    if viewer is None or not viewer.is_authenticated:
        return qs.annotate(
            view_count=Count("views", distinct=True),
            reaction_count=Count("reactions", distinct=True),
        )
    return qs.annotate(
        view_count=Count("views", distinct=True),
        reaction_count=Count("reactions", distinct=True),
    ).prefetch_related(
        Prefetch(
            "reactions",
            queryset=StoryReaction.objects.filter(user=viewer),
            to_attr="viewer_reactions",
        ),
        Prefetch(
            "views",
            queryset=StoryView.objects.filter(viewer=viewer),
            to_attr="viewer_views",
        ),
        Prefetch(
            "hides",
            queryset=StoryHide.objects.filter(user=viewer),
            to_attr="viewer_hides",
        ),
    )


def _creator_eligible():
    from accounts.models import User

    return Q(
        creator__is_buyer=True,
        creator__account_status=User.AccountStatus.ACTIVE,
    )


def _demand_visible():
    return Q(
        demand__is_public=True,
        demand__moderation_status=BuyerRequest.ModerationStatus.APPROVED,
    )


def active_for_others(now=None):
    """Stories another user may see: live, not suspended, demand visible."""
    now = now or timezone.now()
    return Story.objects.filter(
        _creator_eligible(),
        _demand_visible(),
        is_deleted=False,
        moderation_status=Story.ModerationStatus.APPROVED,
        expires_at__gt=now,
    )


def _candidate_queryset(user, now=None):
    """Live eligibility for this viewer, re-applied even on a cache hit."""
    now = now or timezone.now()
    qs = story_queryset(user).filter(
        _creator_eligible(),
        is_deleted=False,
        moderation_status=Story.ModerationStatus.APPROVED,
        expires_at__gt=now,
    ).filter(Q(creator=user) | _demand_visible())
    blocked = blocked_creator_ids(user)
    if blocked:
        qs = qs.exclude(creator_id__in=blocked)
    return qs.exclude(hides__user=user)


def feed_candidates(user, now=None):
    """Active Stories plus the user's own, minus hidden/blocked ones."""
    return _candidate_queryset(user, now).order_by("-created_at")[
        :FEED_CANDIDATE_LIMIT
    ]


def _freshness(created_at, now, half_life_hours=DEFAULT_FRESHNESS_HALF_LIFE_HOURS):
    age_hours = max(0.0, (now - created_at).total_seconds() / 3600.0)
    half_life = max(1.0, float(half_life_hours))
    return 100.0 * (0.5 ** (age_hours / half_life))


def rank_stories(user, stories, now=None):
    """Order by followed buyers, recency, demand relevance, then location."""
    now = now or timezone.now()
    stories = list(stories)
    if not stories:
        return []

    config = DiscoveryConfig.load()
    half_life = getattr(
        config, "story_freshness_half_life_hours", DEFAULT_FRESHNESS_HALF_LIFE_HOURS,
    )
    weights = effective_weights(
        getattr(config, "story_weights", None), DEFAULT_STORY_WEIGHTS,
    )

    following_ids = set(
        Follow.objects.filter(follower=user).values_list("following_id", flat=True)
    )
    affinity = category_affinity(user)
    affinity_max = max(affinity.values()) if affinity else 0.0
    location_hint = (profile_location(user) or "").lower()

    scored = []
    for story in stories:
        own = story.creator_id == user.pk
        followed = 100.0 if story.creator_id in following_ids else 0.0
        freshness = _freshness(story.created_at, now, half_life)
        relevance = (
            affinity.get(story.demand.category_id, 0.0) / affinity_max * 100.0
            if affinity_max else 0.0
        )
        location = (
            100.0
            if location_hint and location_hint in (story.demand.location or "").lower()
            else 0.0
        )

        components = {
            "followed": followed,
            "recency": freshness,
            "relevance": relevance,
            "location": location,
        }
        if affinity_max:
            score = weighted_sum(components, weights)
        else:
            # No interest profile yet: lead with who you follow and what is
            # new. Relevance is dropped and the rest keeps its admin weights.
            cold_weights = {k: v for k, v in weights.items() if k != "relevance"}
            score = weighted_sum(components, cold_weights)

        scored.append((0 if own else 1, -score, -story.created_at.timestamp(), story))

    scored.sort(key=lambda row: (row[0], row[1], row[2]))
    return [row[3] for row in scored]


def _ranked_cache_key(user):
    config = DiscoveryConfig.load()
    stamp = getattr(config, "updated_at", None)
    return f"discovery:stories:{user.pk}:{stamp.isoformat() if stamp else 'default'}"


def ranked_feed(user, now=None):
    """Ranked Stories with a short ID cache.

    A cache hit re-hydrates the IDs through the live candidate query, so newly
    expired, hidden or moderated Stories disappear immediately. Viewed Stories
    remain visible and are marked through their live viewer state.
    """
    now = now or timezone.now()
    cache_key = _ranked_cache_key(user)
    cached_ids = cache.get(cache_key)
    if cached_ids is not None:
        stories = _candidate_queryset(user, now).filter(pk__in=cached_ids)
        by_id = {story.pk: story for story in stories}
        return [by_id[pk] for pk in cached_ids if pk in by_id]

    ranked = rank_stories(user, feed_candidates(user, now=now), now=now)
    # An empty order can never be re-hydrated, so caching it would hide a
    # Story the viewer unhides (or a new Story) until the TTL expires.
    if ranked:
        cache.set(cache_key, [story.pk for story in ranked], RANKED_CACHE_SECONDS)
    return ranked


def is_visible_to(story, viewer, now=None):
    """One Story as seen by one viewer (owner history, or live public Story)."""
    now = now or timezone.now()
    if story.is_deleted:
        return False
    if story.creator_id == viewer.pk:
        return story.moderation_status == Story.ModerationStatus.APPROVED
    if story.moderation_status != Story.ModerationStatus.APPROVED:
        return False
    if story.expires_at <= now:
        return False
    if not story.creator.is_buyer:
        return False
    from accounts.models import User

    if story.creator.account_status != User.AccountStatus.ACTIVE:
        return False
    if story.demand.buyer_id != story.creator_id:
        return False
    if not story.demand.is_public:
        return False
    if story.demand.moderation_status != BuyerRequest.ModerationStatus.APPROVED:
        return False
    return viewer.pk not in blocked_creator_ids(story.creator)
