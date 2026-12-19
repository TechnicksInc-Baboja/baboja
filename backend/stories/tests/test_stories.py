import shutil
import tempfile
from decimal import Decimal
from urllib.parse import urlparse

from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import override_settings
from django.utils import timezone
from datetime import timedelta
from rest_framework import status
from rest_framework.test import APITestCase

from accounts.models import Follow, UserBlock
from discovery.models import DiscoveryConfig
from marketplace.models import BuyerRequest, Category
from platform_settings.models import PlatformSetting
from stories.models import Story, StoryMedia, StoryReport, StoryView

User = get_user_model()


def _user(name, **kwargs):
    return User.objects.create_user(
        email=f"{name}@test.com", username=name, password="x", **kwargs)


def _demand(buyer, **kwargs):
    category, _ = Category.objects.get_or_create(
        name="General", slug="general")
    defaults = {
        "buyer": buyer,
        "category": category,
        "title": f"Demand by {buyer.username}",
        "budget": Decimal("10.00"),
        "location": "Lagos",
        "status": BuyerRequest.Status.OPEN,
        "is_public": True,
        "moderation_status": BuyerRequest.ModerationStatus.APPROVED,
    }
    defaults.update(kwargs)
    return BuyerRequest.objects.create(**defaults)


def _story(creator, demand=None, *, body="Still looking", hours=24, created_at=None, **kwargs):
    story = Story.objects.create(
        creator=creator,
        demand=demand or _demand(creator),
        body=body,
        expires_at=timezone.now() + timedelta(hours=hours),
        **kwargs,
    )
    if created_at is not None:
        Story.objects.filter(pk=story.pk).update(created_at=created_at)
        story.refresh_from_db()
    return story


class StoryCreateTests(APITestCase):
    def setUp(self):
        self.buyer = _user("buyer", is_buyer=True)
        self.other_buyer = _user("buyer2", is_buyer=True)
        self.seller = _user("seller", is_seller=True)
        self.demand = _demand(self.buyer)

    def test_seller_cannot_create_story(self):
        self.client.force_authenticate(self.seller)
        res = self.client.post(
            "/api/stories/", {"demand": self.demand.id, "body": "Offer time"},
            format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_403_FORBIDDEN)
        self.assertFalse(Story.objects.exists())

    def test_buyer_creates_story_with_configured_expiry(self):
        PlatformSetting.objects.create(
            key="story_expiry_hours", value="12", value_type="decimal",
            label="Story Expiry Duration (Hours)",
        )
        self.client.force_authenticate(self.buyer)
        before = timezone.now()
        res = self.client.post(
            "/api/stories/", {"demand": self.demand.id, "body": "I raised my budget."},
            format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_201_CREATED, res.data)
        story = Story.objects.get(pk=res.data["id"])
        self.assertEqual(story.creator, self.buyer)
        self.assertEqual(story.demand, self.demand)
        delta = story.expires_at - before
        self.assertGreaterEqual(delta, timedelta(hours=11, minutes=59))
        self.assertLessEqual(delta, timedelta(hours=12, minutes=1))
        self.assertEqual(res.data["demand"]["id"], self.demand.id)
        self.assertTrue(res.data["demand"]["is_open"])
        self.assertTrue(res.data["demand"]["is_available_for_offers"])

    def test_cannot_link_another_buyers_demand(self):
        self.client.force_authenticate(self.other_buyer)
        res = self.client.post(
            "/api/stories/", {"demand": self.demand.id, "body": "Not mine"},
            format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_404_NOT_FOUND)
        self.assertFalse(Story.objects.exists())

    def test_requires_text_or_media(self):
        self.client.force_authenticate(self.buyer)
        res = self.client.post("/api/stories/", {"demand": self.demand.id}, format="json")
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("detail", res.data)

    def test_rejects_unsupported_media(self):
        self.client.force_authenticate(self.buyer)
        upload = SimpleUploadedFile("notes.pdf", b"%PDF-1.4", content_type="application/pdf")
        res = self.client.post(
            "/api/stories/",
            {"demand": self.demand.id, "body": "Docs", "media": upload},
            format="multipart",
        )
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertFalse(Story.objects.exists())


