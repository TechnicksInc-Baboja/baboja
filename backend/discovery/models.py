from datetime import date

from django.conf import settings
from django.core.validators import MaxValueValidator, MinValueValidator
from django.db import models
from django.utils import timezone

from marketplace.models import BuyerRequest


class DiscoveryConfig(models.Model):
    """Ranking configuration for the discovery surfaces (Explore).

    This is deliberately separate from ``apps.matching_engine``'s
    ``MatchingConfig``. Discovery decides what a user *sees*; the matching
    engine decides whether a seller is *eligible* to act on a demand. Changing
    a weight here must never change matching or offer eligibility.
    """

    trending_engagement_weight = models.FloatField(default=0.25)
    trending_unique_weight = models.FloatField(default=0.20)
    trending_offer_weight = models.FloatField(default=0.20)
    trending_growth_weight = models.FloatField(default=0.20)
    trending_freshness_weight = models.FloatField(default=0.15)

    recent_window_hours = models.PositiveIntegerField(default=24 * 7)
    growth_window_hours = models.PositiveIntegerField(default=24 * 7)
    freshness_half_life_hours = models.PositiveIntegerField(default=24 * 14)
    max_trending_candidates = models.PositiveIntegerField(default=500)

    # ── Discovery diversity (Section 11) ───────────────────────────────
    # Controlled exploration: the ranked feed spreads the first page across
    # categories, and the Explore "diverse" section reserves a configurable
    # share of slots for categories the viewer has not explored yet.
    diversity_enabled = models.BooleanField(default=True)
    diversity_soft_cap = models.PositiveIntegerField(
        default=2, validators=[MinValueValidator(1)],
        help_text="Demands from one category allowed before the feed applies a penalty.",
    )
    diversity_penalty = models.FloatField(
        default=4.0, validators=[MinValueValidator(0.0)],
        help_text="Ranking points removed per demand beyond the soft cap.",
    )
    diversity_exploration_ratio = models.FloatField(
        default=0.5, validators=[MinValueValidator(0.0), MaxValueValidator(1.0)],
        help_text="Share of Explore 'diverse' slots reserved for unexplored categories.",
    )

    # ── Discovery notifications (Section 12) ───────────────────────────
    # Discovery reuses the marketplace notification pipeline. These knobs
    # only decide whether a discovery event is worth notifying about and
    # how loud it is; they never affect matching or offer eligibility.
    notifications_enabled = models.BooleanField(default=True)
    notification_daily_cap = models.PositiveIntegerField(
        default=3, validators=[MinValueValidator(1)],
        help_text="Maximum discovery notifications per recipient per day.",
    )
    notification_recipient_limit = models.PositiveIntegerField(
        default=50, validators=[MinValueValidator(1)],
        help_text="Maximum recipients fanned out per demand/story/reel.",
    )
    notify_new_demand = models.BooleanField(default=True)
    notify_new_story = models.BooleanField(default=True)
    notify_new_reel = models.BooleanField(default=True)
    notify_demand_activity = models.BooleanField(default=True)
    notify_demand_updates = models.BooleanField(default=True)

    # ── Ranking weights (Section 13) ───────────────────────────────────
    # Stored as JSON so an administrator can tune every factor without a
    # migration. Consumers normalise by the sum at use time, so a group
    # that does not add up to exactly 1.0 still ranks deterministically.
    feed_buyer_weights = models.JSONField(default=dict, blank=True)
    feed_buyer_cold_weights = models.JSONField(default=dict, blank=True)
    feed_seller_weights = models.JSONField(default=dict, blank=True)
    feed_anonymous_weights = models.JSONField(default=dict, blank=True)
    explore_weights = models.JSONField(default=dict, blank=True)
    story_weights = models.JSONField(default=dict, blank=True)
    reel_weights = models.JSONField(default=dict, blank=True)

    story_freshness_half_life_hours = models.FloatField(
        default=6.0, validators=[MinValueValidator(1.0)],
    )
    reel_freshness_half_life_hours = models.FloatField(
        default=72.0, validators=[MinValueValidator(1.0)],
    )
    min_trending_engagement = models.PositiveIntegerField(
        default=1,
        help_text="Distinct actors whose recent activity a demand needs before it can trend.",
    )

    # ── Availability (Section 13) ──────────────────────────────────────
    feed_enabled = models.BooleanField(default=True)
    explore_enabled = models.BooleanField(default=True)
    stories_enabled = models.BooleanField(default=True)
    reels_enabled = models.BooleanField(default=True)

    # ── Feature flags and rollout (Section 20) ─────────────────────────
    # These switches only change what discovery *shows*. Turning any of them
    # off never deletes data, never changes offer eligibility and never stops
    # the feed from serving demands.
    ranking_enabled = models.BooleanField(
        default=True,
        help_text=(
            "Serve the role-aware ranked feed. When off, the feed keeps its "
            "original newest-first order during rollout."
        ),
    )
    ranking_rollout_percent = models.PositiveIntegerField(
        default=100, validators=[MaxValueValidator(100)],
        help_text=(
            "Percentage of viewers who receive ranked feed while rollout is "
            "in progress. Everyone else receives the original order."
        ),
    )
    behavioural_personalisation_enabled = models.BooleanField(
        default=True,
        help_text=(
            "Use tracked behaviour for per-user ranking. When off, ranking "
            "stops using learned interests but keeps all stored signals."
        ),
    )
    trending_demands_enabled = models.BooleanField(
        default=True,
        help_text="Expose the Trending Demands section and trending signals.",
    )

    reel_max_upload_mb = models.PositiveIntegerField(
        default=50, validators=[MinValueValidator(1), MaxValueValidator(500)],
    )
    reel_max_duration_seconds = models.PositiveIntegerField(
        default=60, validators=[MinValueValidator(1), MaxValueValidator(600)],
    )
    reel_allowed_video_formats = models.JSONField(
        default=list, blank=True,
        help_text="Lowercase extensions without a dot, e.g. ['mp4', 'webm', 'mov'].",
    )

    # ── Discovery visibility rules (Section 13) ────────────────────────
    visibility_min_budget = models.DecimalField(
        max_digits=12, decimal_places=2, default=0,
        help_text="Demands below this budget stay out of discovery (0 = no minimum).",
    )
    visibility_max_demand_age_days = models.PositiveIntegerField(
        default=0,
        help_text="Hide older demands from discovery (0 = no age limit).",
    )

    # ── Retention (Section 17) ─────────────────────────────────────────
    # Ranking only reads the last 30 days of signals. Raw rows older than
    # these limits are purged nightly so the tables stay bounded; the minimum
    # keeps a purge from ever touching data ranking or analytics still use.
    interaction_retention_days = models.PositiveIntegerField(
        default=90, validators=[MinValueValidator(31)],
        help_text="Days of raw demand interactions to keep (minimum 31).",
    )
    event_retention_days = models.PositiveIntegerField(
        default=90, validators=[MinValueValidator(31)],
        help_text="Days of raw discovery events to keep (minimum 31).",
    )

    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = "Discovery configuration"
        verbose_name_plural = "Discovery configuration"

    @classmethod
    def load(cls):
        # A single row is expected; an unsaved instance supplies the defaults
        # until an administrator saves a configuration in the admin.
        return cls.objects.order_by("pk").first() or cls()

    def __str__(self):
        return "Discovery configuration"


