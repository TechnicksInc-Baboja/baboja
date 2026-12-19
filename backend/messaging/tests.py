"""Regressions for the rejected-conversation retry flow.

Reported bug: after a buyer rejected a conversation, the seller could never
retry. Sending a retry hit the "pending opening message" rule (the original
opening message still existed) and, worse, the failed request mutated the
stored conversation back to ``pending`` before validating. A buyer sending
into a rejected conversation could also resurrect it to ``pending``.
"""
from datetime import timedelta
from decimal import Decimal
import shutil
import tempfile
from unittest.mock import patch
from urllib.parse import urlparse

from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.db import IntegrityError, connection
from django.test import override_settings
from django.test.utils import CaptureQueriesContext
from django.urls import reverse
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APITestCase

from accounts.models import UserBlock
from apps.matching_engine.models import DemandMatchState, SellerMatchingStatus
from marketplace.models import BuyerRequest, Category, Notification, Offer, Order
from platform_settings.models import PlatformSetting
from transactions.models import SellerContactAccess, Transaction, Wallet

from .models import Conversation, Message
from .serializers import MessageCreateSerializer

User = get_user_model()


def grant_buyer_access(buyer):
    """Give a test buyer an active paid contact window.

    Buyer contact access is derived from the wallet ledger: a completed debit
    with a saved expiry for the purchased window.
    """
    wallet, _ = Wallet.objects.get_or_create(user=buyer)
    Transaction.objects.create(
        wallet=wallet,
        type=Transaction.Type.CONTACT_FEE_DEBIT,
        amount=Decimal("500.00"),
        status=Transaction.Status.COMPLETED,
        reference=f"BUYER_CONTACT_FEE_{buyer.id}_TEST",
        buyer_contact_access_expires_at=timezone.now() + timedelta(days=3),
    )


class RejectedConversationRetryTests(APITestCase):
    @classmethod
    def setUpTestData(cls):
        cls.buyer = User.objects.create_user(
            email="retry-buyer@test.com",
            password="password123",
            username="retrybuyer",
            is_buyer=True,
        )
        cls.seller = User.objects.create_user(
            email="retry-seller@test.com",
            password="password123",
            username="retryseller",
            is_seller=True,
        )
        cls.category = Category.objects.create(name="Retry", slug="retry")
        cls.demand = BuyerRequest.objects.create(
            buyer=cls.buyer,
            category=cls.category,
            title="Retry demand",
            description="A demand used to test rejected conversation retries.",
            budget="100.00",
            quantity=1,
            location="Lagos",
            urgency="medium",
            is_public=True,
        )
        SellerContactAccess.objects.create(
            seller=cls.seller,
            expires_at=timezone.now() + timedelta(days=30),
            amount_paid="500.00",
        )
        grant_buyer_access(cls.buyer)

    def setUp(self):
        self.client.force_authenticate(user=self.seller)

    def make_conversation(self, *, status=Conversation.Status.REJECTED,
                          rejection_count=0, rejected_at=None, opening=True):
        conversation = Conversation.objects.create(
            buyer=self.buyer,
            seller=self.seller,
            buyer_request=self.demand,
            status=status,
            rejection_count=rejection_count,
            rejected_at=rejected_at,
        )
        if opening:
            Message.objects.create(
                conversation=conversation,
                sender=self.seller,
                content="Opening message from a previous attempt.",
            )
        return conversation

    def post_message(self, conversation, content):
        return self.client.post(
            reverse("conversation-messages", args=[conversation.id]),
            {"content": content},
            format="json",
        )

    def test_seller_can_retry_after_rejection(self):
        conversation = self.make_conversation(
            rejection_count=1, rejected_at=timezone.now(),
        )

        response = self.post_message(conversation, "Trying again.")

        self.assertEqual(response.status_code, status.HTTP_201_CREATED, response.data)
        conversation.refresh_from_db()
        self.assertEqual(conversation.status, Conversation.Status.PENDING)
        self.assertTrue(
            conversation.messages.filter(
                sender=self.seller, content="Trying again."
            ).exists()
        )

    def test_retry_does_not_change_status_when_it_fails(self):
        """A failed retry must not persist ``pending`` (the original bug)."""
        conversation = self.make_conversation(
            rejection_count=3, rejected_at=timezone.now(),
        )

        response = self.post_message(conversation, "Blocked retry.")

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        conversation.refresh_from_db()
        self.assertEqual(conversation.status, Conversation.Status.REJECTED)
        self.assertEqual(conversation.messages.count(), 1)

    def test_second_send_in_retry_attempt_is_blocked(self):
        conversation = self.make_conversation(
            rejection_count=1, rejected_at=timezone.now(),
        )

        first = self.post_message(conversation, "Fresh opening message.")
        self.assertEqual(first.status_code, status.HTTP_201_CREATED, first.data)
        conversation.refresh_from_db()
        self.assertEqual(conversation.status, Conversation.Status.PENDING)

        second = self.post_message(conversation, "Second message in the same attempt.")

        self.assertEqual(second.status_code, status.HTTP_400_BAD_REQUEST)
        conversation.refresh_from_db()
        self.assertEqual(conversation.status, Conversation.Status.PENDING)
        self.assertEqual(conversation.messages.count(), 2)

    def test_buyer_cannot_resurrect_a_rejected_conversation(self):
        conversation = self.make_conversation(
            rejection_count=1, rejected_at=timezone.now(),
        )

        self.client.force_authenticate(user=self.buyer)
        response = self.post_message(conversation, "Buyer reply.")

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        conversation.refresh_from_db()
        self.assertEqual(conversation.status, Conversation.Status.REJECTED)
        self.assertEqual(conversation.messages.count(), 1)

    def test_three_rejections_block_retry_for_24h(self):
        conversation = self.make_conversation(
            rejection_count=3, rejected_at=timezone.now(),
        )

        response = self.post_message(conversation, "Should stay blocked.")

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        conversation.refresh_from_db()
        self.assertEqual(conversation.status, Conversation.Status.REJECTED)
        self.assertEqual(conversation.rejection_count, 3)
        self.assertEqual(conversation.messages.count(), 1)

    def test_retry_after_24h_block_resets_rejection_count(self):
        conversation = self.make_conversation(
            rejection_count=3, rejected_at=timezone.now() - timedelta(hours=25),
        )

        response = self.post_message(conversation, "Retry after the block.")

        self.assertEqual(response.status_code, status.HTTP_201_CREATED, response.data)
        conversation.refresh_from_db()
        self.assertEqual(conversation.status, Conversation.Status.PENDING)
        self.assertEqual(conversation.rejection_count, 0)
        self.assertEqual(conversation.messages.count(), 2)

    def test_seller_cannot_send_two_opening_messages_while_pending(self):
        """Regression guard for the rule the retry flow relies on."""
        conversation = self.make_conversation(
            status=Conversation.Status.PENDING,
            rejection_count=1,
            rejected_at=timezone.now(),
        )

        response = self.post_message(conversation, "Another opening message.")

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        conversation.refresh_from_db()
        self.assertEqual(conversation.status, Conversation.Status.PENDING)
        self.assertEqual(conversation.messages.count(), 1)

    def test_accept_then_retry_message_remains_active(self):
        conversation = self.make_conversation(
            rejection_count=1, rejected_at=timezone.now(),
        )

        retry = self.post_message(conversation, "Retry opening message.")
        self.assertEqual(retry.status_code, status.HTTP_201_CREATED, retry.data)

        self.client.force_authenticate(user=self.buyer)
        accepted = self.client.post(
            reverse("conversation-accept", args=[conversation.id]),
            format="json",
        )
        self.assertEqual(accepted.status_code, status.HTTP_200_OK)

        reply = self.post_message(conversation, "Buyer reply.")
        self.assertEqual(reply.status_code, status.HTTP_201_CREATED, reply.data)

        conversation.refresh_from_db()
        self.assertEqual(conversation.status, Conversation.Status.ACTIVE)


