import re

from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import generics, status
from rest_framework.exceptions import NotAuthenticated, ValidationError
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from marketplace.models import Category
from marketplace.serializers import BuyerRequestSerializer
from accounts.permissions import IsChief

from . import analytics, ranking, scoring
from .models import DemandInteraction, DiscoveryConfig, DiscoveryEvent

OVERVIEW_SECTION_SIZE = 10

SECTION_LABELS = {
    "trending": "Trending Demands",
    "near-you": "Demands Near You",
    "recommended": "Recommended Demands",
    "recent": "Recently Published",
    "diverse": "Diverse Discovery",
}

SELF_REPORTED_KINDS = {
    DemandInteraction.Kind.DETAIL_VIEW,
    DemandInteraction.Kind.SAVE,
    DemandInteraction.Kind.SHARE,
    DemandInteraction.Kind.ENQUIRY,
}

# Anonymous visitors may report a detail view. Saves, shares and enquiries are
# meaningful demand signals, so they must belong to a signed-in account.
AUTHENTICATED_KINDS = {
    DemandInteraction.Kind.SAVE,
    DemandInteraction.Kind.SHARE,
    DemandInteraction.Kind.ENQUIRY,
}

# Only signals that no server request can observe are accepted from clients.
# Views, offers, follows, Story opens and Reel playback are written by their
# own authoritative endpoints and must not be duplicated here.
CLIENT_EVENTS = {
    DiscoveryEvent.Type.DEMAND_IMPRESSION: DiscoveryEvent.ObjectType.DEMAND,
    DiscoveryEvent.Type.STORY_IMPRESSION: DiscoveryEvent.ObjectType.STORY,
    DiscoveryEvent.Type.STORY_COMPLETION: DiscoveryEvent.ObjectType.STORY,
    DiscoveryEvent.Type.REEL_IMPRESSION: DiscoveryEvent.ObjectType.REEL,
    DiscoveryEvent.Type.REEL_REPLAY: DiscoveryEvent.ObjectType.REEL,
}
MAX_EVENT_BATCH = 50

# Only known surface labels are stored, so diversity monitoring can compare
# Explore's "diverse" rows against everything else without free-text metadata.
EVENT_SURFACES = {"feed", "explore", "diverse", "search"}
SHUFFLE_SEED_PATTERN = re.compile(r"[A-Za-z0-9_-]{8,64}")


def _visible_story(story_id):
    from stories.models import Story
    from marketplace.models import BuyerRequest

    return Story.objects.select_related("demand").filter(
        pk=story_id,
        is_deleted=False,
        moderation_status=Story.ModerationStatus.APPROVED,
        expires_at__gt=timezone.now(),
        demand__is_public=True,
        demand__moderation_status=BuyerRequest.ModerationStatus.APPROVED,
    ).first()


def _visible_reel(reel_id):
    from reels.models import Reel
    from reels.services import active_demand_filter

    return Reel.objects.select_related("demand").filter(
        active_demand_filter(),
        pk=reel_id,
        is_deleted=False,
        moderation_status=Reel.ModerationStatus.APPROVED,
    ).first()


def _record_client_event(request, payload):
    """Validate and store one client-reported impression/completion event."""
    event_type = payload.get("event") or payload.get("event_type")
    object_type = payload.get("object") or payload.get("object_type")
    if CLIENT_EVENTS.get(event_type) != object_type:
        raise ValidationError({"event": "Unsupported discovery event."})
    try:
        object_id = int(payload.get("id") or payload.get("object_id"))
    except (TypeError, ValueError):
        raise ValidationError({"id": "A valid object id is required."})

    user = request.user
    surface = ""
    if object_type == DiscoveryEvent.ObjectType.DEMAND:
        demand = scoring.eligible_demands().filter(pk=object_id).first()
        if demand is None:
            return False
        if user.is_authenticated and demand.buyer_id == user.pk:
            return False
        candidate = str(payload.get("surface") or "").strip().lower()
        if candidate in EVENT_SURFACES:
            surface = candidate
    elif object_type == DiscoveryEvent.ObjectType.STORY:
        if not user.is_authenticated:
            return False
        story = _visible_story(object_id)
        if story is None or story.creator_id == user.pk:
            return False
    else:
        if not user.is_authenticated:
            return False
        reel = _visible_reel(object_id)
        if reel is None or reel.creator_id == user.pk:
            return False

    return scoring.record_event(
        event_type, object_type, object_id, request=request,
        metadata={"surface": surface} if surface else None,
        # Attribute the same demand per surface so a feed impression cannot
        # hide (or stand in for) the diversity impression being monitored.
        dedupe=f"surface={surface}" if surface else "",
    )


