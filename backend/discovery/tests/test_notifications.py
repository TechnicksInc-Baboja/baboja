"""Section 12 — discovery notifications reuse the existing pipeline."""
from datetime import timedelta
from decimal import Decimal

from django.test import TestCase
from django.utils import timezone

from accounts.models import Follow, User, UserBlock
from discovery.models import DemandInteraction, DiscoveryConfig, DiscoveryEvent
from marketplace.models import (BuyerRequest, Category, Notification,
                                NotificationPreference, Offer)
from reels.models import Reel
from stories.models import Story

from apps.matching_engine.models import NotificationDispatch

DISCOVERY_TYPES = (
    "new_demand_for_you", "new_story_for_you", "new_reel_for_you",
    "demand_activity", "demand_updated",
)


def make_demand(buyer, category, *, title="Bulk chairs", status=None):
    demand = BuyerRequest.objects.create(
        buyer=buyer, category=category, title=title,
        budget=Decimal("100.00"), location="Lagos, NG",
    )
    BuyerRequest.objects.filter(pk=demand.pk).update(
        status=status or BuyerRequest.Status.OPEN,
        moderation_status=BuyerRequest.ModerationStatus.APPROVED,
    )
    demand.refresh_from_db()
    return demand


def make_live_demand_via_approval(buyer, category, **kwargs):
    demand = BuyerRequest.objects.create(
        buyer=buyer, category=category,
        title=kwargs.get("title", "Bulk chairs"),
        budget=Decimal("100.00"), location="Lagos, NG",
    )
    demand.moderation_status = BuyerRequest.ModerationStatus.APPROVED
    demand.save(update_fields=["moderation_status", "updated_at"])
    demand.refresh_from_db()
    return demand