class ConversationCreateEligibilityTests(APITestCase):
    """Starting a conversation must enforce the same marketplace gates as offers.

    Regression: conversation creation only checked ``is_seller``, ownership and
    duplicates, so a blocked or banned seller could message any buyer and a
    private, unapproved or closed demand could be contacted — and the contact
    fee was charged before any eligibility check.
    """

    @classmethod
    def setUpTestData(cls):
        cls.buyer = User.objects.create_user(
            email="create-buyer@test.com",
            password="password123",
            username="createbuyer",
            is_buyer=True,
        )
        cls.seller = User.objects.create_user(
            email="create-seller@test.com",
            password="password123",
            username="createseller",
            is_seller=True,
        )
        cls.category = Category.objects.create(name="Create", slug="create")
        cls.demand = BuyerRequest.objects.create(
            buyer=cls.buyer,
            category=cls.category,
            title="Eligible demand",
            description="A demand used to test conversation eligibility.",
            budget="100.00",
            quantity=1,
            location="Lagos",
            urgency="medium",
            is_public=True,
            moderation_status=BuyerRequest.ModerationStatus.APPROVED,
        )
        DemandMatchState.objects.update_or_create(
            demand_id=cls.demand.id,
            defaults={"status": DemandMatchState.Status.MATCHING},
        )

        cls.platform = User.objects.create_user(
            email="platform@test.com",
            password="password123",
            username="platform",
            is_staff=True,
        )
        cls.seller_wallet = Wallet.objects.create(
            user=cls.seller, balance=Decimal("1000.00"),
        )
        Wallet.objects.create(user=cls.platform, balance=Decimal("0.00"))
        PlatformSetting.objects.create(
            key="platform_wallet_user_id",
            value=cls.platform.id,
            label="Platform wallet",
        )

    def setUp(self):
        self.client.force_authenticate(user=self.seller)

    def post_create(self):
        return self.client.post(
            reverse("conversation-create"),
            {"buyer_request": self.demand.id},
            format="json",
        )

    def assert_no_conversation_and_no_charge(self, response):
        self.assertFalse(Conversation.objects.exists())
        self.assertFalse(SellerContactAccess.objects.exists())
        self.seller_wallet.refresh_from_db()
        self.assertEqual(self.seller_wallet.balance, Decimal("1000.00"))

    def test_visible_approved_demand_can_start_conversation_and_charge_fee(self):
        response = self.post_create()

        self.assertEqual(response.status_code, status.HTTP_201_CREATED, response.data)
        self.assertEqual(Conversation.objects.count(), 1)
        self.assertEqual(SellerContactAccess.objects.count(), 1)
        self.seller_wallet.refresh_from_db()
        self.assertEqual(self.seller_wallet.balance, Decimal("500.00"))

    def test_default_contact_fee_recipient_allows_conversation_without_wallet_id_setting(self):
        PlatformSetting.objects.filter(key="platform_wallet_user_id").delete()
        recipient = User.objects.create_user(
            email="aaronicks@gmail.com",
            password="password123",
            username="defaultplatform",
        )

        response = self.post_create()

        self.assertEqual(response.status_code, status.HTTP_201_CREATED, response.data)
        self.assertEqual(Conversation.objects.count(), 1)
        self.assertEqual(Wallet.objects.get(user=recipient).balance, Decimal("500.00"))

    def test_private_demand_is_blocked(self):
        BuyerRequest.objects.filter(pk=self.demand.pk).update(is_public=False)

        response = self.post_create()

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("private", response.data["buyer_request"])
        self.assert_no_conversation_and_no_charge(response)

    def test_unapproved_demand_is_blocked(self):
        BuyerRequest.objects.filter(pk=self.demand.pk).update(
            moderation_status=BuyerRequest.ModerationStatus.PENDING_REVIEW,
        )

        response = self.post_create()

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assert_no_conversation_and_no_charge(response)

    def test_closed_demand_is_blocked(self):
        BuyerRequest.objects.filter(pk=self.demand.pk).update(
            status=BuyerRequest.Status.CANCELLED,
        )

        response = self.post_create()

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("closed", response.data["buyer_request"])
        self.assert_no_conversation_and_no_charge(response)

    def test_mutually_blocked_pair_is_blocked(self):
        UserBlock.objects.create(blocker=self.buyer, blocked=self.seller)

        response = self.post_create()

        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)
        self.assert_no_conversation_and_no_charge(response)

    def test_banned_seller_is_blocked(self):
        User.objects.filter(pk=self.seller.pk).update(
            account_status=User.AccountStatus.BANNED,
        )

        response = self.post_create()

        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)
        self.assert_no_conversation_and_no_charge(response)

    def test_admin_flagged_seller_is_blocked(self):
        SellerMatchingStatus.objects.create(seller_id=self.seller.id, banned=True)

        response = self.post_create()

        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)
        self.assert_no_conversation_and_no_charge(response)

    def test_contact_fee_is_rolled_back_when_conversation_save_fails(self):
        """The fee and the conversation must commit or roll back together.

        Regression: the fee was charged before ``serializer.save()``. A failed
        save (for example a concurrent duplicate hitting the unique constraint)
        left the seller debited without a conversation.
        """
        with patch(
            "messaging.views.ConversationSerializer.save",
            side_effect=IntegrityError("duplicate conversation"),
        ):
            response = self.post_create()

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertFalse(Conversation.objects.exists())
        self.assertFalse(SellerContactAccess.objects.exists())
        self.assertFalse(Transaction.objects.exists())
        self.seller_wallet.refresh_from_db()
        self.assertEqual(self.seller_wallet.balance, Decimal("1000.00"))
        platform_wallet = Wallet.objects.get(user=self.platform)
        self.assertEqual(platform_wallet.balance, Decimal("0.00"))


