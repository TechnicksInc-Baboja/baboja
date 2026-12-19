import shutil
import struct
import tempfile
from datetime import timedelta
from decimal import Decimal
from urllib.parse import urlparse

from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import override_settings
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APITestCase

from accounts.models import Follow, UserBlock
from discovery.models import DiscoveryConfig
from marketplace.models import BuyerRequest, Category
from platform_settings.models import PlatformSetting
from reels.cleanup import purge_expired_reels
from reels.models import (
    Reel,
    ReelComment,
    ReelCommentAccess,
    ReelReaction,
    ReelReport,
    ReelSave,
    ReelShare,
    ReelView,
)
from transactions.models import Transaction, Wallet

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


def _video_upload(name="reel.mp4"):
    return SimpleUploadedFile(name, b"\x00\x00\x00\x18ftypmp42", content_type="video/mp4")


def _mp4_upload(duration_ms, name="reel.mp4"):
    """A tiny ISO BMFF file with a readable mvhd duration."""
    timescale = 1000
    duration = round(duration_ms * timescale / 1000)
    payload = struct.pack(">I", 0) + b"\x00" * 8 + struct.pack(">II", timescale, duration)
    mvhd = struct.pack(">I", 8 + len(payload)) + b"mvhd" + payload
    moov = struct.pack(">I", 8 + len(mvhd)) + b"moov" + mvhd
    ftyp = struct.pack(">I", 12) + b"ftypisom"
    return SimpleUploadedFile(name, ftyp + moov, content_type="video/mp4")


def _reel(creator, demand=None, *, duration_ms=15000, created_at=None, **kwargs):
    if demand is None and creator.is_buyer:
        demand = _demand(creator)
    reel = Reel.objects.create(
        creator=creator,
        demand=demand,
        duration_ms=duration_ms,
        video=_video_upload(),
        expires_at=kwargs.pop(
            "expires_at", timezone.now() + timedelta(hours=24),
        ),
        **kwargs,
    )
    if created_at is not None:
        Reel.objects.filter(pk=reel.pk).update(created_at=created_at)
        reel.refresh_from_db()
    return reel


class ReelMediaBase(APITestCase):
    def setUp(self):
        # Rolled-back tests reuse primary keys, so a ranked-id cache from an
        # earlier test must never leak into this one.
        cache.clear()
        self.media_root = tempfile.mkdtemp()
        self.override = override_settings(MEDIA_ROOT=self.media_root)
        self.override.enable()

    def tearDown(self):
        self.override.disable()
        shutil.rmtree(self.media_root, ignore_errors=True)


class ExpiredReelCleanupTests(ReelMediaBase):
    def test_expired_reel_cleanup_deletes_media_and_cascades_related_rows(self):
        creator = _user("cleanup-seller", is_seller=True)
        now = timezone.now()
        expired = Reel.objects.create(
            creator=creator,
            video=SimpleUploadedFile("expired.mp4", b"video"),
            thumbnail=SimpleUploadedFile("expired.jpg", b"thumbnail"),
            expires_at=now - timedelta(seconds=1),
        )
        expired_video = expired.video.name
        expired_thumbnail = expired.thumbnail.name
        storage = expired.video.storage
        ReelView.objects.create(reel=expired, viewer=creator)
        active = Reel.objects.create(
            creator=creator,
            video=SimpleUploadedFile("active.mp4", b"video"),
            expires_at=now + timedelta(hours=1),
        )

        purged_count = purge_expired_reels(now=now)

        self.assertEqual(purged_count, 1)
        self.assertFalse(Reel.objects.filter(pk=expired.pk).exists())
        self.assertFalse(ReelView.objects.filter(reel_id=expired.pk).exists())
        self.assertFalse(storage.exists(expired_video))
        self.assertFalse(storage.exists(expired_thumbnail))
        self.assertTrue(Reel.objects.filter(pk=active.pk).exists())