class DiscoveryNotificationBase(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.buyer = User.objects.create_user(
            email="buyer@example.com", password="pass12345", username="buyer",
            first_name="Bea", last_name="Buyer", is_buyer=True,
        )
        cls.buyer2 = User.objects.create_user(
            email="buyer2@example.com", password="pass12345", username="buyer2",
            first_name="Bo", last_name="Buyer", is_buyer=True,
        )
        cls.follower = User.objects.create_user(
            email="follower@example.com", password="pass12345",
            username="follower", first_name="Fay", last_name="Follower",
            is_seller=True,
        )
        cls.other_seller = User.objects.create_user(
            email="other@example.com", password="pass12345", username="other",
            first_name="Ola", last_name="Other", is_seller=True,
        )
        cls.outsider = User.objects.create_user(
            email="outsider@example.com", password="pass12345",
            username="outsider", first_name="Nia", last_name="Outsider",
            is_seller=True,
        )
        cls.category = Category.objects.create(name="Electronics", slug="electronics")
        cls.other_category = Category.objects.create(name="Furniture", slug="furniture")
        Follow.objects.create(follower=cls.follower, following=cls.buyer)

    def discovery_notifications(self, user):
        return Notification.objects.filter(
            recipient=user, type__in=DISCOVERY_TYPES,
        )

    def set_config(self, **fields):
        config = DiscoveryConfig.objects.create(**fields)
        return config


class NewDemandNotificationTests(DiscoveryNotificationBase):
    def test_approval_notifies_following_seller_once(self):
        demand = make_live_demand_via_approval(self.buyer, self.category)

        self.assertEqual(
            self.discovery_notifications(self.follower).count(), 1)
        self.assertEqual(
            self.discovery_notifications(self.follower).first().type,
            "new_demand_for_you",
        )
        self.assertEqual(
            self.discovery_notifications(self.outsider).count(), 0)

        # Re-saving the same approved demand must not notify again.
        demand.moderation_status = BuyerRequest.ModerationStatus.APPROVED
        demand.save(update_fields=["moderation_status", "updated_at"])
        self.assertEqual(
            self.discovery_notifications(self.follower).count(), 1)

    def test_matching_engine_recipients_are_skipped(self):
        demand = make_demand(self.buyer, self.category)
        NotificationDispatch.objects.create(
            dedupe_key="sellers_matched:%s:%s" % (self.follower.pk, demand.pk),
            event="sellers_matched", recipient_id=self.follower.pk,
            demand_id=demand.pk,
        )
        demand.moderation_status = BuyerRequest.ModerationStatus.APPROVED
        demand.save(update_fields=["moderation_status", "updated_at"])

        self.assertEqual(
            self.discovery_notifications(self.follower).count(), 0)

    def test_new_demand_requires_follow(self):
        # A seller who showed category interest but does not follow the
        # buyer is left to the matching engine's own opportunity alert.
        make_live_demand_via_approval(self.buyer, self.category)
        self.assertEqual(
            self.discovery_notifications(self.outsider).count(), 0)

    def test_blocked_recipient_is_skipped(self):
        UserBlock.objects.create(blocker=self.buyer, blocked=self.follower)
        make_live_demand_via_approval(self.buyer, self.category)
        self.assertEqual(
            self.discovery_notifications(self.follower).count(), 0)

    def test_daily_cap_limits_discovery_notifications(self):
        DiscoveryConfig.objects.create(notification_daily_cap=1)
        make_live_demand_via_approval(self.buyer, self.category, title="One")
        make_live_demand_via_approval(self.buyer, self.category, title="Two")

        self.assertEqual(
            self.discovery_notifications(self.follower).count(), 1)
        suppressed = NotificationDispatch.objects.filter(
            event="new_demand_for_you",
            recipient_id=self.follower.pk,
            channel_results={"skipped": "daily_cap"},
        )
        self.assertEqual(suppressed.count(), 1)

    def test_disabled_config_sends_nothing(self):
        DiscoveryConfig.objects.create(notifications_enabled=False)
        make_live_demand_via_approval(self.buyer, self.category)
        self.assertEqual(
            Notification.objects.filter(type__in=DISCOVERY_TYPES).count(), 0)

    def test_channel_preferences_are_respected(self):
        NotificationPreference.objects.create(
            user=self.follower,
            channels={"new_demand_for_you": []},
        )
        make_live_demand_via_approval(self.buyer, self.category)
        self.assertEqual(
            self.discovery_notifications(self.follower).count(), 0)

    def test_push_disabled_marks_row_skipped(self):
        NotificationPreference.objects.create(
            user=self.follower, channels={"new_demand_for_you": ["in_app"]},
            push_enabled=False,
        )
        make_live_demand_via_approval(self.buyer, self.category)
        row = self.discovery_notifications(self.follower).first()
        self.assertIsNotNone(row)
        self.assertEqual(row.push_status, "skipped")


class ContentNotificationTests(DiscoveryNotificationBase):
    def test_story_notifies_follower_but_not_creator(self):
        demand = make_demand(self.buyer, self.category)
        Story.objects.create(
            creator=self.buyer, demand=demand,
            expires_at=timezone.now() + timedelta(days=3),
        )
        self.assertEqual(
            Notification.objects.filter(
                type="new_story_for_you", recipient=self.follower).count(), 1)
        self.assertEqual(
            Notification.objects.filter(
                type="new_story_for_you", recipient=self.buyer).count(), 0)

    def test_story_about_closed_demand_is_not_promoted(self):
        demand = make_demand(self.buyer, self.category,
                             status=BuyerRequest.Status.COMPLETED)
        Story.objects.create(
            creator=self.buyer, demand=demand,
            expires_at=timezone.now() + timedelta(days=3),
        )
        self.assertEqual(
            Notification.objects.filter(type="new_story_for_you").count(), 0)

    def test_new_reel_notifies_follower(self):
        demand = make_demand(self.buyer, self.category)
        Reel.objects.create(
            creator=self.buyer, demand=demand, caption="Look at this",
            video="reels/example.mp4",
            expires_at=timezone.now() + timedelta(hours=24),
        )
        self.assertEqual(
            Notification.objects.filter(
                type="new_reel_for_you", recipient=self.follower).count(), 1)

    def test_impressions_never_notify(self):
        demand = make_demand(self.buyer, self.category)
        DiscoveryEvent.objects.create(
            user=self.follower, actor_key=f"u{self.follower.pk}",
            event_type=DiscoveryEvent.Type.DEMAND_IMPRESSION,
            object_type=DiscoveryEvent.ObjectType.DEMAND,
            object_id=demand.pk, dedupe_key="impression-test",
        )
        self.assertEqual(
            Notification.objects.filter(type__in=DISCOVERY_TYPES).count(), 0)


class DemandActivityTests(DiscoveryNotificationBase):
    def test_view_milestone_notifies_buyer(self):
        demand = make_demand(self.buyer, self.category)
        for i in range(10):
            DemandInteraction.objects.create(
                demand=demand, actor_key=f"guest-{i}",
                kind=DemandInteraction.Kind.DETAIL_VIEW,
            )
        rows = Notification.objects.filter(
            recipient=self.buyer, type="demand_activity")
        self.assertEqual(rows.count(), 1)
        self.assertIn("10 views", rows.first().message)

    def test_impressions_below_milestone_stay_silent(self):
        demand = make_demand(self.buyer, self.category)
        for i in range(9):
            DemandInteraction.objects.create(
                demand=demand, actor_key=f"guest-{i}",
                kind=DemandInteraction.Kind.DETAIL_VIEW,
            )
        self.assertEqual(
            Notification.objects.filter(type="demand_activity").count(), 0)


class DemandUpdateTests(DiscoveryNotificationBase):
    def test_meaningful_edit_notifies_offer_sellers(self):
        demand = make_demand(self.buyer, self.category)
        Offer.objects.create(
            buyer_request=demand, seller=self.follower,
            offered_price=Decimal("90.00"), message="Offer", delivery_days=3,
        )
        Offer.objects.create(
            buyer_request=demand, seller=self.other_seller,
            offered_price=Decimal("95.00"), message="Offer", delivery_days=4,
        )

        demand.budget = Decimal("150.00")
        demand.save(update_fields=["budget", "updated_at"])

        updated = Notification.objects.filter(type="demand_updated")
        self.assertEqual(
            set(updated.values_list("recipient_id", flat=True)),
            {self.follower.pk, self.other_seller.pk},
        )
        self.assertEqual(
            Notification.objects.filter(
                type="demand_updated", recipient=self.buyer).count(), 0)

        # An unchanged save is not an update.
        demand.save(update_fields=["budget", "updated_at"])
        self.assertEqual(updated.count(), 2)

    def test_view_counter_save_is_not_an_update(self):
        demand = make_demand(self.buyer, self.category)
        Offer.objects.create(
            buyer_request=demand, seller=self.follower,
            offered_price=Decimal("90.00"), message="Offer", delivery_days=3,
        )
        demand.total_views += 1
        demand.save(update_fields=["total_views", "updated_at"])
        self.assertEqual(
            Notification.objects.filter(type="demand_updated").count(), 0)
