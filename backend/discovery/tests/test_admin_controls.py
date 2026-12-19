"""Section 13 — administrative discovery controls."""
from datetime import timedelta
from decimal import Decimal

from django.core.cache import cache
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APITestCase

from accounts.models import (
    AuditLog,
    StaffPermission,
    StaffPermissionAssignment,
    StaffProfile,
    User,
)
from discovery.config import DEFAULT_FEED_BUYER_WEIGHTS
from discovery.models import DemandInteraction, DiscoveryConfig, DiscoveryEvent
from discovery.tests.test_explore import add_interaction, age_demand, create_demand
from marketplace.models import Category, Offer
from reels.models import Reel, ReelReport, ReelView
from stories.models import Story, StoryReport

SETTINGS_URL = "/api/admin/discovery/settings/"
ANALYTICS_URL = "/api/admin/discovery/analytics/"


def make_user(email, **extra):
    return User.objects.create_user(
        email=email, password="testpass123",
        username=email.split("@")[0], **extra,
    )


def make_staff(email, role, codenames):
    user = make_user(email, is_staff=True)
    profile = StaffProfile.objects.create(user=user, role=role)
    for permission in StaffPermission.objects.filter(codename__in=codenames):
        StaffPermissionAssignment.objects.create(
            staff_profile=profile, permission=permission,
        )
    return user


def make_story(creator, demand, **extra):
    defaults = {
        "body": "Fresh stock arrived",
        "expires_at": timezone.now() + timedelta(hours=12),
    }
    defaults.update(extra)
    return Story.objects.create(creator=creator, demand=demand, **defaults)


def make_reel(creator, demand, **extra):
    defaults = {
        "caption": "Look at this demand",
        "video": "reels/test.mp4",
        "duration_ms": 15000,
        "expires_at": timezone.now() + timedelta(hours=24),
    }
    defaults.update(extra)
    return Reel.objects.create(creator=creator, demand=demand, **defaults)


class AdminControlBase(APITestCase):
    @classmethod
    def setUpTestData(cls):
        cls.buyer = make_user("buyer@example.com", is_buyer=True)
        cls.other_buyer = make_user("buyer2@example.com", is_buyer=True)
        cls.seller = make_user("seller@example.com", is_seller=True)
        cls.reporter = make_user("reporter@example.com", is_buyer=True)
        cls.super_admin = make_staff(
            "super@example.com", StaffProfile.Role.CHIEF,
            ["manage_discovery", "moderate_content", "view_reports"],
        )
        cls.moderator = make_staff(
            "moderator@example.com", StaffProfile.Role.STAFF,
            ["moderate_content", "view_reports"],
        )
        cls.viewer = make_user("viewer@example.com", is_staff=True)
        StaffProfile.objects.create(
            user=cls.viewer, role=StaffProfile.Role.STAFF,
        )
        cls.category = Category.objects.create(name="Chairs", slug="chairs")
        cls.demand = create_demand(cls.buyer, cls.category, title="Chairs")

    def setUp(self):
        cache.clear()

    def authenticate(self, user):
        self.client.force_authenticate(user=user)