class ConversationListPayloadTests(APITestCase):
    """The list endpoint must stay a lightweight preview, not a full export.

    Regression: every conversation listed serialized its entire message
    history, and each row issued separate queries for the preview, unread
    count and demand image (roughly 3N+1 queries per poll).
    """

    @classmethod
    def setUpTestData(cls):
        cls.buyer = User.objects.create_user(
            email="list-buyer@test.com",
            password="password123",
            username="listbuyer",
            is_buyer=True,
        )
        cls.seller = User.objects.create_user(
            email="list-seller@test.com",
            password="password123",
            username="listseller",
            is_seller=True,
        )
        cls.category = Category.objects.create(name="List", slug="list")
        cls.conversations = []
        for index in range(6):
            demand = BuyerRequest.objects.create(
                buyer=cls.buyer,
                category=cls.category,
                title=f"List demand {index}",
                description="A demand used to test the conversation list payload.",
                budget="100.00",
                quantity=1,
                location="Lagos",
                urgency="medium",
                is_public=True,
            )
            conversation = Conversation.objects.create(
                buyer=cls.buyer,
                seller=cls.seller,
                buyer_request=demand,
                status=Conversation.Status.ACTIVE,
            )
            Message.objects.create(
                conversation=conversation, sender=cls.seller,
                content=f"Opening {index}",
            )
            Message.objects.create(
                conversation=conversation, sender=cls.buyer,
                content=f"Reply {index}",
            )
            Message.objects.create(
                conversation=conversation, sender=cls.seller,
                content=f"Latest {index}",
            )
            cls.conversations.append(conversation)

    def setUp(self):
        self.client.force_authenticate(user=self.buyer)

    def list_results(self):
        response = self.client.get(reverse("conversation-list"))
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        return response.data["results"] if isinstance(response.data, dict) else response.data

    def test_list_excludes_full_message_history(self):
        results = self.list_results()

        self.assertEqual(len(results), 6)
        for row in results:
            self.assertNotIn("messages", row)
            self.assertTrue(row["last_message"]["content"].startswith("Latest"))
            self.assertEqual(row["unread_count"], 2)

    def test_list_query_count_is_constant_across_conversations(self):
        # Warm the presence timestamp so both measurements are comparable.
        self.list_results()

        with CaptureQueriesContext(connection) as captured:
            results = self.list_results()

        self.assertEqual(len(results), 6)
        # Includes pagination count, the list query, the preview lookup and
        # the demand-image prefetch. An N+1 regression would exceed this.
        self.assertLessEqual(len(captured), 12, [q["sql"] for q in captured])

    def test_empty_conversations_do_not_add_per_row_queries(self):
        for index in range(10):
            demand = BuyerRequest.objects.create(
                buyer=self.buyer,
                category=self.category,
                title=f"Empty demand {index}",
                description="A demand used to test empty conversation previews.",
                budget="100.00",
                quantity=1,
                location="Lagos",
                urgency="medium",
                is_public=True,
            )
            Conversation.objects.create(
                buyer=self.buyer,
                seller=self.seller,
                buyer_request=demand,
                status=Conversation.Status.ACTIVE,
            )

        # Warm the presence timestamp so both measurements are comparable.
        self.list_results()

        with CaptureQueriesContext(connection) as captured:
            results = self.list_results()

        self.assertEqual(len(results), 16)
        for row in results:
            self.assertNotIn("messages", row)
        empty_rows = [row for row in results if row["last_message"] is None]
        self.assertEqual(len(empty_rows), 10)
        self.assertLessEqual(len(captured), 12, [q["sql"] for q in captured])

    def test_unread_count_endpoint_uses_one_aggregate_query(self):
        with CaptureQueriesContext(connection) as captured:
            response = self.client.get(reverse("conversation-unread-count"))

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data["count"], 12)
        self.assertLessEqual(len(captured), 2, [q["sql"] for q in captured])

    def test_detail_returns_preview_without_the_full_thread(self):
        conversation = self.conversations[0]

        response = self.client.get(
            reverse("conversation-detail", args=[conversation.id])
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        # Polling the open thread must not download the whole history; the
        # thread itself is fetched through /messages/.
        self.assertNotIn("messages", response.data)
        self.assertEqual(response.data["last_message"]["content"], "Latest 0")
        self.assertEqual(response.data["unread_count"], 2)


class ExpiredContactAccessChatTests(APITestCase):
    """An expired seller can still read chats but cannot send.

    Regression: the contact-access guard was applied to the conversation list,
    detail and message list, so an expired seller could not open the chat UI at
    all. The UI only offered a generic retry with no way to renew, leaving the
    account stuck. Reads are now open; sending and typing stay gated, and the
    error carries a machine-readable code so the client can offer renewal.
    """

    @classmethod
    def setUpTestData(cls):
        cls.buyer = User.objects.create_user(
            email="expired-buyer@test.com",
            password="password123",
            username="expiredbuyer",
            is_buyer=True,
        )
        cls.seller = User.objects.create_user(
            email="expired-seller@test.com",
            password="password123",
            username="expiredseller",
            is_seller=True,
        )
        cls.category = Category.objects.create(name="Expired", slug="expired")
        cls.demand = BuyerRequest.objects.create(
            buyer=cls.buyer,
            category=cls.category,
            title="Expired access demand",
            description="A demand used to test expired contact access.",
            budget="100.00",
            quantity=1,
            location="Lagos",
            urgency="medium",
            is_public=True,
            moderation_status=BuyerRequest.ModerationStatus.APPROVED,
        )
        cls.conversation = Conversation.objects.create(
            buyer=cls.buyer,
            seller=cls.seller,
            buyer_request=cls.demand,
            status=Conversation.Status.ACTIVE,
        )
        Message.objects.create(
            conversation=cls.conversation,
            sender=cls.buyer,
            content="Are you still there?",
        )
        # Access existed but has expired.
        SellerContactAccess.objects.create(
            seller=cls.seller,
            expires_at=timezone.now() - timedelta(days=1),
            amount_paid="500.00",
        )

    def setUp(self):
        self.client.force_authenticate(user=self.seller)

    def test_expired_seller_can_list_conversations(self):
        response = self.client.get(reverse("conversation-list"))

        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)
        rows = response.data.get("results", response.data)
        self.assertEqual(len(rows), 1)

    def test_expired_seller_can_read_conversation_detail(self):
        response = self.client.get(
            reverse("conversation-detail", args=[self.conversation.id])
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)

    def test_expired_seller_can_read_messages(self):
        response = self.client.get(
            reverse("conversation-messages", args=[self.conversation.id])
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)
        rows = response.data.get("results", response.data)
        self.assertEqual(len(rows), 1)

    def test_expired_seller_cannot_send_and_gets_renew_code(self):
        response = self.client.post(
            reverse("conversation-messages", args=[self.conversation.id]),
            {"content": "Still here?"},
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)
        self.assertEqual(response.data.get("code"), "contact_access_expired")
        self.assertIn("expired", response.data.get("detail", "").lower())
        self.assertFalse(
            self.conversation.messages.filter(content="Still here?").exists()
        )

    def test_expired_seller_cannot_send_typing_signal(self):
        response = self.client.post(
            reverse("conversation-typing", args=[self.conversation.id])
        )

        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)
        self.assertEqual(response.data.get("code"), "contact_access_expired")