class ReelCreateTests(ReelMediaBase):
    def setUp(self):
        super().setUp()
        self.buyer = _user("buyer", is_buyer=True)
        self.other_buyer = _user("buyer2", is_buyer=True)
        self.seller = _user("seller", is_seller=True)
        self.regular = _user("regular")
        self.demand = _demand(self.buyer)

    def _create(self, **overrides):
        payload = {
            "demand": self.demand.id,
            "caption": "Here is what I need.",
            "duration_ms": 15000,
            "video": _video_upload(),
        }
        payload.update(overrides)
        return self.client.post("/api/reels/", payload, format="multipart")

    def test_non_buyer_or_seller_cannot_create_reel(self):
        self.client.force_authenticate(self.regular)
        res = self._create()
        self.assertEqual(res.status_code, status.HTTP_403_FORBIDDEN)
        self.assertFalse(Reel.objects.exists())

    def test_seller_cannot_create_a_reel(self):
        seller_wallet = Wallet.objects.create(user=self.seller, balance=Decimal("500.00"))
        self.client.force_authenticate(self.seller)

        res = self._create(demand="")

        self.assertEqual(res.status_code, status.HTTP_403_FORBIDDEN)
        self.assertFalse(Reel.objects.exists())
        seller_wallet.refresh_from_db()
        self.assertEqual(seller_wallet.balance, Decimal("500.00"))
        self.assertFalse(
            Transaction.objects.filter(
                wallet=seller_wallet, type=Transaction.Type.REEL_FEE_DEBIT,
            ).exists()
        )

    def test_buyer_creates_reel_linked_to_own_demand(self):
        self.client.force_authenticate(self.buyer)
        res = self._create()
        self.assertEqual(res.status_code, status.HTTP_201_CREATED, res.data)
        reel = Reel.objects.get(pk=res.data["id"])
        self.assertEqual(reel.creator, self.buyer)
        self.assertEqual(reel.demand, self.demand)
        self.assertEqual(reel.duration_ms, 15000)
        self.assertTrue(res.data["video_url"].startswith("http"))
        self.assertEqual(res.data["demand"]["id"], self.demand.id)
        self.assertTrue(res.data["demand"]["is_open"])
        self.assertTrue(res.data["demand"]["is_available_for_offers"])

    def test_buyer_reel_uses_configured_expiry_duration(self):
        PlatformSetting.objects.filter(key="reel_expiry_hours").update(value=48)
        self.client.force_authenticate(self.buyer)
        before = timezone.now()

        res = self._create()

        self.assertEqual(res.status_code, status.HTTP_201_CREATED, res.data)
        reel = Reel.objects.get(pk=res.data["id"])
        self.assertAlmostEqual(
            (reel.expires_at - before).total_seconds(),
            48 * 60 * 60,
            delta=5,
        )

    def test_cannot_link_another_buyers_demand(self):
        self.client.force_authenticate(self.other_buyer)
        res = self._create()
        self.assertEqual(res.status_code, status.HTTP_404_NOT_FOUND)
        self.assertFalse(Reel.objects.exists())

    def test_rejects_non_video_upload(self):
        self.client.force_authenticate(self.buyer)
        res = self._create(
            video=SimpleUploadedFile("notes.pdf", b"%PDF-1.4", content_type="application/pdf"),
        )
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("video", res.data)

    def test_rejects_too_long_video(self):
        self.client.force_authenticate(self.buyer)
        res = self._create(duration_ms=61000)
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("duration_ms", res.data)

    def test_requires_video(self):
        self.client.force_authenticate(self.buyer)
        payload = {
            "demand": self.demand.id,
            "caption": "No file",
            "duration_ms": 5000,
        }
        res = self.client.post("/api/reels/", payload, format="multipart")
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("video", res.data)

    def test_rejects_unapproved_demand(self):
        demand = _demand(
            self.buyer, moderation_status=BuyerRequest.ModerationStatus.PENDING_REVIEW,
        )
        self.client.force_authenticate(self.buyer)
        res = self._create(demand=demand.id)
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("demand", res.data)

    def test_thumbnail_is_owner_only_and_saved(self):
        reel = _reel(self.buyer, self.demand)
        self.client.force_authenticate(self.seller)
        image = SimpleUploadedFile("poster.png", b"\x89PNG\r\n\x1a\n", content_type="image/png")
        res = self.client.post(f"/api/reels/{reel.id}/thumbnail/", {"thumbnail": image})
        self.assertEqual(res.status_code, status.HTTP_403_FORBIDDEN)

        self.client.force_authenticate(self.buyer)
        image = SimpleUploadedFile("poster.png", b"\x89PNG\r\n\x1a\n", content_type="image/png")
        res = self.client.post(f"/api/reels/{reel.id}/thumbnail/", {"thumbnail": image})
        self.assertEqual(res.status_code, status.HTTP_200_OK, res.data)
        self.assertTrue(res.data["thumbnail_url"].startswith("http"))
        reel.refresh_from_db()
        self.assertTrue(reel.thumbnail.name.startswith(f"reels/{reel.pk}/"))


