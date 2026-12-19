"""Effective discovery configuration values (Section 13).

Weight groups live in ``DiscoveryConfig`` as JSON so administrators can
tune them without a migration. Empty or partial groups fall back to the
code defaults below, and every consumer normalises by the sum of the
configured weights, so a group that does not add up to exactly 1.0 still
ranks deterministically.
"""
import math

# ── Defaults (kept identical to the values the ranking code shipped with) ──

DEFAULT_FEED_BUYER_WEIGHTS = {
    "interest": 0.30,
    "freshness": 0.18,
    "engagement": 0.15,
    "location": 0.12,
    "balance": 0.10,
    "relationship": 0.10,
}

DEFAULT_FEED_BUYER_COLD_WEIGHTS = {
    "freshness": 0.35,
    "engagement": 0.25,
    "location": 0.15,
    "balance": 0.15,
    "relationship": 0.10,
}

DEFAULT_FEED_SELLER_WEIGHTS = {
    "category": 0.22,
    "location": 0.12,
    "delivery": 0.08,
    "budget": 0.12,
    "specialisation": 0.10,
    "availability": 0.08,
    "freshness": 0.13,
    "engagement": 0.10,
    "relationship": 0.05,
}

DEFAULT_FEED_ANONYMOUS_WEIGHTS = {
    "freshness": 0.38,
    "engagement": 0.27,
    "location": 0.10,
    "balance": 0.25,
}

DEFAULT_EXPLORE_WEIGHTS = {
    "interest": 0.30,
    "trending": 0.25,
    "freshness": 0.20,
    "location": 0.25,
}

DEFAULT_STORY_WEIGHTS = {
    "followed": 0.35,
    "recency": 0.30,
    "relevance": 0.20,
    "location": 0.15,
}

DEFAULT_REEL_WEIGHTS = {
    "relevance": 0.25,
    "watch_time": 0.11,
    "completion": 0.11,
    "share_rate": 0.08,
    "save_rate": 0.05,
    "like_rate": 0.10,
    "comment_rate": 0.10,
    "freshness": 0.10,
    "demand_activity": 0.10,
}

DEFAULT_REEL_FORMATS = ("mp4", "webm", "mov")

# Config field -> (allowed keys, code defaults).
WEIGHT_SCHEMAS = {
    "feed_buyer_weights": tuple(DEFAULT_FEED_BUYER_WEIGHTS),
    "feed_buyer_cold_weights": tuple(DEFAULT_FEED_BUYER_COLD_WEIGHTS),
    "feed_seller_weights": tuple(DEFAULT_FEED_SELLER_WEIGHTS),
    "feed_anonymous_weights": tuple(DEFAULT_FEED_ANONYMOUS_WEIGHTS),
    "explore_weights": tuple(DEFAULT_EXPLORE_WEIGHTS),
    "story_weights": tuple(DEFAULT_STORY_WEIGHTS),
    "reel_weights": tuple(DEFAULT_REEL_WEIGHTS),
}

WEIGHT_DEFAULTS = {
    "feed_buyer_weights": DEFAULT_FEED_BUYER_WEIGHTS,
    "feed_buyer_cold_weights": DEFAULT_FEED_BUYER_COLD_WEIGHTS,
    "feed_seller_weights": DEFAULT_FEED_SELLER_WEIGHTS,
    "feed_anonymous_weights": DEFAULT_FEED_ANONYMOUS_WEIGHTS,
    "explore_weights": DEFAULT_EXPLORE_WEIGHTS,
    "story_weights": DEFAULT_STORY_WEIGHTS,
    "reel_weights": DEFAULT_REEL_WEIGHTS,
}


def effective_weights(raw, defaults):
    """Merge a stored weight group over its defaults, ignoring bad values."""
    weights = dict(defaults)
    if isinstance(raw, dict):
        for key in defaults:
            value = raw.get(key)
            if isinstance(value, (int, float)) and not isinstance(value, bool):
                if math.isfinite(float(value)) and value >= 0:
                    weights[key] = float(value)
    return weights


def normalised_weights(weights):
    """Return weights scaled to sum to 1.0 (or {} when nothing is usable)."""
    usable = {
        key: float(value) for key, value in (weights or {}).items()
        if isinstance(value, (int, float)) and not isinstance(value, bool)
        and math.isfinite(float(value)) and value > 0
    }
    total = sum(usable.values())
    if total <= 0:
        return {}
    return {key: value / total for key, value in usable.items()}


def weighted_sum(components, weights):
    """Normalised weighted score, resilient to an invalid weight group."""
    normalised = normalised_weights(weights)
    if not normalised:
        return 0.0
    return sum(
        components.get(name, 0.0) * weight
        for name, weight in normalised.items()
    )


def reel_formats(config):
    raw = getattr(config, "reel_allowed_video_formats", None)
    if isinstance(raw, (list, tuple)):
        cleaned = tuple(
            str(item).lower().lstrip(".") for item in raw
            if str(item).strip()
        )
        if cleaned:
            return cleaned
    return DEFAULT_REEL_FORMATS