class SettingsValidationTests(AdminControlBase):
    def test_get_returns_effective_default_weights_and_features(self):
        self.authenticate(self.super_admin)

        response = self.client.get(SETTINGS_URL)

        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)
        self.assertTrue(response.data["feed_enabled"])
        self.assertAlmostEqual(
            sum(response.data["feed_buyer_weights"].values()), 1.0, places=4,
        )
        self.assertIn("story_expiry_hours", response.data)
        self.assertEqual(response.data["interaction_retention_days"], 90)
        self.assertEqual(response.data["event_retention_days"], 90)

    def test_retention_days_are_editable_but_never_below_the_ranking_window(self):
        self.authenticate(self.super_admin)

        rejected = self.client.patch(
            SETTINGS_URL, {"interaction_retention_days": 30}, format="json",
        )
        self.assertEqual(rejected.status_code, status.HTTP_400_BAD_REQUEST)

        accepted = self.client.patch(
            SETTINGS_URL,
            {"interaction_retention_days": 45, "event_retention_days": 45},
            format="json",
        )
        self.assertEqual(accepted.status_code, status.HTTP_200_OK, accepted.data)
        self.assertEqual(accepted.data["interaction_retention_days"], 45)
        self.assertEqual(DiscoveryConfig.load().event_retention_days, 45)

    def test_patch_normalises_a_weight_group_and_audits(self):
        self.authenticate(self.super_admin)
        weights = dict(DEFAULT_FEED_BUYER_WEIGHTS)
        weights["interest"] = 0.6
        weights["freshness"] = 0.4

        response = self.client.patch(
            SETTINGS_URL, {"feed_buyer_weights": weights}, format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)
        saved = DiscoveryConfig.load().feed_buyer_weights
        self.assertAlmostEqual(sum(saved.values()), 1.0, places=4)
        self.assertGreater(saved["interest"], saved["freshness"])
        self.assertTrue(
            AuditLog.objects.filter(action="discovery_settings_updated").exists()
        )

    def test_partial_weight_group_is_rejected(self):
        self.authenticate(self.super_admin)

        response = self.client.patch(
            SETTINGS_URL,
            {"feed_buyer_weights": {"interest": 1.0}},
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("feed_buyer_weights", response.data)

    def test_invalid_values_are_rejected(self):
        self.authenticate(self.super_admin)
        cases = [
            {"diversity_exploration_ratio": 1.5},
            {"diversity_soft_cap": 0},
            {"reel_max_upload_mb": 0},
            {"reel_allowed_video_formats": ["exe"]},
            {"reel_allowed_video_formats": []},
            {"min_trending_engagement": -1},
            {"unknown_setting": True},
        ]
        for payload in cases:
            with self.subTest(payload=payload):
                response = self.client.patch(SETTINGS_URL, payload, format="json")
                self.assertEqual(
                    response.status_code, status.HTTP_400_BAD_REQUEST, response.data,
                )

    def test_invalid_stored_json_does_not_break_discovery(self):
        DiscoveryConfig.objects.create(feed_buyer_weights={"interest": "nope"})
        self.authenticate(self.buyer)

        feed = self.client.get("/api/discovery/feed/")
        explore = self.client.get("/api/discovery/explore/")

        self.assertEqual(feed.status_code, status.HTTP_200_OK, feed.data)
        self.assertEqual(explore.status_code, status.HTTP_200_OK, explore.data)

    def test_permission_required(self):
        self.authenticate(self.viewer)
        self.assertEqual(
            self.client.get(SETTINGS_URL).status_code,
            status.HTTP_403_FORBIDDEN,
        )
        self.authenticate(self.moderator)
        self.assertEqual(
            self.client.get(SETTINGS_URL).status_code,
            status.HTTP_403_FORBIDDEN,
        )
        self.assertEqual(
            self.client.get(ANALYTICS_URL).status_code, status.HTTP_200_OK,
        )


class FeatureGateTests(AdminControlBase):
    def test_feed_can_be_disabled(self):
        DiscoveryConfig.objects.create(feed_enabled=False)
        self.authenticate(self.buyer)

        response = self.client.get("/api/discovery/feed/")

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertFalse(response.data["feed_enabled"])
        self.assertEqual(response.data["results"], [])

    def test_explore_can_be_disabled(self):
        DiscoveryConfig.objects.create(explore_enabled=False)
        self.authenticate(self.buyer)

        response = self.client.get("/api/discovery/explore/")
        section = self.client.get("/api/discovery/explore/trending/")

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertFalse(response.data["enabled"])
        self.assertEqual(response.data["trending"], [])
        self.assertEqual(section.status_code, status.HTTP_200_OK)
        self.assertEqual(section.data["results"], [])

    def test_stories_can_be_disabled(self):
        DiscoveryConfig.objects.create(stories_enabled=False)
        self.authenticate(self.buyer)

        listing = self.client.get("/api/stories/")
        creation = self.client.post(
            "/api/stories/", {"demand": self.demand.pk, "body": "Hi"},
        )

        self.assertEqual(listing.status_code, status.HTTP_200_OK)
        self.assertFalse(listing.data["enabled"])
        self.assertEqual(creation.status_code, status.HTTP_403_FORBIDDEN)

    def test_reels_can_be_disabled_and_limits_are_exposed(self):
        DiscoveryConfig.objects.create(
            reels_enabled=False,
            reel_max_upload_mb=25,
            reel_max_duration_seconds=30,
            reel_allowed_video_formats=["mp4"],
        )
        self.authenticate(self.buyer)

        listing = self.client.get("/api/reels/")
        creation = self.client.post(
            "/api/reels/", {"demand": self.demand.pk, "caption": "Hi"},
        )

        self.assertEqual(listing.status_code, status.HTTP_200_OK)
        self.assertFalse(listing.data["enabled"])
        self.assertEqual(listing.data["max_video_bytes"], 25 * 1024 * 1024)
        self.assertEqual(listing.data["max_duration_ms"], 30000)
        self.assertEqual(listing.data["allowed_video_formats"], ["mp4"])
        self.assertEqual(creation.status_code, status.HTTP_403_FORBIDDEN)

    def test_visibility_rules_filter_feed(self):
        visible = create_demand(self.other_buyer, self.category, title="Warm")
        cheap = create_demand(self.other_buyer, self.category, title="Cheap")
        BuyerRequest = type(cheap)
        BuyerRequest.objects.filter(pk=visible.pk).update(budget=Decimal("75.00"))
        BuyerRequest.objects.filter(pk=cheap.pk).update(budget=Decimal("10.00"))
        age_demand(cheap, 40)
        DiscoveryConfig.objects.create(
            visibility_min_budget=Decimal("50.00"),
            visibility_max_demand_age_days=30,
        )
        self.authenticate(self.buyer)

        response = self.client.get("/api/discovery/feed/?tab=latest")

        ids = [row["id"] for row in response.data["results"]]
        self.assertNotIn(cheap.pk, ids)
        self.assertIn(visible.pk, ids)


class ModerationTests(AdminControlBase):
    def test_reported_story_can_be_removed_with_reviewer_recorded(self):
        story = make_story(self.buyer, self.demand)
        report = StoryReport.objects.create(
            story=story, reporter=self.reporter, reason="inappropriate",
        )
        self.authenticate(self.moderator)

        listing = self.client.get(
            "/api/admin/discovery/moderation/reports/?content=story&status=pending",
        )
        response = self.client.post(
            f"/api/admin/discovery/moderation/reports/story/{report.pk}/",
            {"action": "remove", "note": "Violates media policy."},
            format="json",
        )

        self.assertEqual(listing.status_code, status.HTTP_200_OK)
        self.assertEqual(len(listing.data["results"]), 1)
        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)
        report.refresh_from_db()
        story.refresh_from_db()
        self.assertEqual(report.status, StoryReport.Status.ACTIONED)
        self.assertEqual(report.reviewed_by, self.moderator)
        self.assertEqual(report.resolution_note, "Violates media policy.")
        self.assertEqual(story.moderation_status, Story.ModerationStatus.SUSPENDED)

    def test_reported_reel_can_be_dismissed(self):
        reel = make_reel(self.buyer, self.demand)
        report = ReelReport.objects.create(
            reel=reel, reporter=self.reporter, reason="spam",
        )
        self.authenticate(self.moderator)

        response = self.client.post(
            f"/api/admin/discovery/moderation/reports/reel/{report.pk}/",
            {"action": "dismiss"},
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)
        report.refresh_from_db()
        reel.refresh_from_db()
        self.assertEqual(report.status, ReelReport.Status.REVIEWED)
        self.assertEqual(reel.moderation_status, Reel.ModerationStatus.APPROVED)

    def test_content_can_be_suspended_restored_and_deleted(self):
        story = make_story(self.buyer, self.demand)
        self.authenticate(self.moderator)

        suspended = self.client.post(
            f"/api/admin/discovery/moderation/content/story/{story.pk}/",
            {"action": "suspend"},
            format="json",
        )
        story.refresh_from_db()
        self.assertEqual(suspended.status_code, status.HTTP_200_OK)
        self.assertEqual(story.moderation_status, Story.ModerationStatus.SUSPENDED)

        self.client.post(
            f"/api/admin/discovery/moderation/content/story/{story.pk}/",
            {"action": "restore"},
            format="json",
        )
        story.refresh_from_db()
        self.assertEqual(story.moderation_status, Story.ModerationStatus.APPROVED)

        self.client.post(
            f"/api/admin/discovery/moderation/content/story/{story.pk}/",
            {"action": "remove"},
            format="json",
        )
        story.refresh_from_db()
        self.assertTrue(story.is_deleted)
        self.assertIsNotNone(story.deleted_at)

    def test_unavailable_content_is_listed(self):
        closed = create_demand(
            self.buyer, self.category, title="Closed",
            status_value="matched",
        )
        story = make_story(self.buyer, closed)
        self.authenticate(self.moderator)

        response = self.client.get(
            "/api/admin/discovery/moderation/unavailable/",
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        ids = [(row["content"], row["id"]) for row in response.data["results"]]
        self.assertIn(("story", story.pk), ids)
        self.assertIn("demand matched", response.data["results"][0]["reasons"])

    def test_suspicious_engagement_flags_views_without_watch_time(self):
        reel = make_reel(self.buyer, self.demand)
        viewers = [
            make_user(f"watcher{i}@example.com") for i in range(SUSPICIOUS_FLOOR)
        ]
        ReelView.objects.bulk_create([
            ReelView(reel=reel, viewer=viewer, watched_ms=50, completed=False)
            for viewer in viewers
        ])
        self.authenticate(self.moderator)

        response = self.client.get(
            "/api/admin/discovery/moderation/suspicious-engagement/",
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        flagged = {row["id"] for row in response.data["reels"]}
        self.assertIn(reel.pk, flagged)


SUSPICIOUS_FLOOR = 20


class AnalyticsTests(AdminControlBase):
    def test_report_includes_surface_metrics_and_attribution_labels(self):
        now = timezone.now()
        DiscoveryEvent.objects.create(
            dedupe_key="impression-1",
            actor_key="u1",
            event_type=DiscoveryEvent.Type.DEMAND_IMPRESSION,
            object_type=DiscoveryEvent.ObjectType.DEMAND,
            object_id=self.demand.pk,
            metadata={"surface": "feed"},
        )
        DiscoveryEvent.objects.create(
            dedupe_key="impression-2",
            actor_key="u2",
            event_type=DiscoveryEvent.Type.DEMAND_IMPRESSION,
            object_type=DiscoveryEvent.ObjectType.DEMAND,
            object_id=self.demand.pk,
            metadata={"surface": "explore"},
        )
        add_interaction(self.demand, "viewer")
        Offer.objects.bulk_create([
            Offer(
                buyer_request=self.demand, seller=self.seller,
                offered_price=Decimal("90.00"), message="Offer", delivery_days=3,
            ),
        ])
        DemandInteraction.objects.filter(demand=self.demand).update(created_at=now)
        self.authenticate(self.super_admin)

        response = self.client.get(f"{ANALYTICS_URL}?days=30")

        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)
        data = response.data
        self.assertEqual(data["impressions"]["total"], 2)
        self.assertEqual(data["impressions"]["feed"], 1)
        self.assertEqual(data["impressions"]["explore"], 1)
        self.assertEqual(data["demand_to_offer"]["demands_with_offers"], 1)
        self.assertIn("Correlational", data["demand_to_offer"]["attribution"])
        self.assertIn("Limited attribution", data["completed_orders"]["attribution"])
        self.assertTrue(data["by_category"])
        self.assertEqual(data["by_category"][0]["category"], "Chairs")

    def test_invalid_window_is_rejected(self):
        self.authenticate(self.super_admin)
        response = self.client.get(f"{ANALYTICS_URL}?days=1000")
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
RANKING_COMPARISON_URL = "/api/admin/discovery/ranking/comparison/"


class Section20FlagTests(AdminControlBase):
    def test_new_flags_are_exposed_and_editable(self):
        self.authenticate(self.super_admin)

        data = self.client.get(SETTINGS_URL).data
        for flag in (
            "ranking_enabled",
            "behavioural_personalisation_enabled",
            "trending_demands_enabled",
        ):
            self.assertIn(flag, data)
        self.assertIn("ranking_rollout_percent", data)

        response = self.client.patch(
            SETTINGS_URL,
            {
                "ranking_enabled": False,
                "ranking_rollout_percent": 25,
                "behavioural_personalisation_enabled": False,
                "trending_demands_enabled": False,
            },
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)
        self.assertFalse(response.data["ranking_enabled"])
        self.assertEqual(response.data["ranking_rollout_percent"], 25)
        self.assertFalse(response.data["behavioural_personalisation_enabled"])
        self.assertFalse(response.data["trending_demands_enabled"])

    def test_rollout_percent_is_bounded(self):
        self.authenticate(self.super_admin)

        for value in (-1, 101):
            response = self.client.patch(
                SETTINGS_URL,
                {"ranking_rollout_percent": value},
                format="json",
            )
            self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_disabling_ranking_keeps_the_feed_and_serves_chronological(self):
        for index in range(3):
            create_demand(self.other_buyer, self.category, title=f"Demand {index}")
        DiscoveryConfig.objects.create(ranking_enabled=False)
        self.authenticate(self.buyer)

        response = self.client.get("/api/discovery/feed/", {"page_size": 50})

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data["ranking_mode"], "chronological")
        self.assertTrue(response.data["results"])
        created = [row["created_at"] for row in response.data["results"]]
        self.assertEqual(created, sorted(created, reverse=True))