class ReelCommentTests(ReelMediaBase):
    def setUp(self):
        super().setUp()
        self.buyer = _user("comment_buyer", is_buyer=True)
        self.other_buyer = _user("comment_buyer2", is_buyer=True)
        self.seller = _user("comment_seller", is_seller=True)
        self.platform = _user("comment_platform", is_staff=True)
        PlatformSetting.objects.create(
            key="platform_wallet_user_id",
            value=self.platform.id,
            label="Platform wallet",
        )
        self.buyer_wallet = Wallet.objects.create(
            user=self.seller, balance=Decimal("500.00"),
        )
        self.platform_wallet = Wallet.objects.create(user=self.platform)
        self.reel = _reel(self.buyer, _demand(self.buyer))
        self.other_reel = _reel(self.other_buyer, _demand(self.other_buyer))
        self.client.force_authenticate(self.seller)

    def _comment(self, reel, content="Helpful details"):
        return self.client.post(
            f"/api/reels/{reel.id}/comments/",
            {"content": content},
            format="json",
        )

    def test_buyer_reel_comment_requires_explicit_access_purchase(self):
        denied = self._comment(self.reel)
        self.assertEqual(denied.status_code, status.HTTP_402_PAYMENT_REQUIRED)
        self.assertEqual(denied.data["code"], "reel_comment_access_required")
        self.assertFalse(ReelComment.objects.exists())

        access = self.client.post("/api/reels/comment-access/", {}, format="json")
        self.assertEqual(access.status_code, status.HTTP_200_OK, access.data)
        self.assertTrue(access.data["has_access"])
        self.assertEqual(access.data["fee"], "200.00")
        self.assertEqual(access.data["duration_hours"], 24)

        created = self._comment(self.reel)
        self.assertEqual(created.status_code, status.HTTP_201_CREATED, created.data)
        self.assertEqual(created.data["content"], "Helpful details")
        self.assertEqual(created.data["comment_count"], 1)

        self.buyer_wallet.refresh_from_db()
        self.platform_wallet.refresh_from_db()
        self.assertEqual(self.buyer_wallet.balance, Decimal("300.00"))
        self.assertEqual(self.platform_wallet.balance, Decimal("200.00"))
        self.assertEqual(
            Transaction.objects.filter(
                wallet=self.buyer_wallet,
                type=Transaction.Type.REEL_FEE_DEBIT,
            ).count(),
            1,
        )

    def test_buyer_can_comment_on_own_reel_without_paid_access(self):
        self.client.force_authenticate(self.buyer)

        created = self._comment(self.reel, content="Thanks for your interest")

        self.assertEqual(created.status_code, status.HTTP_201_CREATED, created.data)
        self.assertEqual(created.data["content"], "Thanks for your interest")
        self.assertFalse(ReelCommentAccess.objects.filter(user=self.buyer).exists())
        self.assertFalse(
            Transaction.objects.filter(
                wallet__user=self.buyer,
                type=Transaction.Type.REEL_FEE_DEBIT,
            ).exists()
        )

    def test_comment_access_is_shared_across_buyer_reels_for_24_hours(self):
        self.client.post("/api/reels/comment-access/", {}, format="json")

        created = self._comment(self.other_reel, content="Another buyer Reel")

        self.assertEqual(created.status_code, status.HTTP_201_CREATED, created.data)
        self.assertEqual(
            Transaction.objects.filter(
                wallet=self.buyer_wallet,
                type=Transaction.Type.REEL_FEE_DEBIT,
            ).count(),
            1,
        )
        self.assertGreater(
            ReelCommentAccess.objects.get(user=self.seller).expires_at,
            timezone.now() + timedelta(hours=23, minutes=59),
        )

    def test_configured_comment_fee_and_duration_drive_purchase_and_access_metadata(self):
        PlatformSetting.objects.update_or_create(
            key="reel_comment_access_fee",
            defaults={"value": "75.50", "label": "Comment fee"},
        )
        PlatformSetting.objects.update_or_create(
            key="reel_comment_access_hours",
            defaults={"value": "12", "label": "Comment duration"},
        )

        pricing = self.client.get("/api/reels/comment-access/")
        purchased = self.client.post("/api/reels/comment-access/", {}, format="json")

        self.assertEqual(pricing.status_code, status.HTTP_200_OK)
        self.assertEqual(pricing.data["fee"], "75.50")
        self.assertEqual(pricing.data["duration_hours"], 12)
        self.assertEqual(purchased.status_code, status.HTTP_200_OK)
        self.assertEqual(purchased.data["fee"], "75.50")
        access = ReelCommentAccess.objects.get(user=self.seller)
        self.assertAlmostEqual(
            (access.expires_at - timezone.now()).total_seconds(),
            12 * 60 * 60,
            delta=5,
        )

    def test_reel_feed_metadata_uses_configured_posting_and_visibility_values(self):
        PlatformSetting.objects.update_or_create(
            key="reel_seller_post_fee",
            defaults={"value": "450.00", "label": "Post fee"},
        )
        PlatformSetting.objects.update_or_create(
            key="reel_expiry_hours",
            defaults={"value": 36, "label": "Reel visibility"},
        )
        self.client.force_authenticate(self.seller)

        response = self.client.get("/api/reels/")

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data["seller_post_fee"], "450.00")
        self.assertEqual(response.data["reel_duration_hours"], 36)

    def test_expired_comment_access_requires_a_new_purchase(self):
        self.client.post("/api/reels/comment-access/", {}, format="json")
        ReelCommentAccess.objects.filter(user=self.seller).update(
            expires_at=timezone.now() - timedelta(seconds=1),
        )

        denied = self._comment(self.reel)

        self.assertEqual(denied.status_code, status.HTTP_402_PAYMENT_REQUIRED)
        self.assertFalse(ReelComment.objects.exists())

    def test_commenting_on_seller_showcase_does_not_use_buyer_pass(self):
        seller_reel = _reel(
            self.seller,
            caption="Showcase",
            expires_at=timezone.now() + timedelta(hours=24),
        )
        self.client.force_authenticate(self.buyer)

        created = self._comment(seller_reel)

        self.assertEqual(created.status_code, status.HTTP_201_CREATED, created.data)
        self.assertFalse(ReelCommentAccess.objects.exists())

    def test_comment_length_is_limited(self):
        self.client.post("/api/reels/comment-access/", {}, format="json")

        response = self._comment(self.reel, content="x" * 1001)

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("content", response.data)


