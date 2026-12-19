from datetime import timedelta
from decimal import Decimal
import time

from channels.db import database_sync_to_async
from channels.testing import WebsocketCommunicator
from django.core.cache import cache
from django.contrib.auth import get_user_model
from django.test import TransactionTestCase
from django.urls import reverse
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APIClient
from rest_framework_simplejwt.tokens import AccessToken

from marketplace.models import BuyerRequest, Category
from transactions.models import SellerContactAccess, Transaction, Wallet

from .consumers import CallSignalingConsumer
from .call_signaling import (
    CALL_ICE_RATE_LIMIT_PER_MINUTE,
    CALL_SIGNAL_RATE_LIMIT_PER_MINUTE,
    MAX_CALL_SIGNALING_MESSAGE_BYTES,
    claim_call_signal,
)
from .models import CallSession, Conversation
from .websocket_auth import JWTAuthMiddleware

User = get_user_model()
OFFER = {"type": "offer", "sdp": "v=0\r\n"}


class CallSignalingTests(TransactionTestCase):
    reset_sequences = True

    def setUp(self):
        cache.clear()
        self.buyer = User.objects.create_user(
            email="signal-buyer@example.com",
            password="password123",
            username="signalbuyer",
            is_buyer=True,
        )
        self.seller = User.objects.create_user(
            email="signal-seller@example.com",
            password="password123",
            username="signalseller",
            is_seller=True,
        )
        self.other = User.objects.create_user(
            email="signal-other@example.com",
            password="password123",
            username="signalother",
            is_buyer=True,
        )
        category = Category.objects.create(name="Signaling", slug="signaling")
        buyer_request = BuyerRequest.objects.create(
            buyer=self.buyer,
            category=category,
            title="Signaling test demand",
            budget=Decimal("1000.00"),
            quantity=1,
            location="Lagos",
            is_public=True,
        )
        self.conversation = Conversation.objects.create(
            buyer=self.buyer,
            seller=self.seller,
            buyer_request=buyer_request,
            status=Conversation.Status.ACTIVE,
        )
        wallet = Wallet.objects.create(user=self.seller)
        transaction = Transaction.objects.create(
            wallet=wallet,
            type=Transaction.Type.CONTACT_FEE_DEBIT,
            amount=Decimal("500.00"),
            status=Transaction.Status.COMPLETED,
            reference=f"CONTACT_FEE_{self.seller.id}_SIGNAL",
        )
        SellerContactAccess.objects.create(
            seller=self.seller,
            expires_at=timezone.now() + timedelta(days=3),
            amount_paid=Decimal("500.00"),
            payment_transaction=transaction,
        )
        self.client = APIClient()

    def _start_call(self):
        self.client.force_authenticate(user=self.seller)
        return self.client.post(
            reverse("conversation-calls", args=[self.conversation.pk]),
            {"mode": "audio", "offer": OFFER},
            format="json",
        )

    async def test_persisted_call_events_reach_the_recipient(self):
        communicator = WebsocketCommunicator(
            CallSignalingConsumer.as_asgi(),
            "/ws/calls/",
        )
        communicator.scope["user"] = self.buyer
        communicator.scope["jwt_expires_at"] = time.time() + 3600
        connected, _ = await communicator.connect()
        self.assertTrue(connected)

        try:
            response = await database_sync_to_async(self._start_call)()
            self.assertEqual(response.status_code, status.HTTP_201_CREATED, response.data)

            incoming = await communicator.receive_json_from()
            offer = await communicator.receive_json_from()

            self.assertEqual(incoming["event"], "call:incoming")
            self.assertEqual(incoming["payload"]["call"]["id"], response.data["id"])
            self.assertNotIn("offer", incoming["payload"]["call"])
            self.assertEqual(offer["event"], "call:offer")
            self.assertEqual(offer["payload"]["call_id"], response.data["id"])
        finally:
            await communicator.disconnect()

    async def test_nonparticipant_cannot_request_call_events(self):
        response = await database_sync_to_async(self._start_call)()
        self.assertEqual(response.status_code, status.HTTP_201_CREATED, response.data)

        communicator = WebsocketCommunicator(
            CallSignalingConsumer.as_asgi(),
            "/ws/calls/",
        )
        communicator.scope["user"] = self.other
        communicator.scope["jwt_expires_at"] = time.time() + 3600
        connected, _ = await communicator.connect()
        self.assertTrue(connected)

        try:
            await communicator.send_json_to({
                "event": "call:initiate",
                "payload": {"call_id": response.data["id"]},
            })
            rejection = await communicator.receive_json_from()
            call = await database_sync_to_async(CallSession.objects.get)(
                pk=response.data["id"],
            )

            self.assertEqual(rejection["event"], "call:failed")
            self.assertEqual(call.status, CallSession.Status.RINGING)
        finally:
            await communicator.disconnect()

    async def test_empty_ice_candidate_rejection_includes_validation_detail(self):
        response = await database_sync_to_async(self._start_call)()
        self.assertEqual(response.status_code, status.HTTP_201_CREATED, response.data)
        communicator = WebsocketCommunicator(
            CallSignalingConsumer.as_asgi(),
            "/ws/calls/",
        )
        communicator.scope["user"] = self.seller
        communicator.scope["jwt_expires_at"] = time.time() + 3600
        connected, _ = await communicator.connect()
        self.assertTrue(connected)

        try:
            await communicator.send_json_to({
                "event": "call:ice_candidate",
                "payload": {
                    "call_id": response.data["id"],
                    "candidate": {
                        "candidate": "",
                        "sdpMid": None,
                        "sdpMLineIndex": None,
                    },
                },
            })
            rejection = await communicator.receive_json_from()

            self.assertEqual(rejection["event"], "call:failed")
            self.assertIn(
                "candidate: ICE candidate must be a non-empty string.",
                rejection["payload"]["detail"],
            )
        finally:
            await communicator.disconnect()

    async def test_unauthenticated_socket_is_rejected(self):
        communicator = WebsocketCommunicator(
            CallSignalingConsumer.as_asgi(),
            "/ws/calls/",
        )

        connected, _ = await communicator.connect()

        self.assertFalse(connected)

    async def test_access_token_authenticates_the_socket(self):
        application = JWTAuthMiddleware(CallSignalingConsumer.as_asgi())
        communicator = WebsocketCommunicator(
            application,
            "/ws/calls/",
            subprotocols=["jwt", str(AccessToken.for_user(self.buyer))],
        )

        connected, protocol = await communicator.connect()

        self.assertTrue(connected)
        self.assertEqual(protocol, "jwt")
        await communicator.disconnect()

    async def test_expired_token_closes_an_established_socket(self):
        communicator = WebsocketCommunicator(
            CallSignalingConsumer.as_asgi(),
            "/ws/calls/",
        )
        communicator.scope["user"] = self.buyer
        communicator.scope["jwt_expires_at"] = time.time() + 3600
        connected, _ = await communicator.connect()
        self.assertTrue(connected)

        communicator.scope["jwt_expires_at"] = time.time() - 1
        await communicator.send_json_to({
            "event": "call:status",
            "payload": {"call_id": 1},
        })
        close_event = await communicator.receive_output()

        self.assertEqual(close_event["type"], "websocket.close")
        self.assertEqual(close_event["code"], 4401)

    async def test_oversized_signaling_message_is_closed_before_json_decode(self):
        communicator = WebsocketCommunicator(
            CallSignalingConsumer.as_asgi(),
            "/ws/calls/",
        )
        communicator.scope["user"] = self.buyer
        communicator.scope["jwt_expires_at"] = time.time() + 3600
        connected, _ = await communicator.connect()
        self.assertTrue(connected)

        await communicator.send_to(text_data=" " * (MAX_CALL_SIGNALING_MESSAGE_BYTES + 1))
        close_event = await communicator.receive_output()

        self.assertEqual(close_event["type"], "websocket.close")
        self.assertEqual(close_event["code"], 1009)

    async def test_malformed_json_is_closed_as_invalid_data(self):
        communicator = WebsocketCommunicator(
            CallSignalingConsumer.as_asgi(),
            "/ws/calls/",
        )
        communicator.scope["user"] = self.buyer
        communicator.scope["jwt_expires_at"] = time.time() + 3600
        connected, _ = await communicator.connect()
        self.assertTrue(connected)

        await communicator.send_to(text_data="{")
        close_event = await communicator.receive_output()

        self.assertEqual(close_event["type"], "websocket.close")
        self.assertEqual(close_event["code"], 1007)

    async def test_client_cannot_replay_call_initiation_over_websocket(self):
        response = await database_sync_to_async(self._start_call)()
        self.assertEqual(response.status_code, status.HTTP_201_CREATED, response.data)
        recipient = WebsocketCommunicator(
            CallSignalingConsumer.as_asgi(),
            "/ws/calls/",
        )
        recipient.scope["user"] = self.buyer
        recipient.scope["jwt_expires_at"] = time.time() + 3600
        recipient_connected, _ = await recipient.connect()
        self.assertTrue(recipient_connected)
        communicator = WebsocketCommunicator(
            CallSignalingConsumer.as_asgi(),
            "/ws/calls/",
        )
        communicator.scope["user"] = self.seller
        communicator.scope["jwt_expires_at"] = time.time() + 3600
        connected, _ = await communicator.connect()
        self.assertTrue(connected)

        await communicator.send_json_to({
            "event": "call:initiate",
            "payload": {"call_id": response.data["id"]},
        })
        rejection = await communicator.receive_json_from()
        call = await database_sync_to_async(CallSession.objects.get)(
            pk=response.data["id"],
        )

        self.assertEqual(rejection["event"], "call:failed")
        self.assertEqual(call.status, CallSession.Status.RINGING)
        self.assertTrue(await recipient.receive_nothing(timeout=0.1))
        await communicator.disconnect()
        await recipient.disconnect()

    async def test_websocket_payload_cannot_override_the_authenticated_participant(self):
        response = await database_sync_to_async(self._start_call)()
        self.assertEqual(response.status_code, status.HTTP_201_CREATED, response.data)
        communicator = WebsocketCommunicator(
            CallSignalingConsumer.as_asgi(),
            "/ws/calls/",
        )
        communicator.scope["user"] = self.seller
        communicator.scope["jwt_expires_at"] = time.time() + 3600
        connected, _ = await communicator.connect()
        self.assertTrue(connected)

        await communicator.send_json_to({
            "event": "call:status",
            "payload": {
                "call_id": response.data["id"],
                "user_id": self.buyer.pk,
            },
        })
        rejection = await communicator.receive_json_from()
        call = await database_sync_to_async(CallSession.objects.get)(
            pk=response.data["id"],
        )

        self.assertEqual(rejection["event"], "call:failed")
        self.assertEqual(call.status, CallSession.Status.RINGING)
        await communicator.disconnect()

    async def test_suspended_participant_cannot_continue_call_signaling(self):
        response = await database_sync_to_async(self._start_call)()
        self.assertEqual(response.status_code, status.HTTP_201_CREATED, response.data)
        self.client.force_authenticate(user=self.buyer)
        answer_response = await database_sync_to_async(self.client.post)(
            reverse("call-answer", args=[response.data["id"]]),
            {"answer": {"type": "answer", "sdp": "v=0\r\n"}},
            format="json",
        )
        self.assertEqual(answer_response.status_code, status.HTTP_200_OK)
        await database_sync_to_async(
            User.objects.filter(pk=self.seller.pk).update,
        )(account_status=User.AccountStatus.SUSPENDED)

        communicator = WebsocketCommunicator(
            CallSignalingConsumer.as_asgi(),
            "/ws/calls/",
        )
        communicator.scope["user"] = self.seller
        communicator.scope["jwt_expires_at"] = time.time() + 3600
        connected, _ = await communicator.connect()
        self.assertTrue(connected)

        await communicator.send_json_to({
            "event": "call:status",
            "payload": {"call_id": response.data["id"]},
        })
        rejection = await communicator.receive_json_from()
        saved_call = await database_sync_to_async(CallSession.objects.get)(
            pk=response.data["id"],
        )

        self.assertEqual(rejection["event"], "call:failed")
        self.assertEqual(saved_call.status, CallSession.Status.ENDED)
        await communicator.disconnect()

    async def test_reconnect_request_notifies_the_other_participant(self):
        response = await database_sync_to_async(self._start_call)()
        self.assertEqual(response.status_code, status.HTTP_201_CREATED, response.data)
        self.client.force_authenticate(user=self.buyer)
        answer_response = await database_sync_to_async(self.client.post)(
            reverse("call-answer", args=[response.data["id"]]),
            {"answer": {"type": "answer", "sdp": "v=0\r\n"}},
            format="json",
        )
        self.assertEqual(answer_response.status_code, status.HTTP_200_OK)

        communicators = []
        for user in (self.buyer, self.seller):
            communicator = WebsocketCommunicator(
                CallSignalingConsumer.as_asgi(),
                "/ws/calls/",
            )
            communicator.scope["user"] = user
            communicator.scope["jwt_expires_at"] = time.time() + 3600
            connected, _ = await communicator.connect()
            self.assertTrue(connected)
            communicators.append(communicator)

        buyer_socket, seller_socket = communicators
        await buyer_socket.send_json_to({
            "event": "call:reconnect",
            "payload": {"call_id": response.data["id"]},
        })
        buyer_status = await buyer_socket.receive_json_from()
        seller_reconnect = await seller_socket.receive_json_from()

        self.assertEqual(buyer_status["event"], "call:status")
        self.assertEqual(seller_reconnect["event"], "call:reconnect")
        self.assertEqual(
            seller_reconnect["payload"]["call_id"],
            response.data["id"],
        )
        await buyer_socket.disconnect()
        await seller_socket.disconnect()

    def test_signaling_rate_limits_and_duplicate_replay_detection(self):
        cache.clear()
        for _ in range(CALL_SIGNAL_RATE_LIMIT_PER_MINUTE):
            self.assertIsNone(claim_call_signal(
                self.buyer.pk,
                "call:status",
                {"call_id": 1},
            ))
        self.assertEqual(
            claim_call_signal(self.buyer.pk, "call:status", {"call_id": 1}),
            "rate_limited",
        )

        cache.clear()
        candidate = {
            "call_id": 1,
            "candidate": {
                "candidate": "candidate:1 1 UDP 1 192.0.2.1 50000 typ host",
                "sdpMid": "0",
                "sdpMLineIndex": 0,
            },
        }
        self.assertIsNone(claim_call_signal(
            self.buyer.pk,
            "call:ice_candidate",
            candidate,
        ))
        self.assertEqual(
            claim_call_signal(self.buyer.pk, "call:ice_candidate", candidate),
            "duplicate_event",
        )

        cache.clear()
        for index in range(CALL_ICE_RATE_LIMIT_PER_MINUTE):
            candidate["candidate"]["candidate"] = f"candidate:{index}"
            self.assertIsNone(claim_call_signal(
                self.buyer.pk,
                "call:ice_candidate",
                candidate,
            ))
        candidate["candidate"]["candidate"] = "candidate:over-limit"
        self.assertEqual(
            claim_call_signal(self.buyer.pk, "call:ice_candidate", candidate),
            "rate_limited",
        )