class ConversationOrderFilterTests(APITestCase):
    """Order deep links only know the order id, so the list must filter by it.

    Regression: the order screen navigated to Messages with the order id and
    the page silently did nothing unless that conversation happened to be on
    the inbox page already loaded.
    """

    @classmethod
    def setUpTestData(cls):
        cls.buyer = User.objects.create_user(
            email="order-link-buyer@test.com",
            password="password123",
            username="orderlinkbuyer",
            is_buyer=True,
        )
        cls.seller = User.objects.create_user(
            email="order-link-seller@test.com",
            password="password123",
            username="orderlinkseller",
            is_seller=True,
        )
        cls.category = Category.objects.create(name="Order link", slug="order-link")
        cls.demand = BuyerRequest.objects.create(
            buyer=cls.buyer,
            category=cls.category,
            title="Order link demand",
            description="A demand used to test order deep links.",
            budget="100.00",
            quantity=1,
            location="Lagos",
            urgency="medium",
            is_public=True,
        )
        offer = Offer.objects.create(
            buyer_request=cls.demand,
            seller=cls.seller,
            offered_price="90.00",
            message="I can supply this.",
            delivery_days=3,
        )
        cls.order = Order.objects.create(
            buyer=cls.buyer,
            seller=cls.seller,
            offer=offer,
            buyer_request=cls.demand,
        )
        cls.conversation = Conversation.objects.create(
            buyer=cls.buyer,
            seller=cls.seller,
            buyer_request=cls.demand,
            order=cls.order,
            status=Conversation.Status.ACTIVE,
        )
        # Another conversation that must never match the order filter.
        other_demand = BuyerRequest.objects.create(
            buyer=cls.buyer,
            category=cls.category,
            title="Other demand",
            description="An unrelated demand.",
            budget="50.00",
            quantity=1,
            location="Lagos",
            urgency="medium",
            is_public=True,
        )
        Conversation.objects.create(
            buyer=cls.buyer,
            seller=cls.seller,
            buyer_request=other_demand,
            status=Conversation.Status.ACTIVE,
        )

    def setUp(self):
        self.client.force_authenticate(user=self.buyer)

    def list_ids(self, params=None):
        response = self.client.get(reverse("conversation-list"), params or {})
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        rows = response.data["results"] if isinstance(response.data, dict) else response.data
        return [row["id"] for row in rows]

    def test_order_filter_returns_only_linked_conversation(self):
        self.assertEqual(
            self.list_ids({"order": self.order.id}),
            [self.conversation.id],
        )

    def test_invalid_order_filter_returns_empty_page(self):
        self.assertEqual(self.list_ids({"order": "not-an-id"}), [])