class ReelFeedTests(ReelMediaBase):
    def setUp(self):
        super().setUp()
        self.buyer_a = _user("buyer_a", is_buyer=True, first_name="Ada")
        self.buyer_b = _user("buyer_b", is_buyer=True, first_name="Bola")
        self.seller = _user("seller", is_seller=True)
        self.demand_a = _demand(self.buyer_a)
        self.demand_b = _demand(self.buyer_b)

    def _feed(self):
        return self.client.get("/api/reels/", {"page_size": 50})

    def test_requires_authentication(self):
        self.assertEqual(
            self.client.get("/api/reels/").status_code,
            status.HTTP_401_UNAUTHORIZED,
        )

    def test_seller_sees_buyer_reels_and_own_reels_are_excluded(self):
        _reel(self.buyer_a, self.demand_a, caption="A")
        _reel(
            self.seller, caption="Mine",
            expires_at=timezone.now() + timedelta(hours=24),
        )

        self.client.force_authenticate(self.seller)
        res = self._feed()
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        captions = [row["caption"] for row in res.data["results"]]
        self.assertEqual(captions, ["A"])
        self.assertEqual(res.data["max_duration_ms"], 60000)

    def test_buyer_sees_active_seller_showcases_but_not_expired_ones(self):
        active = _reel(
            self.seller,
            caption="Seller showcase",
            expires_at=timezone.now() + timedelta(hours=1),
        )
        _reel(
            self.seller,
            caption="Expired showcase",
            expires_at=timezone.now() - timedelta(seconds=1),
        )
        self.client.force_authenticate(self.buyer_a)

        res = self._feed()

        self.assertEqual(res.status_code, status.HTTP_200_OK)
        rows = res.data["results"]
        self.assertEqual([row["id"] for row in rows], [active.id])
        self.assertTrue(rows[0]["creator_is_seller"])
        self.assertIsNone(rows[0]["demand"])

    def test_buyer_sees_other_buyers_reels(self):
        _reel(self.buyer_a, self.demand_a, caption="Other buyer")
        _reel(self.buyer_b, self.demand_b, caption="Own")

        self.client.force_authenticate(self.buyer_b)
        res = self._feed()

        self.assertEqual(res.status_code, status.HTTP_200_OK)
        self.assertEqual(
            [row["caption"] for row in res.data["results"]],
            ["Other buyer"],
        )

    def test_unavailable_demands_are_excluded_from_feed(self):
        _reel(self.buyer_a, self.demand_a, caption="Open")
        completed = _demand(self.buyer_b, status=BuyerRequest.Status.COMPLETED)
        _reel(self.buyer_b, completed, caption="Completed")
        withdrawn = _demand(self.buyer_b, status=BuyerRequest.Status.CANCELLED)
        _reel(self.buyer_b, withdrawn, caption="Withdrawn")
        private = _demand(self.buyer_b, is_public=False)
        _reel(self.buyer_b, private, caption="Private")
        hidden = _demand(
            self.buyer_b, moderation_status=BuyerRequest.ModerationStatus.HIDDEN,
        )
        _reel(self.buyer_b, hidden, caption="Hidden")

        self.client.force_authenticate(self.seller)
        captions = [row["caption"] for row in self._feed().data["results"]]
        self.assertEqual(captions, ["Open"])

    def test_suspended_reel_and_blocked_creator_are_excluded(self):
        _reel(self.buyer_a, self.demand_a, caption="Suspended",
              moderation_status=Reel.ModerationStatus.SUSPENDED)
        _reel(self.buyer_b, self.demand_b, caption="Blocked")
        UserBlock.objects.create(blocker=self.buyer_b, blocked=self.seller)

        self.client.force_authenticate(self.seller)
        self.assertEqual(self._feed().data["results"], [])

    def test_engagement_and_completion_rank_first(self):
        now = timezone.now()
        quiet = _reel(self.buyer_b, self.demand_b, caption="Quiet", created_at=now)
        watched = _reel(self.buyer_a, self.demand_a, caption="Watched", created_at=now)

        ReelView.objects.create(
            reel=watched, viewer=self.seller,
            watched_ms=watched.duration_ms, completed=True,
        )
        ReelReaction.objects.create(reel=watched, user=self.seller)
        ReelSave.objects.create(reel=watched, user=self.seller)

        self.client.force_authenticate(self.seller)
        results = self._feed().data["results"]
        self.assertEqual(results[0]["id"], watched.id)
        self.assertIsNotNone(results[0]["rank_score"])
        self.assertGreater(results[0]["rank_score"], results[1]["rank_score"])
        self.assertEqual([row["id"] for row in results], [watched.id, quiet.id])

    def test_likes_and_comments_improve_reel_ranking(self):
        now = timezone.now()
        quiet = _reel(self.buyer_a, self.demand_a, caption="Quiet", created_at=now)
        liked = _reel(self.buyer_a, self.demand_a, caption="Liked", created_at=now)
        commented = _reel(self.buyer_a, self.demand_a, caption="Commented", created_at=now)

        for reel in (quiet, liked, commented):
            ReelView.objects.create(
                reel=reel, viewer=self.seller, watched_ms=6000,
            )
        ReelReaction.objects.create(reel=liked, user=self.buyer_b)
        ReelComment.objects.create(
            reel=commented, user=self.buyer_b, content="Helpful details",
        )

        self.client.force_authenticate(self.seller)
        rows = self._feed().data["results"]
        scores = {row["caption"]: row["rank_score"] for row in rows}

        self.assertGreater(scores["Liked"], scores["Quiet"])
        self.assertGreater(scores["Commented"], scores["Quiet"])

    def test_opening_without_real_watch_does_not_beat_a_watched_reel(self):
        now = timezone.now()
        tapped = _reel(self.buyer_a, self.demand_a, caption="Tapped", created_at=now)
        watched = _reel(self.buyer_b, self.demand_b, caption="Watched", created_at=now)

        # Two opened-and-abandoned views vs one full watch.
        other_seller = _user("seller2", is_seller=True)
        third = _user("seller3", is_seller=True)
        ReelView.objects.create(reel=tapped, viewer=self.seller, watched_ms=400)
        ReelView.objects.create(reel=tapped, viewer=other_seller, watched_ms=400)
        ReelView.objects.create(
            reel=watched, viewer=third,
            watched_ms=watched.duration_ms, completed=True,
        )

        self.client.force_authenticate(self.seller)
        results = self._feed().data["results"]
        self.assertEqual(results[0]["id"], watched.id)

    def test_followed_creator_breakdown_does_not_hide_eligibility(self):
        Follow.objects.create(follower=self.seller, following=self.buyer_a)
        reel = _reel(self.buyer_a, self.demand_a, caption="Followed")
        self.client.force_authenticate(self.seller)
        row = self._feed().data["results"][0]
        self.assertEqual(row["id"], reel.id)
        self.assertTrue(row["creator_is_following"])


