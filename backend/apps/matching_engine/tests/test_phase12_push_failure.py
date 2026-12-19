"""Phase 12 — push notification failure handling (item 25).

Push failures must never crash the platform and must degrade safely:

- invalid tokens (HTTP 410/403) are removed from the subscription table,
- transient failures are retried with backoff and never delete anything,
- delivery status is recorded on the Notification row
  (``sent`` | ``partial`` | ``failed``), including a per-device detail,
- the ``push_dispatched_at`` claim guarantees a retried task never sends
  twice for the same notification,
- users who disabled push are skipped.
"""
from unittest.mock import MagicMock, patch

from django.contrib.auth import get_user_model
from django.test import TestCase
from pywebpush import WebPushException

from marketplace.models import Notification, NotificationPreference, \
    PushSubscription
from marketplace import push_service

User = get_user_model()


def _wp(status_code=None, message="boom"):
    """A WebPushException optionally carrying a response object."""
    exc = WebPushException(message)
    if status_code is not None:
        resp = MagicMock()
        resp.status_code = status_code
        exc.response = resp
    else:
        exc.response = None
    return exc


class PushFailureBase(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.user = User.objects.create_user(
            email="push-user@test.com", password="x", username="push-user")

    def _sub(self, endpoint="https://fcm.googleapis.com/fcm/send/abc1"):
        return PushSubscription.objects.create(
            user=self.user, endpoint=endpoint, p256dh_key="k", auth_key="a")

    def _notification(self):
        # The post_save signal pushes in the background; keep the ORM
        # creation inert so the tests drive the pipeline themselves.
        with patch("marketplace.tasks.deliver_notification_push_task") as t:
            row = Notification.objects.create(
                recipient=self.user, type=Notification.Type.OFFER_RECEIVED,
                title="New offer", message="A seller offered ₦1,800")
        return row


class SendSubRetryTests(PushFailureBase):
    """_send_sub_with_retries: one device token, classified results."""

    def test_success(self):
        sub = self._sub()
        with patch.object(push_service, "webpush") as wp:
            result = push_service._send_sub_with_retries(
                sub, "t", "b", "/notifications")
        self.assertTrue(result["sent"])
        self.assertFalse(result["removed"])
        self.assertEqual(wp.call_count, 1)
        self.assertTrue(PushSubscription.objects.filter(pk=sub.pk).exists())

    def test_gone_token_410_is_removed(self):
        sub = self._sub()
        with patch.object(push_service, "webpush") as wp:
            wp.side_effect = _wp(410)
            result = push_service._send_sub_with_retries(
                sub, "t", "b", "/notifications")
        self.assertFalse(result["sent"])
        self.assertTrue(result["removed"])
        self.assertFalse(
            PushSubscription.objects.filter(pk=sub.pk).exists())

    def test_forbidden_token_403_is_removed(self):
        sub = self._sub()
        with patch.object(push_service, "webpush") as wp:
            wp.side_effect = _wp(403)
            result = push_service._send_sub_with_retries(
                sub, "t", "b", "/notifications")
        self.assertTrue(result["removed"])
        self.assertFalse(
            PushSubscription.objects.filter(pk=sub.pk).exists())

    def test_transient_error_is_retried_not_removed(self):
        sub = self._sub()
        with patch.object(push_service, "webpush") as wp, \
             patch.object(push_service.time, "sleep"):
            wp.side_effect = [ConnectionError("net flicker"),
                              ConnectionError("net flicker"),
                              _wp(500, "gateway exploded")]
            result = push_service._send_sub_with_retries(
                sub, "t", "b", "/notifications")
        self.assertEqual(wp.call_count, push_service.TRANSIENT_ATTEMPTS)
        self.assertFalse(result["sent"])
        self.assertFalse(result["removed"])
        self.assertTrue(result["transient"])
        self.assertTrue(PushSubscription.objects.filter(pk=sub.pk).exists())

    def test_transient_recovers_within_retries(self):
        sub = self._sub()
        with patch.object(push_service, "webpush") as wp, \
             patch.object(push_service.time, "sleep"):
            wp.side_effect = [RuntimeError("hiccups"), MagicMock()]
            result = push_service._send_sub_with_retries(
                sub, "t", "b", "/notifications")
        self.assertTrue(result["sent"])
        self.assertEqual(wp.call_count, 2)

    def test_permanent_other_exception_not_removed(self):
        """A non-push error is also retried (classified transient) and
        never deletes the subscription."""
        sub = self._sub()
        with patch.object(push_service, "webpush") as wp, \
             patch.object(push_service.time, "sleep"):
            wp.side_effect = RuntimeError("encryption exploded")
            result = push_service._send_sub_with_retries(
                sub, "t", "b", "/notifications")
        self.assertFalse(result["sent"])
        self.assertFalse(result["removed"])
        self.assertTrue(result["transient"], result)
        self.assertTrue(PushSubscription.objects.filter(pk=sub.pk).exists())


class DeliverNotificationPushTests(PushFailureBase):
    def _deliver(self, side_effects):
        with patch.object(push_service, "_send_sub_with_retries",
                          side_effect=side_effects):
            with patch("marketplace.tasks."
                       "deliver_notification_push_task"):
                return push_service.deliver_notification_push(
                    self._notification().pk)

    def test_all_delivered_reports_sent(self):
        self._sub()
        self._sub("https://fcm.googleapis.com/fcm/send/abc2")
        result = self._deliver([
            {"sent": True, "removed": False, "transient": False,
             "error": ""}, {"sent": True, "removed": False,
                            "transient": False, "error": ""}])
        self.assertEqual(result["status"], "sent")
        self.assertEqual(result["delivered"], 2)
        row = Notification.objects.get(
            recipient=self.user, type=Notification.Type.OFFER_RECEIVED)
        self.assertEqual(row.push_status, "sent")
        self.assertEqual(row.push_detail, "2/2 delivered")

    def test_mixed_outcomes_report_partial(self):
        self._sub()
        self._sub("https://fcm.googleapis.com/fcm/send/abc2")
        self._sub("https://fcm.googleapis.com/fcm/send/abc3")
        result = self._deliver([
            {"sent": True, "removed": False, "transient": False,
             "error": ""},
            {"sent": False, "removed": True, "transient": False,
             "error": "invalid token (HTTP 410)"},
            {"sent": False, "removed": False, "transient": True,
             "error": "timed out"}])
        self.assertEqual(result["status"], "partial")
        self.assertEqual(result["removed"], 1)
        self.assertEqual(len(result["transient_failed_sub_ids"]), 1)
        row = Notification.objects.get(
            recipient=self.user, type=Notification.Type.OFFER_RECEIVED)
        self.assertEqual(row.push_status, "partial")
        self.assertIn("invalid token", row.push_detail)
        self.assertIn("transient failure", row.push_detail)

    def test_all_failed_reports_failed(self):
        self._sub()
        result = self._deliver([
            {"sent": False, "removed": False, "transient": True,
             "error": "provider down"}])
        self.assertEqual(result["status"], "failed")
        row = Notification.objects.get(
            recipient=self.user, type=Notification.Type.OFFER_RECEIVED)
        self.assertEqual(row.push_status, "failed")
        self.assertIn("0/1 delivered", row.push_detail)
        self.assertIn("transient failure", row.push_detail)

    def test_no_devices_reports_sent_with_zero_deliveries(self):
        result = self._deliver([])
        self.assertEqual(result["status"], "sent")
        self.assertEqual(result["delivered"], 0)

    def test_push_dispatched_claim_blocks_double_send(self):
        self._sub()
        # First dispatcher succeeds and claims the row.
        first = self._deliver([
            {"sent": True, "removed": False, "transient": False,
             "error": ""}])
        self.assertTrue(first["claimed"])
        # A retried task: same call, new claim attempt fails.
        with patch.object(push_service, "_send_sub_with_retries") as send:
            second = push_service.deliver_notification_push(
                Notification.objects.get(
                    recipient=self.user,
                    type=Notification.Type.OFFER_RECEIVED).pk)
        send.assert_not_called()  # nothing re-sent (no double push)
        self.assertFalse(second["claimed"])
        self.assertEqual(second["reason"], "already_dispatched")

    def test_missing_notification_is_a_safe_noop(self):
        result = push_service.deliver_notification_push(999999)
        self.assertFalse(result["claimed"])
        self.assertEqual(result["reason"], "missing_notification")

    def test_push_disabled_preference_is_reflected_as_skipped(self):
        NotificationPreference.objects.create(
            user=self.user, push_enabled=False)
        self._notification()
        # The pre-resolve path marks the row before dispatch.
        Notification.objects.filter(recipient=self.user).update(
            push_status="skipped")
        with patch.object(push_service, "_send_sub_with_retries") as send:
            result = push_service.deliver_notification_push(
                Notification.objects.get(recipient=self.user).pk)
        self.assertTrue(result["claimed"])
        self.assertEqual(result["status"], "skipped")
        send.assert_not_called()


class PushProviderCrashTests(PushFailureBase):
    """Even a hard crash inside the platform's push module never escalates
    into the calling pipeline (fail-soft, logged)."""

    def test_send_sub_with_retries_catches_argument_crash(self):
        sub = self._sub()
        with patch.object(push_service, "send_push_notification",
                          side_effect=TypeError("bad payload")):
            result = push_service._send_sub_with_retries(
                sub, "t", "b", "/notifications")
        self.assertFalse(result["sent"])
        self.assertFalse(result["removed"])
        self.assertTrue(result["transient"] or result["error"])