class StoryMediaTests(APITestCase):
    def setUp(self):
        self.media_root = tempfile.mkdtemp()
        self.override = override_settings(MEDIA_ROOT=self.media_root)
        self.override.enable()
        self.buyer = _user("buyer", is_buyer=True)
        self.demand = _demand(self.buyer)

    def tearDown(self):
        self.override.disable()
        shutil.rmtree(self.media_root, ignore_errors=True)

    def test_image_upload_is_served_with_absolute_url(self):
        self.client.force_authenticate(self.buyer)
        upload = SimpleUploadedFile("photo.png", b"\x89PNG\r\n\x1a\n", content_type="image/png")
        res = self.client.post(
            "/api/stories/",
            {"demand": self.demand.id, "body": "Photo update", "media": upload},
            format="multipart",
        )
        self.assertEqual(res.status_code, status.HTTP_201_CREATED, res.data)
        self.assertEqual(len(res.data["media"]), 1)
        self.assertEqual(res.data["media"][0]["media_type"], "image")
        self.assertTrue(res.data["media"][0]["url"].startswith("http"))
        self.assertEqual(StoryMedia.objects.filter(story_id=res.data["id"]).count(), 1)

    def _create_story(self, name="photo.png", payload=b"\x89PNG\r\n\x1a\n"):
        upload = SimpleUploadedFile(name, payload, content_type="image/png")
        return self.client.post(
            "/api/stories/",
            {"demand": self.demand.id, "body": "Photo update", "media": upload},
            format="multipart",
        )

    def test_media_url_is_signed_and_served_without_media_tree(self):
        self.client.force_authenticate(self.buyer)
        res = self._create_story()
        self.assertEqual(res.status_code, status.HTTP_201_CREATED, res.data)
        url = urlparse(res.data["media"][0]["url"])
        self.assertEqual(url.path, f"/api/stories/media/{res.data['media'][0]['id']}/")
        self.assertIn("token=", url.query)

        served = self.client.get(f"{url.path}?{url.query}")
        self.assertEqual(served.status_code, status.HTTP_200_OK)
        self.assertEqual(b"".join(served.streaming_content), b"\x89PNG\r\n\x1a\n")

    def test_deleted_story_media_link_stops_working(self):
        self.client.force_authenticate(self.buyer)
        created = self._create_story()
        url = urlparse(created.data["media"][0]["url"])
        media_url = f"{url.path}?{url.query}"

        self.client.delete(f"/api/stories/{created.data['id']}/")
        self.assertEqual(
            self.client.get(media_url).status_code,
            status.HTTP_404_NOT_FOUND,
        )

    def test_tampered_media_token_is_rejected(self):
        self.client.force_authenticate(self.buyer)
        created = self._create_story()
        url = urlparse(created.data["media"][0]["url"])
        self.assertEqual(
            self.client.get(f"{url.path}?token=forged").status_code,
            status.HTTP_403_FORBIDDEN,
        )

    def test_image_signature_is_checked(self):
        self.client.force_authenticate(self.buyer)
        res = self._create_story("fake.png", b"<script>alert(1)</script>")
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("media", res.data)
        self.assertFalse(Story.objects.exists())