def _category_id(request):
    raw = request.query_params.get("category", "").strip()
    if not raw:
        return None
    if not raw.isdigit():
        raise ValidationError({"category": "Category must be an id."})
    return int(raw)


def _shuffle_seed(request, tab):
    seed = (request.query_params.get("shuffle") or "").strip()
    if not seed:
        return ""
    if not SHUFFLE_SEED_PATTERN.fullmatch(seed):
        raise ValidationError({
            "shuffle": "Use 8-64 letters, numbers, underscores or hyphens."
        })
    if request.user.is_authenticated or tab not in ("for-you", "nearby"):
        return ""
    return seed


def _location(request):
    return (
        request.query_params.get("location", "").strip()
        or scoring.profile_location(request.user)
    )


def _section_items(section, request, category_id=None):
    user = request.user
    if section == "trending":
        return scoring.trending_demands(category_id)
    if section == "near-you":
        return scoring.near_you_demands(_location(request), category_id)
    if section == "recommended":
        return scoring.recommended_demands(user, category_id)
    if section == "recent":
        return scoring.recent_demands(category_id)
    if section == "diverse":
        return scoring.diverse_demands(user, category_id)
    raise ValidationError({"section": "Unknown Explore section."})


class ExploreOverviewView(APIView):
    """One request for the Explore landing page (each section capped)."""

    permission_classes = (AllowAny,)

    def get(self, request):
        context = {"request": request}
        location = _location(request)
        config = DiscoveryConfig.load()
        if not config.explore_enabled:
            return Response({
                "enabled": False,
                "trending_enabled": bool(config.trending_demands_enabled),
                "sections": SECTION_LABELS,
                "location": location,
                "locations": [],
                "categories": [],
                "trending": [],
                "near_you": [],
                "recommended": [],
                "recent": [],
                "diverse": [],
            })

        def serialize(items):
            return BuyerRequestSerializer(
                items[:OVERVIEW_SECTION_SIZE], many=True, context=context
            ).data

        recent = scoring.recent_demands(limit=OVERVIEW_SECTION_SIZE)
        diverse = scoring.diverse_demands(
            request.user, limit=OVERVIEW_SECTION_SIZE,
        )
        recommended = scoring.recommended_demands(
            request.user, limit=OVERVIEW_SECTION_SIZE,
        )
        trending = scoring.trending_demands(limit=OVERVIEW_SECTION_SIZE)
        near_you = scoring.near_you_demands(
            location, limit=OVERVIEW_SECTION_SIZE,
        )

        return Response(
            {
                "enabled": True,
                "trending_enabled": bool(config.trending_demands_enabled),
                "sections": SECTION_LABELS,
                "location": location,
                "locations": scoring.location_discovery(),
                "categories": scoring.category_discovery(),
                "trending": serialize(trending),
                "near_you": serialize(near_you),
                "recommended": serialize(recommended),
                "recent": serialize(recent),
                "diverse": serialize(diverse),
            }
        )


class ExploreSectionView(generics.GenericAPIView):
    """Paginated single section, used by "See all" and category filtering."""

    serializer_class = BuyerRequestSerializer
    permission_classes = (AllowAny,)
    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = "public_search"

    def get(self, request, section):
        if section not in SECTION_LABELS:
            raise ValidationError({"section": "Unknown Explore section."})
        if not DiscoveryConfig.load().explore_enabled:
            page = self.paginate_queryset([])
            if page is not None:
                return self.get_paginated_response(
                    self.get_serializer(page, many=True).data
                )
            return Response([])
        category_id = _category_id(request)
        if category_id and Category.objects.filter(
            pk=category_id, is_active=True
        ).exists():
            scoring.record_event(
                DiscoveryEvent.Type.CATEGORY_SELECTION,
                DiscoveryEvent.ObjectType.CATEGORY,
                category_id,
                request=request,
            )
        items = _section_items(section, request, category_id)
        page = self.paginate_queryset(items)
        if page is not None:
            data = self.get_serializer(page, many=True).data
            return self.get_paginated_response(data)
        return Response(self.get_serializer(items, many=True).data)