class ReelWatchTests(ReelMediaBase):
    def setUp(self):
        super().setUp()
        self.buyer = _user("buyer", is_buyer=True)
        self.seller = _user("seller", is_seller=True)
        self.reel = _reel(self.buyer, _demand(self.buyer), duration_ms=10000)

    def test_records_playback_progress_and_never_lowers_it(self):
        self.client.force_authenticate(self.seller)
        res = self.client.post(
            f"/api/reels/{self.reel.id}/view/",
            {"watched_ms": 6000, "completed": False}, format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        self.assertTrue(res.data["recorded"])

        self.client.post(
            f"/api/reels/{self.reel.id}/view/",
            {"watched_ms": 3000, "completed": True}, format="json",
        )
        view = ReelView.objects.get(reel=self.reel, viewer=self.seller)
        self.assertEqual(view.watched_ms, 6000)
        self.assertTrue(view.completed)

    def test_watched_ms_is_capped_at_duration(self):
        self.client.force_authenticate(self.seller)
        self.client.post(
            f"/api/reels/{self.reel.id}/view/",
            {"watched_ms": 999999}, format="json",
        )
        view = ReelView.objects.get(reel=self.reel, viewer=self.seller)
        self.assertEqual(view.watched_ms, 10000)

    def test_owner_view_is_not_recorded(self):
        self.client.force_authenticate(self.buyer)
        res = self.client.post(
            f"/api/reels/{self.reel.id}/view/",
            {"watched_ms": 8000, "completed": True}, format="json",
        )
        self.assertFalse(res.data["recorded"])
        self.assertFalse(ReelView.objects.filter(reel=self.reel).exists())


class ReelInteractionTests(ReelMediaBase):
    def setUp(self):
        super().setUp()
        self.buyer = _user("buyer", is_buyer=True)
        self.seller = _user("seller", is_seller=True)
        self.other = _user("other", is_seller=True)
        self.reel = _reel(self.buyer, _demand(self.buyer))

    def test_like_toggle(self):
        self.client.force_authenticate(self.seller)
        res = self.client.post(f"/api/reels/{self.reel.id}/like/")
        self.assertTrue(res.data["liked"])
        self.assertEqual(res.data["like_count"], 1)

        res = self.client.delete(f"/api/reels/{self.reel.id}/like/")
        self.assertFalse(res.data["liked"])
        self.assertEqual(res.data["like_count"], 0)

    def test_owner_cannot_like_own_reel(self):
        self.client.force_authenticate(self.buyer)
        res = self.client.post(f"/api/reels/{self.reel.id}/like/")
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)

    def test_save_toggle(self):
        self.client.force_authenticate(self.seller)
        res = self.client.post(f"/api/reels/{self.reel.id}/save/")
        self.assertTrue(res.data["saved"])
        self.assertEqual(res.data["save_count"], 1)

        res = self.client.delete(f"/api/reels/{self.reel.id}/save/")
        self.assertFalse(res.data["saved"])
        self.assertEqual(res.data["save_count"], 0)

    def test_share_count_ignores_owner(self):
        self.client.force_authenticate(self.seller)
        self.assertEqual(
            self.client.post(f"/api/reels/{self.reel.id}/share/").data["share_count"], 1,
        )

        self.client.force_authenticate(self.buyer)
        self.assertEqual(
            self.client.post(f"/api/reels/{self.reel.id}/share/").data["share_count"], 1,
        )

    def test_report_is_recorded_once(self):
        self.client.force_authenticate(self.seller)
        res = self.client.post(
            f"/api/reels/{self.reel.id}/report/",
            {"reason": "misleading", "details": "Wrong specs"}, format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_201_CREATED)
        report = ReelReport.objects.get(reel=self.reel, reporter=self.seller)
        self.assertEqual(report.reason, "misleading")

        again = self.client.post(
            f"/api/reels/{self.reel.id}/report/", {"reason": "spam"}, format="json",
        )
        self.assertEqual(again.status_code, status.HTTP_400_BAD_REQUEST)

    def test_owner_cannot_report_own_reel(self):
        self.client.force_authenticate(self.buyer)
        res = self.client.post(
            f"/api/reels/{self.reel.id}/report/", {"reason": "spam"}, format="json",
        )
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)