class StoryFeedTests(APITestCase):
    def setUp(self):
        # Rolled-back tests reuse primary keys, so a ranked-id cache from an
        # earlier test must never leak into this one.
        cache.clear()
        self.buyer_a = _user("buyer_a", is_buyer=True, first_name="Ada")
        self.buyer_b = _user("buyer_b", is_buyer=True, first_name="Bola")
        self.seller = _user("seller", is_seller=True)
        self.demand_a = _demand(self.buyer_a)
        self.demand_b = _demand(self.buyer_b)

    def _feed(self):
        return self.client.get("/api/stories/", {"page_size": 50})

    def test_seller_can_view_and_followed_buyer_ranks_first(self):
        Follow.objects.create(follower=self.seller, following=self.buyer_a)
        now = timezone.now()
        _story(self.buyer_a, self.demand_a, body="Followed update",
               created_at=now - timedelta(hours=5))
        _story(self.buyer_b, self.demand_b, body="Newest update",
               created_at=now - timedelta(hours=1))

        self.client.force_authenticate(self.seller)
        res = self._feed()
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        bodies = [row["body"] for row in res.data["results"]]
        self.assertEqual(bodies[0], "Followed update")
        self.assertIn("Newest update", bodies)
        self.assertEqual(res.data["expiry_hours"], 24)

    def test_expired_and_suspended_stories_are_excluded(self):
        _story(self.buyer_a, self.demand_a, body="Expired", hours=-1)
        _story(self.buyer_b, self.demand_b, body="Suspended",
               moderation_status=Story.ModerationStatus.SUSPENDED)
        _story(self.buyer_a, self.demand_a, body="Live")

        self.client.force_authenticate(self.seller)
        res = self._feed()
        bodies = [row["body"] for row in res.data["results"]]
        self.assertEqual(bodies, ["Live"])

    def test_viewed_story_remains_in_the_feed_as_viewed(self):
        story = _story(self.buyer_a, self.demand_a, body="Seen")
        self.client.force_authenticate(self.seller)
        before = self._feed()
        self.assertEqual(len(before.data["results"]), 1)

        view = self.client.post(f"/api/stories/{story.id}/view/")
        self.assertEqual(view.status_code, status.HTTP_200_OK)
        self.assertTrue(view.data["viewed"])
        self.assertEqual(view.data["view_count"], 1)

        after = self._feed()
        self.assertEqual(len(after.data["results"]), 1)
        self.assertEqual(after.data["results"][0]["id"], story.id)
        self.assertTrue(after.data["results"][0]["is_viewed"])
        self.assertTrue(StoryView.objects.filter(story=story, viewer=self.seller).exists())

    def test_owner_sees_own_story_without_recording_a_view(self):
        story = _story(self.buyer_a, self.demand_a, body="Mine")
        self.client.force_authenticate(self.buyer_a)
        self.client.post(f"/api/stories/{story.id}/view/")
        self.assertFalse(StoryView.objects.filter(story=story).exists())
        res = self._feed()
        self.assertEqual(res.data["results"][0]["body"], "Mine")
        self.assertTrue(res.data["results"][0]["is_mine"])

    def test_hidden_story_is_removed_and_can_be_restored(self):
        story = _story(self.buyer_a, self.demand_a, body="Hide me")
        self.client.force_authenticate(self.seller)
        self.assertEqual(
            self.client.post(f"/api/stories/{story.id}/hide/").status_code,
            status.HTTP_201_CREATED,
        )
        self.assertEqual(self._feed().data["results"], [])

        self.client.delete(f"/api/stories/{story.id}/hide/")
        self.assertEqual(len(self._feed().data["results"]), 1)

    def test_blocked_creator_is_excluded(self):
        _story(self.buyer_a, self.demand_a, body="Blocked")
        UserBlock.objects.create(blocker=self.buyer_a, blocked=self.seller)
        self.client.force_authenticate(self.seller)
        self.assertEqual(self._feed().data["results"], [])

    def test_private_demand_story_is_owner_history_only(self):
        private_demand = _demand(self.buyer_a, is_public=False)
        _story(self.buyer_a, private_demand, body="Private update")

        self.client.force_authenticate(self.seller)
        self.assertEqual(self._feed().data["results"], [])

        self.client.force_authenticate(self.buyer_a)
        results = self._feed().data["results"]
        self.assertEqual(len(results), 1)
        self.assertTrue(results[0]["is_mine"])


class StoryStatusTests(APITestCase):
    def setUp(self):
        cache.clear()
        self.buyer = _user("buyer", is_buyer=True)
        self.seller = _user("seller", is_seller=True)
        self.demand = _demand(self.buyer)

    def test_fulfilled_demand_story_stays_as_history_not_an_active_demand(self):
        story = _story(self.buyer, self.demand, body="My demand was fulfilled.")
        BuyerRequest.objects.filter(pk=self.demand.pk).update(
            status=BuyerRequest.Status.COMPLETED,
        )

        self.client.force_authenticate(self.seller)
        results = self.client.get("/api/stories/").data["results"]
        self.assertEqual(len(results), 1)
        linked = results[0]["demand"]
        self.assertEqual(linked["status"], "completed")
        self.assertFalse(linked["is_open"])
        self.assertFalse(linked["is_available_for_offers"])
        self.assertEqual(linked["action_label"], "Demand fulfilled")

        detail = self.client.get(f"/api/stories/{story.id}/")
        self.assertEqual(detail.status_code, status.HTTP_200_OK)

    def test_inactive_demand_status_reflects_in_action(self):
        _story(self.buyer, self.demand, body="Withdrawn soon")
        BuyerRequest.objects.filter(pk=self.demand.pk).update(
            status=BuyerRequest.Status.CANCELLED,
        )
        self.client.force_authenticate(self.seller)
        linked = self.client.get("/api/stories/").data["results"][0]["demand"]
        self.assertEqual(linked["action_label"], "Demand withdrawn")
        self.assertFalse(linked["is_available_for_offers"])