class DiscoveryEvent(models.Model):
    """One lightweight discovery signal that no existing model already holds.

    Demand views/saves/shares/enquiries and offers live in
    ``DemandInteraction``; follow relationships live in ``accounts.Follow``;
    Reel playback, shares and saves live in the ``reels`` app. This model only
    records the remaining signals (impressions, category picks, searches,
    Story/Reel completion and replay) so the same behaviour is never stored
    twice.

    ``dedupe_key`` is a daily actor-scoped hash: refreshing a page cannot
    record the same impression twice in a day, and anonymous visitors are
    identified by a non-reversible key rather than an IP address.
    """

    class Type(models.TextChoices):
        DEMAND_IMPRESSION = "demand_impression", "Demand impression"
        CATEGORY_SELECTION = "category_selection", "Category selection"
        SEARCH = "search", "Search"
        STORY_IMPRESSION = "story_impression", "Story impression"
        STORY_COMPLETION = "story_completion", "Story completion"
        REEL_IMPRESSION = "reel_impression", "Reel impression"
        REEL_REPLAY = "reel_replay", "Reel replay"

    class ObjectType(models.TextChoices):
        DEMAND = "demand", "Demand"
        CATEGORY = "category", "Category"
        QUERY = "query", "Search query"
        STORY = "story", "Story"
        REEL = "reel", "Reel"

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True,
        on_delete=models.SET_NULL, related_name="discovery_events",
    )
    actor_key = models.CharField(max_length=64)
    event_type = models.CharField(max_length=32, choices=Type.choices)
    object_type = models.CharField(max_length=16, choices=ObjectType.choices)
    object_id = models.PositiveBigIntegerField(default=0)
    metadata = models.JSONField(default=dict, blank=True)
    dedupe_key = models.CharField(max_length=64, unique=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("-created_at",)
        indexes = [
            models.Index(fields=("event_type", "created_at")),
            models.Index(fields=("user", "event_type", "created_at")),
            models.Index(fields=("user", "created_at")),
            models.Index(fields=("created_at",)),
            models.Index(fields=("object_type", "object_id")),
        ]

    def __str__(self):
        return f"{self.event_type} on {self.object_type}#{self.object_id}"


class RecommendationPreference(models.Model):
    """A user's control over behavioural personalisation.

    Only created when the user changes a setting or resets their signals;
    its absence means "personalisation on, never reset". ``reset_at`` is the
    floor for learning, so old behaviour can never creep back in after a
    reset even for records the reset does not delete.
    """

    user = models.OneToOneField(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE,
        related_name="recommendation_preference",
    )
    personalisation_enabled = models.BooleanField(default=True)
    reset_at = models.DateTimeField(null=True, blank=True)
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self):
        return f"Recommendation preferences for user {self.user_id}"