class FeedView(generics.GenericAPIView):
    """Role-aware demand feed (Section 10).

    Buyers receive demands ranked by their interests, follows and area;
    sellers receive opportunities ranked by their declared business fit.
    Ranking is read-only: it never grants offer eligibility, and every demand
    still opens the existing detail page and offer workflow.
    """

    serializer_class = BuyerRequestSerializer
    permission_classes = (AllowAny,)
    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = "public_search"

    def get(self, request, *args, **kwargs):
        tab = (request.query_params.get("tab") or "for-you").strip()
        if tab not in ranking.FEED_TABS:
            raise ValidationError({
                "tab": f"Must be one of {', '.join(ranking.FEED_TABS)}."
            })
        self.feed_tab = tab
        config = DiscoveryConfig.load()
        self.ranking_mode = ranking.feed_mode(request.user, config)
        if not config.feed_enabled:
            return Response({
                "count": 0,
                "next": None,
                "previous": None,
                "results": [],
                "viewer_role": ranking.viewer_role(request.user),
                "tab": tab,
                "feed_enabled": False,
                "ranking_mode": self.ranking_mode,
            })
        budget = (request.query_params.get("budget") or "").strip()
        if budget and budget not in ranking.BUDGET_BANDS:
            raise ValidationError({"budget": "Must be low, mid or high."})
        ordering = (request.query_params.get("ordering") or "").strip()
        if ordering not in ("", "created_at", "-offer_count"):
            ordering = ""

        location = (request.query_params.get("location") or "").strip()
        if tab == "nearby" and not location:
            location = scoring.profile_location(request.user)
        category_id = _category_id(request)
        search = (request.query_params.get("search") or "").strip()[:scoring.MAX_SEARCH_QUERY]
        shuffle_seed = _shuffle_seed(request, tab)

        if shuffle_seed:
            self.ranking_mode = "shuffled"
            ids = ranking.shuffled_feed_ids(
                request.user,
                shuffle_seed=shuffle_seed,
                tab=tab,
                category_id=category_id,
                location=location,
                budget=budget,
                search=search,
                ordering=ordering,
            )
            page_ids = self.paginate_queryset(ids)
            if page_ids is not None:
                page = ranking.hydrate_feed_ids(page_ids, request.user)
                data = self.get_serializer(page, many=True).data
                return self.get_paginated_response(data)
            page = ranking.hydrate_feed_ids(ids, request.user)
            return Response(self.get_serializer(page, many=True).data)

        items = ranking.feed_demands(
            request.user,
            tab=tab,
            category_id=category_id,
            location=location,
            budget=budget,
            search=search,
            ordering=ordering,
        )
        page = self.paginate_queryset(items)
        if page is not None:
            data = self.get_serializer(page, many=True).data
            return self.get_paginated_response(data)
        return Response(self.get_serializer(items, many=True).data)

    def get_paginated_response(self, data):
        response = super().get_paginated_response(data)
        response.data["viewer_role"] = ranking.viewer_role(self.request.user)
        response.data["tab"] = self.feed_tab
        response.data["feed_enabled"] = True
        response.data["ranking_mode"] = self.ranking_mode
        return response


class DiscoveryCategoriesView(APIView):
    permission_classes = (AllowAny,)

    def get(self, request):
        return Response(scoring.category_discovery())


class DiscoveryLocationsView(APIView):
    permission_classes = (AllowAny,)

    def get(self, request):
        return Response(scoring.location_discovery())