class ReelHistoryTests(ReelMediaBase):
    def setUp(self):
        super().setUp()
        self.buyer = _user("buyer", is_buyer=True)
        self.seller = _user("seller", is_seller=True)

    def test_creator_keeps_history_when_demand_closes(self):
        demand = _demand(self.buyer)
        reel = _reel(self.buyer, demand)
        BuyerRequest.objects.filter(pk=demand.pk).update(
            status=BuyerRequest.Status.COMPLETED,
        )

        self.client.force_authenticate(self.seller)
        self.assertEqual(
            self.client.get(f"/api/reels/{reel.id}/").status_code,
            status.HTTP_404_NOT_FOUND,
        )

        self.client.force_authenticate(self.buyer)
        res = self.client.get("/api/reels/mine/")
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        self.assertEqual(res.data["count"], 1)
        linked = res.data["results"][0]["demand"]
        self.assertEqual(linked["status"], "completed")
        self.assertFalse(linked["is_open"])
        self.assertFalse(linked["is_available_for_offers"])
        self.assertEqual(linked["action_label"], "Demand fulfilled")

        detail = self.client.get(f"/api/reels/{reel.id}/")
        self.assertEqual(detail.status_code, status.HTTP_200_OK)

    def test_seller_cannot_view_seller_reels_or_open_my_reels(self):
        other_seller = _user("another_seller", is_seller=True)
        seller_reels = [
            _reel(self.seller, expires_at=timezone.now() + timedelta(hours=24)),
            _reel(other_seller, expires_at=timezone.now() + timedelta(hours=24)),
        ]
        self.client.force_authenticate(self.seller)

        for seller_reel in seller_reels:
            with self.subTest(reel_id=seller_reel.id):
                self.assertEqual(
                    self.client.get(f"/api/reels/{seller_reel.id}/").status_code,
                    status.HTTP_404_NOT_FOUND,
                )
        self.assertEqual(
            self.client.get("/api/reels/mine/").status_code,
            status.HTTP_403_FORBIDDEN,
        )

    def test_delete_is_owner_only_and_soft(self):
        reel = _reel(self.buyer, _demand(self.buyer))

        self.client.force_authenticate(self.seller)
        self.assertEqual(
            self.client.delete(f"/api/reels/{reel.id}/").status_code,
            status.HTTP_403_FORBIDDEN,
        )

        self.client.force_authenticate(self.buyer)
        self.assertEqual(
            self.client.delete(f"/api/reels/{reel.id}/").status_code,
            status.HTTP_204_NO_CONTENT,
        )
        reel.refresh_from_db()
        self.assertTrue(reel.is_deleted)
        self.assertIsNotNone(reel.deleted_at)

        self.client.force_authenticate(self.seller)
        self.assertEqual(
            self.client.get("/api/reels/").data["results"], [],
        )