class DemandInteraction(models.Model):
    """A meaningful demand interaction used for trending and recommendations.

    One row per (demand, actor, kind, day): repeat views/clicks by the same
    account on the same day cannot inflate a demand's ranking. The buyer's own
    interactions are never recorded.
    """

    class Kind(models.TextChoices):
        DETAIL_VIEW = "detail_view", "Detail view"
        SAVE = "save", "Save"
        SHARE = "share", "Share"
        ENQUIRY = "enquiry", "Enquiry"
        OFFER = "offer", "Offer submitted"

    demand = models.ForeignKey(
        BuyerRequest, on_delete=models.CASCADE, related_name="discovery_interactions"
    )
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True,
        on_delete=models.SET_NULL, related_name="discovery_interactions",
    )
    # "u<id>" for signed-in users, "g<hash>" for anonymous visitors. Never an
    # email or raw IP: trending only needs distinctness, not identity.
    actor_key = models.CharField(max_length=64)
    kind = models.CharField(max_length=20, choices=Kind.choices)
    day_bucket = models.DateField(default=date.today)
    created_at = models.DateTimeField(default=timezone.now)

    class Meta:
        ordering = ("-created_at",)
        constraints = [
            models.UniqueConstraint(
                fields=("demand", "actor_key", "kind", "day_bucket"),
                name="unique_daily_discovery_interaction",
            ),
        ]
        indexes = [
            models.Index(fields=("demand", "created_at")),
            models.Index(fields=("kind", "created_at")),
            models.Index(fields=("user", "created_at")),
            models.Index(fields=("created_at",)),
        ]

    def __str__(self):
        return f"{self.kind} on demand#{self.demand_id} by {self.actor_key}"