class DiscoveryStatusView(APIView):
    """Public availability of discovery surfaces (Section 20).

    Only booleans and the caller's resolved feed mode are exposed. Ranking
    weights, visibility limits, moderation settings, rollout shares and other
    administrative configuration remain on the staff-only settings endpoint.
    """

    permission_classes = (AllowAny,)

    def get(self, request):
        config = DiscoveryConfig.load()
        return Response({
            "feed_enabled": bool(config.feed_enabled),
            "ranking_enabled": bool(config.ranking_enabled),
            "ranking_mode": ranking.feed_mode(request.user, config),
            "explore_enabled": bool(config.explore_enabled),
            "stories_enabled": bool(config.stories_enabled),
            "reels_enabled": bool(config.reels_enabled),
            "behavioural_personalisation_enabled": bool(
                config.behavioural_personalisation_enabled
            ),
            "trending_demands_enabled": bool(config.trending_demands_enabled),
        })


class InteractionCreateView(APIView):
    """Ingest a meaningful interaction. Deduped per actor/kind/demand/day."""

    permission_classes = (AllowAny,)
    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = "discovery_track"

    def post(self, request):
        demand_id = request.data.get("demand")
        kind = request.data.get("kind")
        if kind not in SELF_REPORTED_KINDS:
            raise ValidationError({"kind": "Unsupported interaction kind."})
        if kind in AUTHENTICATED_KINDS and not request.user.is_authenticated:
            raise NotAuthenticated(
                "Sign in to save, share or enquire about a demand."
            )
        try:
            demand_id = int(demand_id)
        except (TypeError, ValueError):
            raise ValidationError({"demand": "A valid demand id is required."})

        demand = get_object_or_404(scoring.eligible_demands(), pk=demand_id)
        if request.user.is_authenticated and demand.buyer_id == request.user.pk:
            return Response({"recorded": False, "reason": "owner"})

        created = scoring.record_interaction(demand, kind, request=request)
        return Response({"recorded": created}, status=status.HTTP_200_OK)


class DiscoveryEventCreateView(APIView):
    """Ingest client-visible signals: impressions, completions and replays.

    Accepts one payload or a batch of up to 50. Every event is validated
    against the object's live visibility and deduped per actor/day, so
    repeated rendering or refreshing cannot inflate engagement.
    """

    permission_classes = (AllowAny,)
    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = "discovery_track"

    def post(self, request):
        payload = request.data
        if isinstance(payload, list):
            items = payload
        else:
            batch = payload.get("events") if isinstance(payload, dict) else None
            items = batch if isinstance(batch, list) else [payload]
        if not items:
            raise ValidationError({"events": "Send at least one event."})
        if len(items) > MAX_EVENT_BATCH:
            raise ValidationError({
                "events": f"Send at most {MAX_EVENT_BATCH} events per request."
            })

        recorded = 0
        for item in items:
            if not isinstance(item, dict):
                raise ValidationError({"events": "Each event must be an object."})
            if _record_client_event(request, item):
                recorded += 1
        return Response({"recorded": recorded}, status=status.HTTP_200_OK)


class RecommendationPreferenceView(APIView):
    """What discovery has learned, and the switch that controls it."""

    permission_classes = (IsAuthenticated,)

    def get(self, request):
        return Response(scoring.preference_summary(request.user))

    def patch(self, request):
        enabled = request.data.get("personalisation_enabled")
        if not isinstance(enabled, bool):
            raise ValidationError({
                "personalisation_enabled": "Send true or false."
            })
        scoring.set_personalisation(request.user, enabled)
        return Response(scoring.preference_summary(request.user))


class RecommendationPreferenceResetView(APIView):
    """Delete this user's behavioural signals and start learning again."""

    permission_classes = (IsAuthenticated,)
    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = "discovery_track"

    def post(self, request):
        scoring.reset_preferences(request.user)
        return Response(scoring.preference_summary(request.user))


class DiscoveryAnalyticsView(APIView):
    """Staff-only diversity monitoring (Section 11).

    Compares demands surfaced by Explore's ``diverse`` section with demands
    impressed elsewhere, using existing interactions, offers and completed
    orders. Attribution view, not a causal claim.
    """

    permission_classes = (IsChief,)

    def get(self, request):
        raw = request.query_params.get("days") or 30
        try:
            days = int(raw)
        except (TypeError, ValueError):
            raise ValidationError({"days": "Must be a whole number of days."})
        if not 1 <= days <= analytics.MAX_WINDOW_DAYS:
            raise ValidationError({
                "days": f"Must be between 1 and {analytics.MAX_WINDOW_DAYS}."
            })
        return Response(analytics.diversity_report(days))
