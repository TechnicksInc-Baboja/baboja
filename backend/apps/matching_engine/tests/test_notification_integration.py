"""Phase 9 — notification integration tests.

Seller/buyer event notifications, push delivery through the real
device-token pipeline, deduplication and delivery-status recording.
"""
from datetime import timedelta
from decimal import Decimal
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone

from accounts.models import SellerProfile
from marketplace.models import (BuyerRequest, Category, Notification,
                                NotificationPreference, Offer,
                                PushSubscription)
from transactions.models import Transaction, Wallet

from ..models import (DemandMatchState, DemandStateLog, MatchNotificationLog,
                      NotificationDispatch, NotificationWave, ScoreRecord,
                      SellerMatchingStatus)
from ..selectors import get_demand_data, get_matching_config
from ..services.matcher import Matcher
from ..services.notification_events import (budget_privacy_permits,
                                            build_seller_match_message,
                                            notify_demand_event,
                                            opportunity_url)
from ..signals import on_offer_removed, on_order_completed
from ..tasks import (dispatch_demand_event_task, notify_admin_restriction_task,
                     notify_contact_expiry_task,
                     notify_expiring_opportunities_task)

User = get_user_model()


def _force_celery_eager():
    try:
        from celery import current_app
        current_app.conf.task_always_eager = True
        current_app.conf.task_eager_propagates = True
        return True
    except ImportError:
        return False


def _restore_celery():
    """Restore the celery config that was in place before the module ran.

    Modules share one celery app process-wide, so a combined test run keeps
    the value the *Django settings* introduced (CELERY_EAGER env); hardcoding
    False here would leak eager=False into every later module and make their
    task.delay() calls try to reach the real broker.
    """
    try:
        from celery import current_app
        from django.conf import settings as dj_settings
        current_app.conf.task_always_eager = getattr(
            dj_settings, "CELERY_TASK_ALWAYS_EAGER", True)
        current_app.conf.task_eager_propagates = getattr(
            dj_settings, "CELERY_TASK_EAGER_PROPAGATES", True)
    except ImportError:
        pass


_ENABLED_EAGER = None


def setUpModule():
    global _ENABLED_EAGER
    try:
        import celery  # noqa: F401
        _ENABLED_EAGER = _force_celery_eager()
    except ImportError:
        _ENABLED_EAGER = False


def tearDownModule():
    if _ENABLED_EAGER:
        _restore_celery()


def _webpush_exception(status_code=None):
    from pywebpush import WebPushException
    if status_code is None:
        return WebPushException("boom")
    response = type("R", (), {"status_code": status_code})()
    return WebPushException("gone", response=response)


class StubbedEngine:
    """Matcher with the AI term stubbed deterministic."""

    def __enter__(self):
        self._patch = patch.object(Matcher, "__init__", lambda self: None)
        self._patch.start()
        engine = Matcher()
        engine.config = get_matching_config()
        engine.ai = type("AIClientStub", (), {
            "embed_demand": staticmethod(lambda d: [1.0]),
            "compute_match_similarity": staticmethod(lambda d, s, demand_vec=None: 0.5),
        })()
        return engine

    def __exit__(self, *args):
        self._patch.stop()
        return False