class ConversationPaginationTests(APITestCase):
    """Clients can page past the first batch of conversations."""

    @classmethod
    def setUpTestData(cls):
        cls.buyer = User.objects.create_user(
            email="page-buyer@test.com",
            password="password123",
            username="pagebuyer",
            is_buyer=True,
        )
        cls.seller = User.objects.create_user(
            email="page-seller@test.com",
            password="password123",
            username="pageseller",
            is_seller=True,
        )
        category = Category.objects.create(name="Paging", slug="paging")
        for index in range(25):
            demand = BuyerRequest.objects.create(
                buyer=cls.buyer,
                category=category,
                title=f"Page demand {index}",
                description="A demand used to test conversation pagination.",
                budget="100.00",
                quantity=1,
                location="Lagos",
                urgency="medium",
                is_public=True,
            )
            Conversation.objects.create(
                buyer=cls.buyer,
                seller=cls.seller,
                buyer_request=demand,
                status=Conversation.Status.ACTIVE,
            )

    def setUp(self):
        self.client.force_authenticate(user=self.buyer)

    def test_page_size_query_param_is_honoured(self):
        response = self.client.get(
            reverse("conversation-list"), {"page": 1, "page_size": 10}
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data["count"], 25)
        self.assertEqual(len(response.data["results"]), 10)
        self.assertIsNotNone(response.data["next"])

    def test_last_page_contains_the_remaining_rows(self):
        response = self.client.get(
            reverse("conversation-list"), {"page": 3, "page_size": 10}
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(len(response.data["results"]), 5)


class ConversationDecisionNotificationTests(APITestCase):
    """Accepting/rejecting a request must notify the seller.

    The seller used to learn the outcome only by polling the inbox, and a
    rejection also inserted a fake buyer message into the thread.
    """

    @classmethod
    def setUpTestData(cls):
        cls.buyer = User.objects.create_user(
            email="decision-buyer@test.com",
            password="password123",
            username="decisionbuyer",
            is_buyer=True,
        )
        cls.seller = User.objects.create_user(
            email="decision-seller@test.com",
            password="password123",
            username="decisionseller",
            is_seller=True,
        )
        cls.category = Category.objects.create(name="Decision", slug="decision")
        cls.demand = BuyerRequest.objects.create(
            buyer=cls.buyer,
            category=cls.category,
            title="Decision demand",
            description="A demand used to test conversation decisions.",
            budget="100.00",
            quantity=1,
            location="Lagos",
            urgency="medium",
            is_public=True,
        )

    def make_conversation(self, rejection_count=0):
        conversation = Conversation.objects.create(
            buyer=self.buyer,
            seller=self.seller,
            buyer_request=self.demand,
            status=Conversation.Status.PENDING,
            rejection_count=rejection_count,
        )
        Message.objects.create(
            conversation=conversation,
            sender=self.seller,
            content="I can help with this.",
        )
        return conversation

    def setUp(self):
        self.client.force_authenticate(user=self.buyer)

    def test_accept_notifies_the_seller(self):
        conversation = self.make_conversation()

        response = self.client.post(
            reverse("conversation-accept", args=[conversation.id])
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        conversation.refresh_from_db()
        self.assertEqual(conversation.status, Conversation.Status.ACTIVE)
        notification = Notification.objects.get(recipient=self.seller)
        self.assertEqual(notification.type, Notification.Type.NEW_MESSAGE)
        self.assertEqual(notification.title, "Message Request Accepted")
        self.assertIn(self.demand.title, notification.message)
        self.assertIn(self.buyer.email, notification.message)
        self.assertFalse(
            Notification.objects.filter(recipient=self.buyer).exists()
        )

    def test_reject_notifies_the_seller_without_posting_a_message(self):
        conversation = self.make_conversation()

        response = self.client.post(
            reverse("conversation-reject", args=[conversation.id])
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        conversation.refresh_from_db()
        self.assertEqual(conversation.status, Conversation.Status.REJECTED)
        self.assertEqual(conversation.rejection_count, 1)
        notification = Notification.objects.get(recipient=self.seller)
        self.assertEqual(notification.type, Notification.Type.NEW_MESSAGE)
        self.assertEqual(notification.title, "Message Request Declined")
        self.assertIn("You can try again", notification.message)
        # Only the seller's original opening message remains.
        self.assertEqual(conversation.messages.count(), 1)
        self.assertFalse(
            conversation.messages.filter(
                content="The buyer is not available at the moment."
            ).exists()
        )

    def test_third_rejection_notifies_the_seller_of_the_block(self):
        conversation = self.make_conversation(rejection_count=2)

        response = self.client.post(
            reverse("conversation-reject", args=[conversation.id])
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        notification = Notification.objects.get(recipient=self.seller)
        self.assertIn("blocked", notification.message.lower())


class ConversationCreatePayloadTests(APITestCase):
    """Non-numeric ids must be a validation error, not a 500."""

    @classmethod
    def setUpTestData(cls):
        cls.seller = User.objects.create_user(
            email="payload-seller@test.com",
            password="password123",
            username="payloadseller",
            is_seller=True,
        )

    def test_non_numeric_buyer_request_returns_400(self):
        self.client.force_authenticate(user=self.seller)

        response = self.client.post(
            reverse("conversation-create"),
            {"buyer_request": "not-an-id"},
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("buyer_request", response.data)


class MessagePayloadValidationTests(APITestCase):
    """Reject blank messages and non-media attachments at the API boundary."""

    @classmethod
    def setUpTestData(cls):
        cls.buyer = User.objects.create_user(
            email="payload-buyer@test.com",
            password="password123",
            username="payloadbuyer",
            is_buyer=True,
        )
        cls.seller = User.objects.create_user(
            email="payload-seller@test.com",
            password="password123",
            username="payloadseller2",
            is_seller=True,
        )
        category = Category.objects.create(name="Payload", slug="payload")
        demand = BuyerRequest.objects.create(
            buyer=cls.buyer,
            category=category,
            title="Payload demand",
            description="A demand used to test message payload validation.",
            budget="100.00",
            quantity=1,
            location="Lagos",
            urgency="medium",
            is_public=True,
        )
        cls.conversation = Conversation.objects.create(
            buyer=cls.buyer,
            seller=cls.seller,
            buyer_request=demand,
            status=Conversation.Status.ACTIVE,
        )

    def setUp(self):
        # The buyer can send in an active conversation without the seller
        # contact-access gate interfering with payload validation.
        self.client.force_authenticate(user=self.buyer)

    def send(self, payload, fmt="json"):
        return self.client.post(
            reverse("conversation-messages", args=[self.conversation.id]),
            payload,
            format=fmt,
        )

    def test_empty_content_without_attachment_returns_400(self):
        response = self.send({})

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("content", response.data)

    def test_whitespace_only_content_returns_400(self):
        response = self.send({"content": "   "})

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("content", response.data)

    def test_non_media_attachment_returns_400(self):
        upload = SimpleUploadedFile(
            "payload.exe",
            b"not-an-image",
            content_type="application/x-msdownload",
        )

        response = self.send({"content": "hello", "attachment": upload}, fmt="multipart")

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("attachment", response.data)

    def test_attachment_only_image_is_valid(self):
        upload = SimpleUploadedFile(
            "photo.png",
            b"fake-png-bytes",
            content_type="image/png",
        )

        serializer = MessageCreateSerializer(data={"attachment": upload})

        self.assertTrue(serializer.is_valid(), serializer.errors)


class MessageLengthAndPendingLockTests(APITestCase):
    """Message length caps and the pending-buyer privacy lock."""

    @classmethod
    def setUpTestData(cls):
        cls.buyer = User.objects.create_user(
            email="length-buyer@test.com",
            password="password123",
            username="lengthbuyer",
            is_buyer=True,
        )
        cls.seller = User.objects.create_user(
            email="length-seller@test.com",
            password="password123",
            username="lengthseller",
            is_seller=True,
        )
        category = Category.objects.create(name="Length", slug="length")
        demand = BuyerRequest.objects.create(
            buyer=cls.buyer,
            category=category,
            title="Length demand",
            description="A demand used to test message length and locking.",
            budget="100.00",
            quantity=1,
            location="Lagos",
            urgency="medium",
            is_public=True,
        )
        cls.active = Conversation.objects.create(
            buyer=cls.buyer,
            seller=cls.seller,
            buyer_request=demand,
            status=Conversation.Status.ACTIVE,
        )
        grant_buyer_access(cls.buyer)
        # A seller may have only one conversation per demand, so the locked
        # thread needs its own demand.
        pending_demand = BuyerRequest.objects.create(
            buyer=cls.buyer,
            category=category,
            title="Length pending demand",
            description="A demand used to test the locked pending thread.",
            budget="100.00",
            quantity=1,
            location="Lagos",
            urgency="medium",
            is_public=True,
        )
        cls.pending = Conversation.objects.create(
            buyer=cls.buyer,
            seller=cls.seller,
            buyer_request=pending_demand,
            status=Conversation.Status.PENDING,
        )
        cls.opening = Message.objects.create(
            conversation=cls.pending,
            sender=cls.seller,
            content="Secret opening message",
        )

    def send(self, content):
        return self.client.post(
            reverse("conversation-messages", args=[self.active.id]),
            {"content": content},
            format="json",
        )

    def rows(self, response):
        return response.data["results"] if isinstance(response.data, dict) else response.data

    def test_content_over_1000_characters_returns_400(self):
        self.client.force_authenticate(user=self.buyer)

        response = self.send("x" * 1001)

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("content", response.data)
        self.assertEqual(self.active.messages.count(), 0)

    def test_content_at_limit_is_accepted(self):
        self.client.force_authenticate(user=self.buyer)

        response = self.send("x" * 1000)

        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertEqual(self.active.messages.get().content, "x" * 1000)

    def test_pending_buyer_messages_are_redacted(self):
        self.client.force_authenticate(user=self.buyer)

        response = self.client.get(
            reverse("conversation-messages", args=[self.pending.id])
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        row = self.rows(response)[0]
        self.assertEqual(row["content"], "")
        self.assertIsNone(row["attachment"])

    def test_pending_buyer_preview_is_redacted(self):
        self.client.force_authenticate(user=self.buyer)

        response = self.client.get(reverse("conversation-list"))
        row = next(
            item for item in self.rows(response) if item["id"] == self.pending.id
        )

        self.assertEqual(row["last_message"]["content"], "")

    def test_pending_buyer_does_not_advance_read_timestamp(self):
        self.client.force_authenticate(user=self.buyer)

        self.client.get(reverse("conversation-messages", args=[self.pending.id]))

        self.pending.refresh_from_db()
        self.assertIsNone(self.pending.buyer_last_read_at)

    def test_buyer_advances_read_timestamp_once_active(self):
        self.client.force_authenticate(user=self.buyer)

        self.client.get(reverse("conversation-messages", args=[self.active.id]))

        self.active.refresh_from_db()
        self.assertIsNotNone(self.active.buyer_last_read_at)

    def test_seller_can_still_read_the_opening_message(self):
        self.client.force_authenticate(user=self.seller)

        response = self.client.get(
            reverse("conversation-messages", args=[self.pending.id])
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(self.rows(response)[0]["content"], "Secret opening message")

    def test_after_id_returns_only_newer_messages(self):
        older = Message.objects.create(
            conversation=self.active, sender=self.buyer, content="Older"
        )
        newer = Message.objects.create(
            conversation=self.active, sender=self.seller, content="Newer"
        )
        self.client.force_authenticate(user=self.buyer)

        response = self.client.get(
            reverse("conversation-messages", args=[self.active.id]),
            {"after_id": older.id},
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual([row["id"] for row in self.rows(response)], [newer.id])

    def test_before_id_returns_only_older_messages_in_chronological_order(self):
        oldest = Message.objects.create(
            conversation=self.active, sender=self.buyer, content="Oldest"
        )
        middle = Message.objects.create(
            conversation=self.active, sender=self.seller, content="Middle"
        )
        newest = Message.objects.create(
            conversation=self.active, sender=self.buyer, content="Newest"
        )
        self.client.force_authenticate(user=self.buyer)

        response = self.client.get(
            reverse("conversation-messages", args=[self.active.id]),
            {"before_id": newest.id},
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(
            [row["id"] for row in self.rows(response)],
            [oldest.id, middle.id],
        )

    def test_message_cursors_must_be_positive_and_mutually_exclusive(self):
        self.client.force_authenticate(user=self.buyer)

        for invalid in ("not-a-number", "0", "-1"):
            response = self.client.get(
                reverse("conversation-messages", args=[self.active.id]),
                {"before_id": invalid},
            )
            self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
            self.assertIn("before_id", response.data)

        response = self.client.get(
            reverse("conversation-messages", args=[self.active.id]),
            {"after_id": 10, "before_id": 20},
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_after_id_must_be_a_positive_integer(self):
        self.client.force_authenticate(user=self.buyer)

        for invalid in ("not-a-number", "0", "-1"):
            response = self.client.get(
                reverse("conversation-messages", args=[self.active.id]),
                {"after_id": invalid},
            )
            self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
            self.assertIn("after_id", response.data)


class MessageAttachmentAccessTests(APITestCase):
    """Attachments must not be readable from the public media tree."""

    @classmethod
    def setUpClass(cls):
        cls._media_dir = tempfile.mkdtemp()
        cls._media_override = override_settings(MEDIA_ROOT=cls._media_dir)
        cls._media_override.enable()
        super().setUpClass()

    @classmethod
    def tearDownClass(cls):
        super().tearDownClass()
        cls._media_override.disable()
        shutil.rmtree(cls._media_dir, ignore_errors=True)

    @classmethod
    def setUpTestData(cls):
        cls.buyer = User.objects.create_user(
            email="attachment-buyer@test.com",
            password="password123",
            username="attachmentbuyer",
            is_buyer=True,
        )
        cls.seller = User.objects.create_user(
            email="attachment-seller@test.com",
            password="password123",
            username="attachmentseller",
            is_seller=True,
        )
        category = Category.objects.create(name="Attachments", slug="attachments")
        demand = BuyerRequest.objects.create(
            buyer=cls.buyer,
            category=category,
            title="Attachment demand",
            description="A demand used to test private attachments.",
            budget="100.00",
            quantity=1,
            location="Lagos",
            urgency="medium",
            is_public=True,
        )
        cls.active = Conversation.objects.create(
            buyer=cls.buyer,
            seller=cls.seller,
            buyer_request=demand,
            status=Conversation.Status.ACTIVE,
        )
        grant_buyer_access(cls.buyer)
        # A seller may have only one conversation per demand, so the locked
        # thread needs its own demand.
        pending_demand = BuyerRequest.objects.create(
            buyer=cls.buyer,
            category=category,
            title="Attachment pending demand",
            description="A demand used to test locked pending attachments.",
            budget="100.00",
            quantity=1,
            location="Lagos",
            urgency="medium",
            is_public=True,
        )
        cls.pending = Conversation.objects.create(
            buyer=cls.buyer,
            seller=cls.seller,
            buyer_request=pending_demand,
            status=Conversation.Status.PENDING,
        )
        cls.message = Message.objects.create(
            conversation=cls.active,
            sender=cls.seller,
            attachment=SimpleUploadedFile(
                "photo.png",
                b"fake-png-bytes",
                content_type="image/png",
            ),
        )
        cls.pending_message = Message.objects.create(
            conversation=cls.pending,
            sender=cls.seller,
            content="Locked",
            attachment=SimpleUploadedFile(
                "locked.png",
                b"locked-bytes",
                content_type="image/png",
            ),
        )

    def attachment_url(self, conversation):
        self.client.force_authenticate(user=self.buyer)
        response = self.client.get(
            reverse("conversation-messages", args=[conversation.id])
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        rows = response.data["results"] if isinstance(response.data, dict) else response.data
        return rows[0]["attachment"]

    def test_serializer_returns_a_signed_api_url_not_a_media_url(self):
        url = self.attachment_url(self.active)

        self.assertIn("/api/messages/attachments/", url)
        self.assertNotIn("/media/message_attachments/", url)
        self.assertIn("token=", url)

    def test_send_response_does_not_leak_the_public_media_url(self):
        """The POST response must use the same signed URL as GET /messages/.

        Regression: the write serializer returned the raw FileField URL, so a
        sender received a public ``/media/message_attachments/`` link even
        though the read endpoints had moved to signed API links.
        """
        self.client.force_authenticate(user=self.buyer)
        upload = SimpleUploadedFile(
            "reply.png",
            b"reply-bytes",
            content_type="image/png",
        )

        response = self.client.post(
            reverse("conversation-messages", args=[self.active.id]),
            {"content": "Here is the photo", "attachment": upload},
            format="multipart",
        )

        self.assertEqual(response.status_code, status.HTTP_201_CREATED, response.data)
        self.assertIn("/api/messages/attachments/", response.data["attachment"])
        self.assertNotIn("/media/message_attachments/", response.data["attachment"])
        self.assertIn("token=", response.data["attachment"])

    def test_signed_url_serves_the_file_without_authentication(self):
        url = self.attachment_url(self.active)
        parsed = urlparse(url)
        self.client.force_authenticate(user=None)

        response = self.client.get(parsed.path + "?" + parsed.query)

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(b"".join(response.streaming_content), b"fake-png-bytes")

    def test_missing_or_tampered_token_is_rejected(self):
        path = reverse("message-attachment", args=[self.message.id])
        self.client.force_authenticate(user=None)

        missing = self.client.get(path)
        tampered = self.client.get(path + "?token=not-a-real-token")

        self.assertEqual(missing.status_code, status.HTTP_403_FORBIDDEN)
        self.assertEqual(tampered.status_code, status.HTTP_403_FORBIDDEN)

    def test_pending_buyer_cannot_fetch_the_attachment(self):
        from .attachments import build_message_attachment_url

        path = build_message_attachment_url(self.pending_message.id, self.buyer.id)
        self.client.force_authenticate(user=None)

        response = self.client.get(path)

        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)