class StoryInteractionTests(APITestCase):
    def setUp(self):
        cache.clear()
        self.buyer = _user("buyer", is_buyer=True)
        self.seller = _user("seller", is_seller=True)
        self.other = _user("other", is_seller=True)
        self.story = _story(self.buyer, _demand(self.buyer), body="Interact")

    def test_react_update_and_remove(self):
        self.client.force_authenticate(self.seller)
        res = self.client.post(
            f"/api/stories/{self.story.id}/react/", {"reaction": "like"}, format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        self.assertEqual(res.data["my_reaction"], "like")
        self.assertEqual(res.data["reaction_count"], 1)

        res = self.client.post(
            f"/api/stories/{self.story.id}/react/", {"reaction": "interested"},
            format="json",
        )
        self.assertEqual(res.data["my_reaction"], "interested")
        self.assertEqual(res.data["reaction_count"], 1)

        res = self.client.delete(f"/api/stories/{self.story.id}/react/")
        self.assertIsNone(res.data["my_reaction"])
        self.assertEqual(res.data["reaction_count"], 0)

    def test_owner_cannot_react_to_own_story(self):
        self.client.force_authenticate(self.buyer)
        res = self.client.post(f"/api/stories/{self.story.id}/react/", {}, format="json")
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)

    def test_report_is_recorded_once(self):
        self.client.force_authenticate(self.seller)
        res = self.client.post(
            f"/api/stories/{self.story.id}/report/",
            {"reason": "spam", "details": "Repeated updates"},
            format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_201_CREATED)
        report = StoryReport.objects.get(story=self.story, reporter=self.seller)
        self.assertEqual(report.reason, "spam")
        self.assertEqual(report.status, StoryReport.Status.PENDING)

        again = self.client.post(
            f"/api/stories/{self.story.id}/report/", {"reason": "spam"}, format="json",
        )
        self.assertEqual(again.status_code, status.HTTP_400_BAD_REQUEST)

    def test_owner_cannot_report_own_story(self):
        self.client.force_authenticate(self.buyer)
        res = self.client.post(
            f"/api/stories/{self.story.id}/report/", {"reason": "spam"}, format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)

    def test_delete_is_owner_only_and_soft(self):
        self.client.force_authenticate(self.other)
        res = self.client.delete(f"/api/stories/{self.story.id}/")
        self.assertEqual(res.status_code, status.HTTP_403_FORBIDDEN)

        self.client.force_authenticate(self.buyer)
        res = self.client.delete(f"/api/stories/{self.story.id}/")
        self.assertEqual(res.status_code, status.HTTP_204_NO_CONTENT)
        self.story.refresh_from_db()
        self.assertTrue(self.story.is_deleted)
        self.assertIsNotNone(self.story.deleted_at)

        self.client.force_authenticate(self.other)
        self.assertEqual(
            self.client.get("/api/stories/").data["results"], [],
        )


class StoryHistoryTests(APITestCase):
    def setUp(self):
        cache.clear()
        self.buyer = _user("buyer", is_buyer=True)

    def test_mine_includes_expired_history(self):
        _story(self.buyer, _demand(self.buyer), body="Old update", hours=-2)
        _story(self.buyer, _demand(self.buyer), body="Current update")
        self.client.force_authenticate(self.buyer)
        res = self.client.get("/api/stories/mine/")
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        self.assertEqual(res.data["count"], 2)
        by_body = {row["body"]: row for row in res.data["results"]}
        self.assertTrue(by_body["Old update"]["is_expired"])
        self.assertFalse(by_body["Current update"]["is_expired"])

        feed = self.client.get("/api/stories/").data["results"]
        self.assertEqual([row["body"] for row in feed], ["Current update"])


class StoryAuthTests(APITestCase):
    def test_feed_requires_authentication(self):
        self.assertEqual(
            self.client.get("/api/stories/").status_code,
            status.HTTP_401_UNAUTHORIZED,
        )


class StoryFeatureFlagTests(APITestCase):
    """Section 20: a disabled Stories surface refuses reads, not just the feed."""

    def setUp(self):
        cache.clear()
        self.buyer = _user("flag-story-buyer", is_buyer=True)
        self.story = _story(self.buyer)

    def test_detail_is_refused_when_stories_are_disabled(self):
        DiscoveryConfig.objects.create(stories_enabled=False)
        self.client.force_authenticate(self.buyer)

        response = self.client.get(f"/api/stories/{self.story.pk}/")

        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)
        self.assertTrue(Story.objects.filter(pk=self.story.pk).exists())

    def test_detail_still_works_when_stories_are_enabled(self):
        DiscoveryConfig.objects.create(stories_enabled=True)
        self.client.force_authenticate(self.buyer)

        response = self.client.get(f"/api/stories/{self.story.pk}/")

        self.assertEqual(response.status_code, status.HTTP_200_OK)