class RankingComparisonTests(AdminControlBase):
    def test_permission_required(self):
        self.authenticate(self.buyer)
        self.assertEqual(
            self.client.get(RANKING_COMPARISON_URL).status_code,
            status.HTTP_403_FORBIDDEN,
        )
        self.authenticate(self.moderator)
        self.assertEqual(
            self.client.get(RANKING_COMPARISON_URL).status_code,
            status.HTTP_200_OK,
        )

    def test_returns_legacy_and_ranked_orders_with_metrics(self):
        for index in range(4):
            demand = create_demand(
                self.other_buyer, self.category, title=f"Demand {index}",
            )
            add_interaction(demand, f"actor-{index}")
        self.authenticate(self.super_admin)

        response = self.client.get(
            RANKING_COMPARISON_URL, {"tab": "for-you", "limit": 10},
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)
        data = response.data
        self.assertEqual(data["tab"], "for-you")
        self.assertIn(data["served_mode"], ("ranked", "chronological"))
        self.assertEqual(data["limit"], 10)
        self.assertEqual(len(data["legacy"]), len(data["ranked"]))
        self.assertTrue(data["legacy"])
        self.assertIn("overlap_at_10", data["metrics"])
        self.assertIn("rank_changed", data["metrics"])
        self.assertGreaterEqual(data["candidate_count"], len(data["legacy"]))

    def test_invalid_parameters_are_rejected(self):
        self.authenticate(self.super_admin)
        for params in (
            {"tab": "magic"},
            {"limit": 0},
            {"limit": 101},
            {"budget": "huge"},
            {"category": "chairs"},
        ):
            response = self.client.get(RANKING_COMPARISON_URL, params)
            self.assertEqual(
                response.status_code, status.HTTP_400_BAD_REQUEST, params,
            )