class ReelSecurityTests(ReelMediaBase):
    def setUp(self):
        super().setUp()
        self.buyer = _user("buyer", is_buyer=True)
        self.seller = _user("seller", is_seller=True)
        self.other = _user("other", is_seller=True)
        self.demand = _demand(self.buyer)

    def _create(self, **overrides):
        payload = {
            "demand": self.demand.id,
            "caption": "Security check",
            "duration_ms": 15000,
            "video": _video_upload(),
        }
        payload.update(overrides)
        return self.client.post("/api/reels/", payload, format="multipart")

    def test_share_is_deduped_per_viewer_per_day(self):
        reel = _reel(self.buyer, self.demand)
        self.client.force_authenticate(self.seller)

        first = self.client.post(f"/api/reels/{reel.id}/share/")
        second = self.client.post(f"/api/reels/{reel.id}/share/")

        self.assertTrue(first.data["recorded"])
        self.assertFalse(second.data["recorded"])
        self.assertEqual(first.data["share_count"], 1)
        self.assertEqual(second.data["share_count"], 1)
        self.assertEqual(ReelShare.objects.filter(reel=reel).count(), 1)

        self.client.force_authenticate(self.other)
        third = self.client.post(f"/api/reels/{reel.id}/share/")
        self.assertTrue(third.data["recorded"])
        self.assertEqual(third.data["share_count"], 2)

    def test_sub_second_playback_is_not_a_view(self):
        reel = _reel(self.buyer, self.demand)
        self.client.force_authenticate(self.seller)

        ignored = self.client.post(
            f"/api/reels/{reel.id}/view/", {"watched_ms": 400}, format="json",
        )
        self.assertFalse(ignored.data["recorded"])
        self.assertEqual(ignored.data["reason"], "too_short")
        self.assertFalse(ReelView.objects.filter(reel=reel).exists())

        recorded = self.client.post(
            f"/api/reels/{reel.id}/view/", {"watched_ms": 1200}, format="json",
        )
        self.assertTrue(recorded.data["recorded"])
        self.assertEqual(recorded.data["view_count"], 1)

    def test_sub_second_rows_do_not_inflate_feed_view_count(self):
        reel = _reel(self.buyer, self.demand)
        ReelView.objects.create(reel=reel, viewer=self.seller, watched_ms=400)

        self.client.force_authenticate(self.other)
        row = self.client.get("/api/reels/").data["results"][0]
        self.assertEqual(row["id"], reel.id)
        self.assertEqual(row["view_count"], 0)

    def test_media_url_is_signed_and_deleted_reel_stops_serving(self):
        reel = _reel(self.buyer, self.demand)
        self.client.force_authenticate(self.seller)
        url = urlparse(
            self.client.get(f"/api/reels/{reel.id}/").data["video_url"]
        )
        self.assertEqual(url.path, f"/api/reels/media/{reel.id}/video/")
        self.assertIn("token=", url.query)

        served = self.client.get(f"{url.path}?{url.query}")
        self.assertEqual(served.status_code, status.HTTP_200_OK)
        self.assertEqual(
            b"".join(served.streaming_content), b"\x00\x00\x00\x18ftypmp42",
        )
        ranged = self.client.get(
            f"{url.path}?{url.query}", HTTP_RANGE="bytes=4-7",
        )
        self.assertEqual(ranged.status_code, status.HTTP_206_PARTIAL_CONTENT)
        self.assertEqual(ranged["Content-Range"], "bytes 4-7/12")
        self.assertEqual(ranged["Content-Length"], "4")
        self.assertEqual(b"".join(ranged.streaming_content), b"ftyp")

        suffix = self.client.get(
            f"{url.path}?{url.query}", HTTP_RANGE="bytes=-4",
        )
        self.assertEqual(suffix.status_code, status.HTTP_206_PARTIAL_CONTENT)
        self.assertEqual(b"".join(suffix.streaming_content), b"mp42")

        unsatisfiable = self.client.get(
            f"{url.path}?{url.query}", HTTP_RANGE="bytes=12-",
        )
        self.assertEqual(unsatisfiable.status_code, status.HTTP_416_REQUESTED_RANGE_NOT_SATISFIABLE)
        self.assertEqual(unsatisfiable["Content-Range"], "bytes */12")
        zero_suffix = self.client.get(
            f"{url.path}?{url.query}", HTTP_RANGE="bytes=-0",
        )
        self.assertEqual(zero_suffix.status_code, status.HTTP_416_REQUESTED_RANGE_NOT_SATISFIABLE)

        self.client.force_authenticate(self.buyer)
        self.client.delete(f"/api/reels/{reel.id}/")
        self.assertEqual(
            self.client.get(f"{url.path}?{url.query}").status_code,
            status.HTTP_404_NOT_FOUND,
        )

    def test_video_signature_is_checked(self):
        self.client.force_authenticate(self.buyer)
        res = self._create(
            video=SimpleUploadedFile(
                "fake.mp4", b"<html>not a video</html>", content_type="video/mp4",
            ),
        )
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("video", res.data)
        self.assertFalse(Reel.objects.exists())

    def test_server_duration_wins_and_over_limit_is_rejected(self):
        self.client.force_authenticate(self.buyer)
        too_long = self._create(
            video=_mp4_upload(120000), duration_ms=15000,
        )
        self.assertEqual(too_long.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("duration_ms", too_long.data)

        accepted = self._create(video=_mp4_upload(5000), duration_ms=60000)
        self.assertEqual(accepted.status_code, status.HTTP_201_CREATED, accepted.data)
        self.assertEqual(accepted.data["duration_ms"], 5000)

    def test_thumbnail_signature_is_checked(self):
        reel = _reel(self.buyer, self.demand)
        self.client.force_authenticate(self.buyer)
        res = self.client.post(
            f"/api/reels/{reel.id}/thumbnail/",
            {
                "thumbnail": SimpleUploadedFile(
                    "poster.png", b"<script></script>", content_type="image/png",
                )
            },
        )
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("thumbnail", res.data)


class ReelFeatureFlagTests(ReelMediaBase):
    """Section 20: a disabled Reels surface refuses reads, not just the feed."""

    def test_detail_is_refused_when_reels_are_disabled(self):
        buyer = _user("flag-reel-buyer", is_buyer=True)
        reel = _reel(buyer)
        DiscoveryConfig.objects.create(reels_enabled=False)
        self.client.force_authenticate(buyer)

        response = self.client.get(f"/api/reels/{reel.pk}/")

        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)
        self.assertTrue(Reel.objects.filter(pk=reel.pk).exists())

    def test_detail_still_works_when_reels_are_enabled(self):
        buyer = _user("flag-reel-buyer", is_buyer=True)
        reel = _reel(buyer)
        DiscoveryConfig.objects.create(reels_enabled=True)
        self.client.force_authenticate(buyer)

        response = self.client.get(f"/api/reels/{reel.pk}/")

        self.assertEqual(response.status_code, status.HTTP_200_OK)
