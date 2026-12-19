from datetime import timedelta
from decimal import Decimal

from django.conf import settings
from django.contrib.auth import get_user_model
from django.urls import reverse
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APITestCase

from accounts.models import AuditLog, UserBlock
from marketplace.models import BuyerRequest, Category, Notification
from marketplace.signals import get_notification_url
from platform_settings.models import PlatformSetting
from transactions.models import SellerContactAccess, Transaction, Wallet

from .models import CallSession, CallSignal, Conversation
from .tasks import expire_unanswered_call_sessions
from .call_views import _expire_unanswered_call

User = get_user_model()
OFFER = {"type": "offer", "sdp": "v=0\r\n"}
ANSWER = {"type": "answer", "sdp": "v=0\r\n"}
CANDIDATE = {
    "candidate": "candidate:1 1 UDP 2122252543 192.0.2.1 50000 typ host",
    "sdpMid": "0",
    "sdpMLineIndex": 0,
    "usernameFragment": "abc",
}


class ConversationCallTests(APITestCase):
    @classmethod
    def setUpTestData(cls):
        cls.buyer = User.objects.create_user(
            email="call-buyer@example.com", password="password123",
            username="callbuyer", is_buyer=True,
        )
        cls.seller = User.objects.create_user(
            email="call-seller@example.com", password="password123",
            username="callseller", is_seller=True,
        )
        cls.other = User.objects.create_user(
            email="call-other@example.com", password="password123",
            username="callother", is_buyer=True,
        )
        category = Category.objects.create(name="Calls", slug="calls")
        request = BuyerRequest.objects.create(
            buyer=cls.buyer, category=category, title="Call test demand",
            budget=Decimal("1000.00"), quantity=1, location="Lagos",
            is_public=True,
        )
        cls.conversation = Conversation.objects.create(
            buyer=cls.buyer, seller=cls.seller, buyer_request=request,
            status=Conversation.Status.ACTIVE,
        )
        seller_wallet = Wallet.objects.create(user=cls.seller)
        seller_payment = Transaction.objects.create(
            wallet=seller_wallet,
            type=Transaction.Type.CONTACT_FEE_DEBIT,
            amount=Decimal("500.00"),
            status=Transaction.Status.COMPLETED,
            reference=f"CONTACT_FEE_{cls.seller.id}_CALL_TEST",
        )
        SellerContactAccess.objects.create(
            seller=cls.seller, expires_at=timezone.now() + timedelta(days=3),
            amount_paid=Decimal("500.00"),
            payment_transaction=seller_payment,
        )
        buyer_wallet = Wallet.objects.create(user=cls.buyer)
        Transaction.objects.create(
            wallet=buyer_wallet,
            type=Transaction.Type.CONTACT_FEE_DEBIT,
            amount=Decimal("500.00"),
            status=Transaction.Status.COMPLETED,
            reference=f"BUYER_CONTACT_FEE_{cls.buyer.id}_CALL_TEST",
            buyer_contact_access_expires_at=timezone.now() + timedelta(days=3),
        )

    def start_call(self, **overrides):
        payload = {"mode": "audio", "offer": OFFER, **overrides}
        return self.client.post(
            reverse("conversation-calls", args=[self.conversation.pk]),
            payload,
            format="json",
        )

    def test_start_call_creates_an_in_app_notification_for_the_other_party(self):
        self.client.force_authenticate(user=self.seller)

        response = self.start_call(mode="video")

        self.assertEqual(response.status_code, status.HTTP_201_CREATED, response.data)
        self.assertEqual(response.data["status"], CallSession.Status.RINGING)
        self.assertEqual(response.data["mode"], CallSession.Mode.VIDEO)
        permission_audit = AuditLog.objects.get(
            action="call_permission",
            resource_id=self.conversation.pk,
        )
        self.assertEqual(permission_audit.status, "success")
        self.assertTrue(permission_audit.details["allowed"])
        self.assertEqual(permission_audit.details["action"], "seller_initiation")
        notification = Notification.objects.get(
            recipient=self.buyer, type=Notification.Type.INCOMING_CALL,
        )
        self.assertEqual(notification.reference_id, self.conversation.pk)
        self.assertNotIn(self.seller.email, notification.message)
        self.assertEqual(
            get_notification_url(notification),
            f"/chat?conversation={self.conversation.pk}",
        )
        self.client.force_authenticate(user=self.buyer)
        incoming = self.client.get(reverse("incoming-calls"))
        self.assertEqual(incoming.status_code, status.HTTP_200_OK)
        self.assertEqual(incoming.data["calls"][0]["id"], response.data["id"])
        self.assertEqual(incoming.data["calls"][0]["initiator_name"], "call-seller@example.com")
        self.assertNotIn("offer", incoming.data["calls"][0])

    def test_call_history_is_limited_to_the_authenticated_participant(self):
        self.client.force_authenticate(user=self.seller)
        created = self.start_call()
        self.assertEqual(created.status_code, status.HTTP_201_CREATED, created.data)

        history = self.client.get(reverse("call-history"))
        scoped_history = self.client.get(
            reverse("call-history"),
            {"conversation_id": self.conversation.pk},
        )

        self.assertEqual(history.status_code, status.HTTP_200_OK)
        self.assertEqual(scoped_history.status_code, status.HTTP_200_OK)
        rows = history.data["results"] if isinstance(history.data, dict) else history.data
        scoped_rows = (
            scoped_history.data["results"]
            if isinstance(scoped_history.data, dict)
            else scoped_history.data
        )
        self.assertEqual(len(rows), 1)
        self.assertEqual(scoped_rows, rows)
        self.assertEqual(rows[0]["id"], created.data["id"])
        self.assertEqual(rows[0]["initiator_name"], "call-seller@example.com")
        self.assertEqual(rows[0]["initiator_role"], "seller")
        self.assertEqual(rows[0]["recipient_name"], "call-buyer@example.com")
        self.assertEqual(rows[0]["recipient_role"], "buyer")
        self.assertEqual(rows[0]["buyer_request_title"], "Call test demand")
        self.assertNotIn("offer", rows[0])
        self.assertNotIn("answer", rows[0])

        self.client.force_authenticate(user=self.other)
        other_history = self.client.get(reverse("call-history"))
        other_rows = (
            other_history.data["results"]
            if isinstance(other_history.data, dict)
            else other_history.data
        )
        self.assertEqual(other_rows, [])

    def test_call_requires_active_thread_and_contact_access(self):
        self.client.force_authenticate(user=self.seller)
        self.conversation.status = Conversation.Status.PENDING
        self.conversation.save(update_fields=("status",))
        response = self.start_call()
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.conversation.status = Conversation.Status.ACTIVE
        self.conversation.save(update_fields=("status",))
        SellerContactAccess.objects.filter(seller=self.seller).update(
            expires_at=timezone.now() - timedelta(seconds=1),
        )
        Transaction.objects.filter(
            wallet__user=self.buyer,
            type=Transaction.Type.CONTACT_FEE_DEBIT,
        ).update(buyer_contact_access_expires_at=timezone.now() - timedelta(seconds=1))

        response = self.start_call()

        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)
        self.assertEqual(response.data["code"], "contact_access_expired")
        self.assertFalse(response.data["success"])
        self.assertEqual(response.data["amount"], "500.00")
        self.assertEqual(response.data["currency"], "NGN")
        self.assertEqual(response.data["validity_hours"], 72)
        self.assertTrue(response.data["renewal_required"])
        permission_audit = AuditLog.objects.filter(
            action="call_permission",
            resource_id=self.conversation.pk,
        ).latest("id")
        self.assertEqual(permission_audit.status, "denied")
        self.assertFalse(permission_audit.details["allowed"])
        self.assertFalse(CallSession.objects.exists())

    def test_buyer_cannot_initiate_the_first_call(self):
        self.client.force_authenticate(user=self.buyer)

        response = self.start_call()

        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)
        self.assertEqual(response.data["code"], "callback_not_allowed")
        permission_audit = AuditLog.objects.filter(
            action="call_permission",
            resource_id=self.conversation.pk,
        ).latest("id")
        self.assertEqual(permission_audit.status, "denied")
        self.assertEqual(permission_audit.details["action"], "buyer_callback")
        self.assertFalse(CallSession.objects.exists())

    def test_buyer_callback_permission_is_limited_to_the_seller_called_conversation(self):
        other_request = BuyerRequest.objects.create(
            buyer=self.buyer, category=self.conversation.buyer_request.category,
            title="Another call demand", budget=Decimal("1000.00"),
            quantity=1, location="Lagos", is_public=True,
        )
        other_conversation = Conversation.objects.create(
            buyer=self.buyer, seller=self.seller, buyer_request=other_request,
            status=Conversation.Status.ACTIVE,
        )
        self.client.force_authenticate(user=self.seller)
        seller_call = self.start_call()
        self.assertEqual(seller_call.status_code, status.HTTP_201_CREATED)
        self.client.force_authenticate(user=self.buyer)

        response = self.client.post(
            reverse("conversation-calls", args=[other_conversation.pk]),
            {"mode": "audio", "offer": OFFER},
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)
        self.assertEqual(response.data["code"], "callback_not_allowed")
        self.assertEqual(CallSession.objects.count(), 1)

    def test_seller_role_is_required_even_if_user_is_the_conversation_seller(self):
        self.seller.is_seller = False
        self.seller.save(update_fields=("is_seller",))
        self.client.force_authenticate(user=self.seller)

        response = self.start_call()

        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)
        self.assertEqual(response.data["code"], "callback_not_allowed")
        self.assertFalse(CallSession.objects.exists())

    def test_suspended_account_cannot_start_a_call(self):
        self.buyer.account_status = User.AccountStatus.BANNED
        self.buyer.save(update_fields=("account_status",))
        self.client.force_authenticate(user=self.seller)

        response = self.start_call()

        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)
        self.assertFalse(CallSession.objects.exists())

    def test_busy_participants_and_blocked_relationship_cannot_start_calls(self):
        other_request = BuyerRequest.objects.create(
            buyer=self.other, category=self.conversation.buyer_request.category,
            title="Another call demand", budget=Decimal("1000.00"),
            quantity=1, location="Lagos", is_public=True,
        )
        other_conversation = Conversation.objects.create(
            buyer=self.other, seller=self.seller, buyer_request=other_request,
            status=Conversation.Status.ACTIVE,
        )
        active_call = CallSession.objects.create(
            conversation=self.conversation,
            initiator=self.seller,
            recipient=self.buyer,
            mode=CallSession.Mode.AUDIO,
            offer=OFFER,
        )
        self.client.force_authenticate(user=self.seller)
        caller_busy = self.client.post(
            reverse("conversation-calls", args=[other_conversation.pk]),
            {"mode": "audio", "offer": OFFER},
            format="json",
        )
        self.assertEqual(caller_busy.status_code, status.HTTP_403_FORBIDDEN)
        self.assertEqual(caller_busy.data["code"], "caller_busy")

        CallSession.objects.filter(pk=active_call.pk).update(
            status=CallSession.Status.ENDED,
        )
        other_seller = User.objects.create_user(
            email="call-other-seller@example.com",
            password="password123",
            username="callotherseller",
            is_seller=True,
        )
        other_seller_conversation = Conversation.objects.create(
            buyer=self.other, seller=other_seller,
            buyer_request=other_request,
            status=Conversation.Status.ACTIVE,
        )
        CallSession.objects.create(
            conversation=other_seller_conversation,
            initiator=self.other,
            recipient=other_seller,
            mode=CallSession.Mode.AUDIO,
            offer=OFFER,
        )
        recipient_busy = self.client.post(
            reverse("conversation-calls", args=[other_conversation.pk]),
            {"mode": "audio", "offer": OFFER},
            format="json",
        )
        self.assertEqual(recipient_busy.status_code, status.HTTP_403_FORBIDDEN)
        self.assertEqual(recipient_busy.data["code"], "recipient_busy")

        CallSession.objects.filter(
            conversation=other_seller_conversation,
        ).update(status=CallSession.Status.ENDED)
        UserBlock.objects.create(blocker=self.buyer, blocked=self.seller)
        blocked = self.client.post(
            reverse("conversation-calls", args=[self.conversation.pk]),
            {"mode": "audio", "offer": OFFER},
            format="json",
        )
        self.assertEqual(blocked.status_code, status.HTTP_403_FORBIDDEN)
        self.assertIn("blocked", blocked.data["detail"].lower())

    def test_buyer_can_call_back_only_after_a_seller_call_in_the_same_thread(self):
        self.client.force_authenticate(user=self.buyer)
        first_call = self.start_call()
        self.assertEqual(first_call.status_code, status.HTTP_403_FORBIDDEN)

        self.client.force_authenticate(user=self.seller)
        seller_call = self.start_call()
        self.assertEqual(seller_call.status_code, status.HTTP_201_CREATED)
        self.client.post(
            reverse("call-end", args=[seller_call.data["id"]]),
            {"action": "cancel"},
            format="json",
        )

        self.client.force_authenticate(user=self.buyer)
        callback = self.start_call()

        self.assertEqual(callback.status_code, status.HTTP_201_CREATED, callback.data)
        self.assertEqual(callback.data["initiator_id"], self.buyer.id)

    def test_unpaid_recipient_sees_incoming_call_but_cannot_answer_until_paid(self):
        self.client.force_authenticate(user=self.seller)
        seller_call = self.start_call()
        self.assertEqual(seller_call.status_code, status.HTTP_201_CREATED)
        Transaction.objects.filter(
            wallet__user=self.buyer,
            type=Transaction.Type.CONTACT_FEE_DEBIT,
        ).update(buyer_contact_access_expires_at=timezone.now() - timedelta(seconds=1))
        self.client.force_authenticate(user=self.buyer)

        incoming = self.client.get(reverse("incoming-calls"))
        self.assertEqual(incoming.status_code, status.HTTP_200_OK)
        self.assertEqual(incoming.data["calls"][0]["id"], seller_call.data["id"])

        denied = self.client.post(
            reverse("call-answer", args=[seller_call.data["id"]]),
            {"answer": ANSWER},
            format="json",
        )
        self.assertEqual(denied.status_code, status.HTTP_403_FORBIDDEN)
        self.assertEqual(denied.data["code"], "contact_access_expired")
        self.assertEqual(denied.data["amount"], "500.00")
        seller_call_call = CallSession.objects.get(pk=seller_call.data["id"])
        self.assertEqual(seller_call_call.status, CallSession.Status.RINGING)

        Transaction.objects.filter(
            wallet__user=self.buyer,
            type=Transaction.Type.CONTACT_FEE_DEBIT,
        ).update(
            buyer_contact_access_expires_at=timezone.now() + timedelta(days=3),
        )
        answered = self.client.post(
            reverse("call-answer", args=[seller_call.data["id"]]),
            {"answer": ANSWER},
            format="json",
        )
        self.assertEqual(answered.status_code, status.HTTP_200_OK, answered.data)
        self.assertEqual(answered.data["status"], CallSession.Status.CONNECTED)

    def test_buyer_callback_requires_buyer_contact_access_even_when_seller_access_is_active(self):
        self.client.force_authenticate(user=self.seller)
        seller_call = self.start_call()
        self.assertEqual(seller_call.status_code, status.HTTP_201_CREATED)
        self.client.post(
            reverse("call-end", args=[seller_call.data["id"]]),
            {"action": "cancel"},
            format="json",
        )
        Transaction.objects.filter(
            wallet__user=self.buyer,
            type=Transaction.Type.CONTACT_FEE_DEBIT,
        ).update(buyer_contact_access_expires_at=timezone.now() - timedelta(seconds=1))
        self.client.force_authenticate(user=self.buyer)

        capability = self.client.get(
            reverse("conversation-calls", args=[self.conversation.pk]),
        )
        response = self.start_call()

        self.assertEqual(capability.status_code, status.HTTP_200_OK)
        self.assertTrue(capability.data["can_initiate"])
        self.assertFalse(capability.data["has_contact_access"])
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)
        self.assertEqual(response.data["code"], "contact_access_expired")
        self.assertEqual(CallSession.objects.count(), 1)

    def test_seller_must_have_paid_even_when_buyer_contact_access_is_active(self):
        SellerContactAccess.objects.filter(seller=self.seller).update(
            expires_at=timezone.now() - timedelta(seconds=1),
        )
        self.client.force_authenticate(user=self.seller)

        capability = self.client.get(
            reverse("conversation-calls", args=[self.conversation.pk]),
        )
        response = self.start_call()

        self.assertEqual(capability.status_code, status.HTTP_200_OK)
        self.assertTrue(capability.data["can_initiate"])
        self.assertFalse(capability.data["has_contact_access"])
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)
        self.assertEqual(response.data["code"], "contact_access_expired")
        self.assertFalse(CallSession.objects.exists())

    def test_invalidated_seller_payment_does_not_grant_call_access(self):
        Transaction.objects.filter(
            wallet__user=self.seller,
            type=Transaction.Type.CONTACT_FEE_DEBIT,
        ).update(contact_access_invalidated_at=timezone.now())
        Transaction.objects.filter(
            wallet__user=self.buyer,
            type=Transaction.Type.CONTACT_FEE_DEBIT,
        ).update(buyer_contact_access_expires_at=timezone.now() - timedelta(seconds=1))
        self.client.force_authenticate(user=self.seller)

        response = self.start_call()

        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)
        self.assertEqual(response.data["code"], "contact_access_expired")
        self.assertFalse(CallSession.objects.exists())

    def test_call_signaling_is_blocked_after_contact_access_expires(self):
        self.client.force_authenticate(user=self.seller)
        call = self.start_call().data
        self.client.force_authenticate(user=self.buyer)
        self.client.post(
            reverse("call-answer", args=[call["id"]]),
            {"answer": ANSWER},
            format="json",
        )
        Transaction.objects.filter(
            wallet__user=self.buyer,
            type=Transaction.Type.CONTACT_FEE_DEBIT,
        ).update(buyer_contact_access_expires_at=timezone.now() - timedelta(seconds=1))
        SellerContactAccess.objects.filter(seller=self.seller).update(
            expires_at=timezone.now() - timedelta(seconds=1),
        )
        self.client.force_authenticate(user=self.seller)

        response = self.client.post(
            reverse("call-signals", args=[call["id"]]),
            {"candidate": CANDIDATE},
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)
        self.assertEqual(response.data["code"], "contact_access_expired")
        self.assertFalse(CallSignal.objects.exists())

    def test_existing_call_can_be_polled_after_contact_access_expires(self):
        self.client.force_authenticate(user=self.seller)
        call = self.start_call().data
        SellerContactAccess.objects.filter(seller=self.seller).update(
            expires_at=timezone.now() - timedelta(seconds=1),
        )
        Transaction.objects.filter(
            wallet__user=self.buyer,
            type=Transaction.Type.CONTACT_FEE_DEBIT,
        ).update(buyer_contact_access_expires_at=timezone.now() - timedelta(seconds=1))

        response = self.client.get(
            reverse("conversation-calls", args=[self.conversation.pk]),
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data["call"]["id"], call["id"])
        self.assertEqual(response.data["call"]["status"], CallSession.Status.ENDED)

    def test_admin_setting_disables_call_creation_and_hides_ice_servers(self):
        setting = PlatformSetting.objects.get(key="calling_enabled")
        setting.value = False
        setting.save(update_fields=("value", "updated_at"))
        self.client.force_authenticate(user=self.seller)

        config = self.client.get(reverse("call-configuration"))
        start = self.start_call()

        self.assertEqual(config.status_code, status.HTTP_200_OK)
        self.assertFalse(config.data["enabled"])
        self.assertEqual(config.data["ice_servers"], [])
        self.assertEqual(start.status_code, status.HTTP_503_SERVICE_UNAVAILABLE)
        self.assertFalse(CallSession.objects.exists())

    def test_only_the_recipient_can_answer_and_candidates_are_private(self):
        self.client.force_authenticate(user=self.seller)
        call = self.start_call().data
        answer_url = reverse("call-answer", args=[call["id"]])
        signal_url = reverse("call-signals", args=[call["id"]])
        detail_url = reverse("call-detail", args=[call["id"]])

        self.client.force_authenticate(user=self.other)
        self.assertEqual(
            self.client.post(answer_url, {"answer": ANSWER}, format="json").status_code,
            status.HTTP_403_FORBIDDEN,
        )
        self.assertEqual(
            self.client.get(detail_url).status_code,
            status.HTTP_403_FORBIDDEN,
        )

        self.client.force_authenticate(user=self.buyer)
        response = self.client.post(
            answer_url, {"answer": ANSWER}, format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)
        self.assertEqual(response.data["status"], CallSession.Status.CONNECTED)

        self.client.force_authenticate(user=self.seller)
        self.assertEqual(
            self.client.post(
                signal_url, {"candidate": CANDIDATE}, format="json",
            ).status_code,
            status.HTTP_201_CREATED,
        )
        self.client.force_authenticate(user=self.buyer)
        response = self.client.get(detail_url)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(len(response.data["signals"]), 1)
        self.assertEqual(response.data["signals"][0]["candidate"], CANDIDATE)
        self.assertNotIn("offer", response.data["call"])
        answer_detail = self.client.get(f"{detail_url}?include_answer=true")
        self.assertEqual(answer_detail.data["call"]["answer"], ANSWER)

    def test_call_setup_validates_sdp_mode_and_ice_candidate(self):
        self.client.force_authenticate(user=self.seller)
        invalid_offer = self.start_call(offer={"type": "answer", "sdp": "v=0"})
        self.assertEqual(invalid_offer.status_code, status.HTTP_400_BAD_REQUEST)
        invalid_offer_fields = self.start_call(
            offer={"type": "offer", "sdp": "v=0", "buyer_id": self.other.pk},
        )
        self.assertEqual(invalid_offer_fields.status_code, status.HTTP_400_BAD_REQUEST)
        invalid_mode = self.start_call(mode="screen")
        self.assertEqual(invalid_mode.status_code, status.HTTP_400_BAD_REQUEST)
        spoofed_participant = self.start_call(
            recipient_id=self.other.pk,
            duration_seconds=10_000,
            payment_reference="unverified-reference",
        )
        self.assertEqual(spoofed_participant.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertFalse(CallSession.objects.exists())

        call = self.start_call().data
        self.client.force_authenticate(user=self.buyer)
        self.client.post(
            reverse("call-answer", args=[call["id"]]),
            {"answer": ANSWER},
            format="json",
        )
        self.client.force_authenticate(user=self.seller)
        response = self.client.post(
            reverse("call-signals", args=[call["id"]]),
            {"candidate": {"candidate": " ", "sdpMid": "0", "sdpMLineIndex": 0}},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        response = self.client.post(
            reverse("call-signals", args=[call["id"]]),
            {
                "candidate": {
                    **CANDIDATE,
                    "recipient_id": self.other.pk,
                },
            },
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertFalse(CallSignal.objects.exists())

    def test_expiration_uses_locked_call_state_and_is_idempotent(self):
        self.client.force_authenticate(user=self.seller)
        call_data = self.start_call().data
        CallSession.objects.filter(pk=call_data["id"]).update(
            created_at=timezone.now() - timedelta(days=1),
        )
        stale_ringing_call = CallSession.objects.get(pk=call_data["id"])
        CallSession.objects.filter(pk=call_data["id"]).update(
            status=CallSession.Status.CONNECTED,
            answered_at=timezone.now(),
            last_activity_at=timezone.now(),
        )

        _expire_unanswered_call(stale_ringing_call)

        self.assertEqual(stale_ringing_call.status, CallSession.Status.CONNECTED)
        self.assertFalse(Notification.objects.filter(
            recipient=self.seller,
            type=Notification.Type.CALL_MISSED,
        ).exists())

        CallSession.objects.filter(pk=call_data["id"]).update(
            status=CallSession.Status.RINGING,
            answered_at=None,
            created_at=timezone.now() - timedelta(days=1),
        )
        first_stale_call = CallSession.objects.get(pk=call_data["id"])
        second_stale_call = CallSession.objects.get(pk=call_data["id"])

        _expire_unanswered_call(first_stale_call)
        _expire_unanswered_call(second_stale_call)

        self.assertEqual(
            CallSession.objects.get(pk=call_data["id"]).status,
            CallSession.Status.MISSED,
        )
        self.assertEqual(
            Notification.objects.filter(
                recipient=self.seller,
                type=Notification.Type.CALL_MISSED,
            ).count(),
            1,
        )

    def test_active_call_cannot_be_started_twice_and_can_be_ended(self):
        self.client.force_authenticate(user=self.seller)
        first = self.start_call()
        second = self.start_call()
        self.assertEqual(first.status_code, status.HTTP_201_CREATED)
        self.assertEqual(second.status_code, status.HTTP_400_BAD_REQUEST)

        response = self.client.post(
            reverse("call-end", args=[first.data["id"]]),
            {"action": "cancel"},
            format="json",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data["status"], CallSession.Status.CANCELLED)

    def test_expired_answer_marks_call_missed_and_cleans_up_session_data(self):
        self.client.force_authenticate(user=self.seller)
        call = self.start_call().data
        CallSession.objects.filter(pk=call["id"]).update(
            created_at=timezone.now() - timedelta(days=1),
        )
        self.client.force_authenticate(user=self.buyer)

        response = self.client.post(
            reverse("call-answer", args=[call["id"]]),
            {"answer": ANSWER},
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        saved_call = CallSession.objects.get(pk=call["id"])
        self.assertEqual(saved_call.status, CallSession.Status.MISSED)
        self.assertEqual(saved_call.offer, {})
        notification = Notification.objects.get(
            recipient=self.buyer,
            type=Notification.Type.INCOMING_CALL,
        )
        self.assertEqual(notification.title, "Missed voice call")
        missed_notice = Notification.objects.get(
            recipient=self.seller,
            type=Notification.Type.CALL_MISSED,
        )
        self.assertEqual(missed_notice.reference_id, self.conversation.pk)

    def test_scheduled_timeout_marks_unanswered_call_missed(self):
        self.client.force_authenticate(user=self.seller)
        call = self.start_call().data
        CallSession.objects.filter(pk=call["id"]).update(
            created_at=timezone.now() - timedelta(
                seconds=settings.CALL_RING_TIMEOUT_SECONDS + 1,
            ),
        )

        expired_count = expire_unanswered_call_sessions.run()

        self.assertEqual(expired_count, 1)
        saved_call = CallSession.objects.get(pk=call["id"])
        self.assertEqual(saved_call.status, CallSession.Status.MISSED)
        self.assertEqual(saved_call.end_reason, CallSession.Status.MISSED)

    def test_inactive_connected_call_ends_from_server_activity_time(self):
        self.client.force_authenticate(user=self.seller)
        call = self.start_call().data
        self.client.force_authenticate(user=self.buyer)
        answered = self.client.post(
            reverse("call-answer", args=[call["id"]]),
            {"answer": ANSWER},
            format="json",
        )
        self.assertEqual(answered.status_code, status.HTTP_200_OK)
        CallSession.objects.filter(pk=call["id"]).update(
            last_activity_at=timezone.now() - timedelta(
                seconds=settings.CALL_ACTIVE_TIMEOUT_SECONDS + 1,
            ),
        )

        response = self.client.get(reverse("call-detail", args=[call["id"]]))

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data["call"]["status"], CallSession.Status.ENDED)
        saved_call = CallSession.objects.get(pk=call["id"])
        self.assertIsNotNone(saved_call.ended_at)
        self.assertGreaterEqual(saved_call.duration_seconds, 0)

    def test_declining_call_clears_signals_and_marks_notification_read(self):
        self.client.force_authenticate(user=self.seller)
        call = self.start_call().data
        signal_response = self.client.post(
            reverse("call-signals", args=[call["id"]]),
            {"candidate": CANDIDATE},
            format="json",
        )
        self.assertEqual(signal_response.status_code, status.HTTP_201_CREATED)
        self.client.force_authenticate(user=self.buyer)

        response = self.client.post(
            reverse("call-end", args=[call["id"]]),
            {"action": "decline"},
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data["status"], CallSession.Status.DECLINED)
        saved_call = CallSession.objects.get(pk=call["id"])
        self.assertEqual(saved_call.offer, {})
        self.assertFalse(CallSignal.objects.filter(call=saved_call).exists())
        notification = Notification.objects.get(
            recipient=self.buyer,
            type=Notification.Type.INCOMING_CALL,
        )
        self.assertTrue(notification.is_read)
        self.assertEqual(notification.title, "Declined incoming call")
        declined_notice = Notification.objects.get(
            recipient=self.seller,
            type=Notification.Type.CALL_DECLINED,
        )
        self.assertEqual(declined_notice.reference_id, self.conversation.pk)
        self.assertEqual(
            get_notification_url(declined_notice),
            f"/chat?conversation={self.conversation.pk}",
        )

    def test_ending_call_notifies_only_the_other_participant(self):
        self.client.force_authenticate(user=self.seller)
        call = self.start_call().data
        self.client.force_authenticate(user=self.buyer)
        answer = self.client.post(
            reverse("call-answer", args=[call["id"]]),
            {"answer": ANSWER},
            format="json",
        )
        self.assertEqual(answer.status_code, status.HTTP_200_OK, answer.data)

        response = self.client.post(
            reverse("call-end", args=[call["id"]]),
            {"action": "end"},
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        notice = Notification.objects.get(
            recipient=self.seller,
            type=Notification.Type.CALL_ENDED,
        )
        self.assertEqual(notice.reference_id, self.conversation.pk)
        self.assertFalse(Notification.objects.filter(
            recipient=self.buyer,
            type=Notification.Type.CALL_ENDED,
        ).exists())

    def test_connection_failure_notifies_the_other_participant(self):
        self.client.force_authenticate(user=self.seller)
        call = self.start_call().data
        self.client.force_authenticate(user=self.buyer)

        response = self.client.post(
            reverse("call-end", args=[call["id"]]),
            {"action": "failed"},
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        incoming = Notification.objects.get(
            recipient=self.buyer,
            type=Notification.Type.INCOMING_CALL,
        )
        self.assertTrue(incoming.is_read)
        self.assertEqual(incoming.title, "Call connection failed")
        notice = Notification.objects.get(
            recipient=self.seller,
            type=Notification.Type.CALL_FAILED,
        )
        self.assertEqual(notice.reference_id, self.conversation.pk)