class EventTestsBase(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.buyer = User.objects.create_user(
            email="buyer@test.com", password="x", username="buyer", is_buyer=True)
        cls.seller = User.objects.create_user(
            email="seller@test.com", password="x", username="seller",
            is_seller=True, is_verified=True)
        SellerProfile.objects.create(user=cls.seller)
        cls.category = Category.objects.create(name="Cat B", slug="cat-b")
        cls.demand = BuyerRequest.objects.create(
            buyer=cls.buyer, category=cls.category, title="Fix my sink",
            budget=Decimal("500.00"), location="Lagos",
            quantity=3, unit_of_measurement="pcs",
            delivery_destination="Abuja",
            delivery_deadline=timezone.now() + timedelta(days=5),
        )
        # Offer history makes the seller a category candidate before the
        # state machine is armed — same pattern as the matcher tests, and
        # arming MATCHING after the offer avoids the eager pause task.
        Offer.objects.create(
            buyer_request=cls.demand, seller=cls.seller,
            offered_price=Decimal("450.00"), message="can do", delivery_days=2,
        )
        BuyerRequest.objects.filter(id=cls.demand.id).update(
            moderation_status="approved")
        DemandMatchState.objects.filter(demand_id=cls.demand.id).update(
            status=DemandMatchState.Status.MATCHING, is_active=True)
        NotificationPreference.objects.create(user=cls.buyer)
        NotificationPreference.objects.create(user=cls.seller)

    def arm_state(self, status):
        DemandMatchState.objects.filter(demand_id=self.demand.id).update(
            status=status, is_active=True)

    def run_engine(self, demand_id):
        with StubbedEngine() as engine:
            return engine.run_for_demand(demand_id)

    def notify_seller_of_match(self):
        """Record that the seller was matched on this demand."""
        MatchNotificationLog.objects.create(
            demand_id=self.demand.id, seller_id=self.seller.id,
            threshold_used=0.9)


class BuyerMatchedNotificationTests(EventTestsBase):
    def test_exact_spec_copy_sent_once(self):
        results = self.run_engine(self.demand.id)
        self.assertTrue(results)
        n = Notification.objects.get(
            recipient=self.buyer, type=Notification.Type.MATCH_FOUND)
        self.assertEqual(
            n.message,
            "We have identified suppliers who match your requirements. "
            "They have been notified and may submit offers.",
        )
        self.assertEqual(n.reference_id, self.demand.id)

        # Matching re-runs must not duplicate the buyer notification.
        self.run_engine(self.demand.id)
        self.assertEqual(
            Notification.objects.filter(
                recipient=self.buyer, type=Notification.Type.MATCH_FOUND
            ).count(), 1)
        self.assertTrue(NotificationDispatch.objects.filter(
            event="sellers_matched", demand_id=self.demand.id,
            recipient_id=self.buyer.id).exists())

    def test_push_dispatched_through_device_pipeline(self):
        """The in-app row must result in a real push via the pipeline."""
        PushSubscription.objects.create(
            user=self.buyer, endpoint="https://push.example/1",
            p256dh_key="k", auth_key="a",
        )
        with patch(
            "marketplace.push_service.send_push_notification"
        ) as send, StubbedEngine() as engine, \
                self.captureOnCommitCallbacks(execute=True):
            engine.run_for_demand(self.demand.id)
        n = Notification.objects.get(
            recipient=self.buyer, type=Notification.Type.MATCH_FOUND)
        n.refresh_from_db()
        self.assertIsNotNone(n.push_dispatched_at)
        self.assertEqual(n.push_status, "sent")
        self.assertEqual(send.call_count, 1)


class SellerMatchMessageTests(EventTestsBase):
    def message(self):
        return build_seller_match_message(
            get_demand_data(self.demand.id), score=91.2)

    def test_contains_all_required_fields(self):
        msg = self.message()
        self.assertIn("A buyer has posted a demand that matches your "
                      "products or services", msg)
        self.assertIn('Demand: "Fix my sink"', msg)
        self.assertIn("Category: Cat B", msg)
        self.assertIn("Quantity: 3 pcs", msg)
        self.assertIn("Delivery location: Abuja", msg)
        self.assertIn("Buyer budget: NGN 500", msg)
        self.assertIn(f"Match opportunity: {opportunity_url(self.demand.id)}",
                      msg)
        self.assertIn("Expires:", msg)
        self.assertIn("Match score: 91.2/100", msg)

    def test_budget_hidden_when_demand_not_public(self):
        BuyerRequest.objects.filter(id=self.demand.id).update(is_public=False)
        try:
            self.assertNotIn("Buyer budget", self.message())
            self.assertFalse(budget_privacy_permits(
                get_demand_data(self.demand.id)))
        finally:
            BuyerRequest.objects.filter(id=self.demand.id).update(
                is_public=True)

    def test_quantity_line_omitted_when_meaningless(self):
        data = get_demand_data(self.demand.id)
        data["quantity"] = None
        data["unit_of_measurement"] = ""
        self.assertNotIn("Quantity:", build_seller_match_message(data))


class WaveDispatchTests(EventTestsBase):
    def _wave(self):
        ScoreRecord.objects.create(
            demand_id=self.demand.id, seller_id=self.seller.id,
            buyer_id=self.buyer.id, total_score=Decimal("95.00"))
        with StubbedEngine() as engine:
            engine._schedule_threshold_waves(self.demand.id, 0.9)
            wave = NotificationWave.objects.get(
                demand_id=self.demand.id, wave_number=1)
            wave.scheduled_at = timezone.now() - timedelta(minutes=1)
            wave.status = NotificationWave.Status.PENDING
            wave.save(update_fields=("scheduled_at", "status"))
            engine.send_wave(wave.id)
        return wave

    def test_wave_notification_uses_required_fields(self):
        self._wave()
        n = Notification.objects.get(
            recipient=self.seller, type=Notification.Type.MATCH_FOUND)
        msg = n.message
        self.assertIn('Demand: "Fix my sink"', msg)
        self.assertIn("Category: Cat B", msg)
        self.assertIn("Match opportunity:", msg)
        self.assertIn("Expires:", msg)
        self.assertTrue(MatchNotificationLog.objects.filter(
            demand_id=self.demand.id, seller_id=self.seller.id).exists())

    def test_wave_resend_is_deduplicated(self):
        self._wave()
        with StubbedEngine() as engine:
            # A retried dispatch: wave is completed so nothing re-sends;
            # even a direct second send hits MatchNotificationLog dedupe.
            wave = NotificationWave.objects.get(
                demand_id=self.demand.id, wave_number=1)
            wave.status = NotificationWave.Status.PENDING
            wave.save(update_fields=("status",))
            engine.send_wave(wave.id)
        self.assertEqual(Notification.objects.filter(
            recipient=self.seller,
            type=Notification.Type.MATCH_FOUND).count(), 1)


class StateEventNotificationTests(EventTestsBase):
    def test_pause_and_resume_with_episode_isolation(self):
        self.notify_seller_of_match()

        self.arm_state(DemandMatchState.Status.MATCHING)
        self.run_engine(self.demand.id)  # sellers_matched baseline
        dispatch_demand_event_task("demand_paused", self.demand.id)
        self.assertEqual(Notification.objects.filter(
            recipient=self.buyer,
            type=Notification.Type.DEMAND_PAUSED).count(), 1)
        self.assertTrue(Notification.objects.filter(
            recipient=self.seller,
            type=Notification.Type.DEMAND_PAUSED).exists())

        # Retried task → no duplicate.
        dispatch_demand_event_task("demand_paused", self.demand.id)
        self.assertEqual(Notification.objects.filter(
            recipient=self.buyer,
            type=Notification.Type.DEMAND_PAUSED).count(), 1)

        # Resume.
        dispatch_demand_event_task("demand_resumed", self.demand.id)
        self.assertEqual(Notification.objects.filter(
            recipient=self.seller,
            type=Notification.Type.DEMAND_RESUMED).count(), 1)

        # Second pause cycle → legitimate re-notify (new episode).
        DemandStateLog.objects.create(
            demand_id=self.demand.id, event=DemandStateLog.Event.PAUSED,
            metadata={"from": "matching", "to": "paused"})
        dispatch_demand_event_task("demand_paused", self.demand.id)
        self.assertEqual(Notification.objects.filter(
            recipient=self.buyer,
            type=Notification.Type.DEMAND_PAUSED).count(), 2)

    def test_negotiation_end_events(self):
        # Mark the pending offer rejected in the DB, then trigger the
        # removal handler with a stale instance (old status PENDING).
        Offer.objects.filter(buyer_request=self.demand).update(
            status=Offer.Status.REJECTED)
        offer = Offer.objects.get(buyer_request=self.demand,
                                  seller=self.seller)
        self.arm_state(DemandMatchState.Status.NEGOTIATING)
        offer._old_offer_status = Offer.Status.PENDING
        offer.status = Offer.Status.REJECTED
        with patch.object(Matcher, "run_for_demand", lambda self, did: []):
            on_offer_removed(Offer, offer)

        self.assertTrue(Notification.objects.filter(
            recipient=self.buyer,
            type=Notification.Type.NEGOTIATION_FAILED).exists())
        self.assertTrue(Notification.objects.filter(
            recipient=self.buyer,
            type=Notification.Type.DEMAND_RESUMED).exists())
        self.arm_state(DemandMatchState.Status.MATCHING)

    def test_demand_closed_on_completion(self):
        self.notify_seller_of_match()
        self.arm_state(DemandMatchState.Status.OFFER_ACCEPTED)

        from marketplace.models import Order
        order = Order(seller=self.seller)
        order.buyer_request_id = self.demand.id
        order._old_order_status = "paid"
        from marketplace.models import OrderStatus
        order.status = OrderStatus.COMPLETED

        with patch.object(Matcher, "run_for_demand", lambda self, did: []):
            on_order_completed(Order, order)

        self.assertTrue(Notification.objects.filter(
            recipient=self.buyer,
            type=Notification.Type.DEMAND_CLOSED).exists())
        self.assertTrue(Notification.objects.filter(
            recipient=self.seller,
            type=Notification.Type.DEMAND_CLOSED).exists())


class ExpiringOpportunityTests(EventTestsBase):
    def test_expiring_notifies_each_role_once(self):
        self.notify_seller_of_match()
        BuyerRequest.objects.filter(id=self.demand.id).update(
            delivery_deadline=timezone.now() + timedelta(hours=3))

        result = notify_expiring_opportunities_task()
        self.assertEqual(result["buyers_notified"], 1)
        self.assertEqual(result["sellers_notified"], 1)
        self.assertEqual(Notification.objects.filter(
            recipient=self.buyer,
            type=Notification.Type.OPPORTUNITY_EXPIRING).count(), 1)
        self.assertEqual(Notification.objects.filter(
            recipient=self.seller,
            type=Notification.Type.OPPORTUNITY_EXPIRING).count(), 1)

        # A repeated run (retried beat schedule) must not duplicate.
        result = notify_expiring_opportunities_task()
        self.assertEqual(result["buyers_notified"], 0)
        self.assertEqual(Notification.objects.filter(
            type=Notification.Type.OPPORTUNITY_EXPIRING).count(), 2)


class ContactExpiryNotificationTests(EventTestsBase):
    def create_buyer_access(self, expires_at):
        wallet = Wallet.objects.create(user=self.buyer)
        transaction = Transaction.objects.create(
            wallet=wallet,
            type=Transaction.Type.CONTACT_FEE_DEBIT,
            amount=Decimal("500.00"),
            status=Transaction.Status.COMPLETED,
            reference=f"BUYER_CONTACT_FEE_{self.buyer.pk}_EXPIRY",
            buyer_contact_access_expires_at=expires_at,
        )
        return transaction

    def test_expiring_buyer_access_notifies_once(self):
        expiry = timezone.now() + timedelta(hours=12)
        transaction = self.create_buyer_access(expiry)

        result = notify_contact_expiry_task()
        notify_contact_expiry_task()

        notification = Notification.objects.get(
            recipient=self.buyer,
            type=Notification.Type.CONTACT_FEE_EXPIRING,
            reference_id=transaction.pk,
        )
        self.assertIn("messaging and calling", notification.message)
        self.assertEqual(result["expiring_notified"], 1)
        self.assertEqual(Notification.objects.filter(
            recipient=self.buyer,
            type=Notification.Type.CONTACT_FEE_EXPIRING,
        ).count(), 1)

    def test_expired_buyer_access_notifies_once(self):
        now = timezone.now()
        expiry = now - timedelta(hours=3)
        transaction = self.create_buyer_access(expiry)
        Transaction.objects.filter(pk=transaction.pk).update(
            created_at=expiry - timedelta(days=3),
        )

        result = notify_contact_expiry_task()
        notify_contact_expiry_task()

        notification = Notification.objects.get(
            recipient=self.buyer,
            type=Notification.Type.CONTACT_FEE_EXPIRED,
            reference_id=transaction.pk,
        )
        self.assertIn("messaging and calling", notification.message)
        self.assertEqual(result["expired_notified"], 1)
        self.assertEqual(Notification.objects.filter(
            recipient=self.buyer,
            type=Notification.Type.CONTACT_FEE_EXPIRED,
        ).count(), 1)


class AdminRestrictionTests(EventTestsBase):
    def test_ban_cancels_open_opportunities_for_seller(self):
        self.notify_seller_of_match()
        self.arm_state(DemandMatchState.Status.MATCHING)
        SellerMatchingStatus.objects.get_or_create(seller_id=self.seller.id)

        result = notify_admin_restriction_task(self.seller.id, "ban")
        self.assertEqual(result["notified"], 1)
        n = Notification.objects.get(
            recipient=self.seller,
            type=Notification.Type.OPPORTUNITY_CANCELLED_ADMIN)
        self.assertIn("Fix my sink", n.message)
        self.assertIn("administrative restriction", n.message)

        # Retried task: no duplicates.
        notify_admin_restriction_task(self.seller.id, "ban")
        self.assertEqual(Notification.objects.filter(
            recipient=self.seller,
            type=Notification.Type.OPPORTUNITY_CANCELLED_ADMIN).count(), 1)


class DispatchRecordTests(EventTestsBase):
    def test_notify_once_records_channel_results(self):
        notify_demand_event("sellers_matched", self.demand.id)
        dispatch = NotificationDispatch.objects.get(
            event="sellers_matched",
            recipient_id=self.buyer.id,
            demand_id=self.demand.id)
        self.assertIn("in_app", dispatch.channel_results)
        self.assertIsNotNone(dispatch.in_app_notification_id)

    def test_unknown_event_compiles_nothing(self):
        with self.assertRaises(ValueError):
            notify_demand_event("not_a_real_event", self.demand.id)
