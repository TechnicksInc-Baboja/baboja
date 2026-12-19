"""Buyer contact access: ₦500 / 3 days before negotiating or messaging sellers.

Buyers pay the same platform fee sellers already pay, but the gate lives on
the buyer side: starting a negotiation (conversation with the seller behind an
offer) and replying in a thread both require an active paid window. Reading
chats stays free. Access is derived from the wallet ledger, so no extra table
is needed.
"""
from datetime import timedelta
from decimal import Decimal

from django.contrib.auth import get_user_model
from django.urls import reverse
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APITestCase

from marketplace.models import BuyerRequest, Category, Notification, Offer
from platform_settings.models import PlatformSetting
from transactions.models import (
    BuyerContactAccessGrant,
    SellerContactAccess,
    Transaction,
    Wallet,
)

from .models import Conversation, Message

User = get_user_model()


class BuyerContactAccessTests(APITestCase):
    @classmethod
    def setUpTestData(cls):
        cls.buyer = User.objects.create_user(
            email="neg-buyer@test.com", password="password123",
            username="negbuyer", is_buyer=True,
        )
        cls.seller = User.objects.create_user(
            email="neg-seller@test.com", password="password123",
            username="negseller", is_seller=True,
        )
        cls.platform = User.objects.create_user(
            email="neg-platform@test.com", password="password123",
            username="negplatform", is_staff=True,
        )
        PlatformSetting.objects.create(
            key="platform_wallet_user_id", value=str(cls.platform.id),
            label="Platform wallet",
        )
        category = Category.objects.create(name="Neg", slug="neg")
        cls.demand = BuyerRequest.objects.create(
            buyer=cls.buyer, category=category, title="Toyota Camry Needed",
            description="A demand used to test buyer negotiation access.",
            budget="1000000.00", quantity=1, location="Lagos",
            urgency="medium", is_public=True,
        )
        cls.offer = Offer.objects.create(
            buyer_request=cls.demand, seller=cls.seller,
            offered_price="900000.00", message="Red color", delivery_days=1,
        )
        cls.buyer_wallet = Wallet.objects.create(user=cls.buyer, balance=Decimal("1000.00"))

    def post_conversation(self):
        self.client.force_authenticate(user=self.buyer)
        return self.client.post(
            reverse("conversation-create"),
            {"buyer_request": self.demand.id, "offer_id": self.offer.id},
            format="json",
        )

    def post_message(self, conversation, text="Is ₦870,000 possible?"):
        self.client.force_authenticate(user=self.buyer)
        return self.client.post(
            reverse("conversation-messages", args=[conversation.id]),
            {"content": text},
            format="json",
        )

    def platform_balance(self):
        return Wallet.objects.get(user=self.platform).balance

    def test_buyer_negotiation_charges_500_and_opens_the_thread(self):
        response = self.post_conversation()

        self.assertEqual(response.status_code, status.HTTP_201_CREATED, response.data)
        self.assertEqual(response.data["status"], Conversation.Status.ACTIVE)
        self.assertEqual(response.data["seller_id"], self.seller.id)

        self.buyer_wallet.refresh_from_db()
        self.assertEqual(self.buyer_wallet.balance, Decimal("500.00"))
        self.assertEqual(self.platform_balance(), Decimal("500.00"))

        debit = Transaction.objects.get(
            wallet=self.buyer_wallet,
            type=Transaction.Type.CONTACT_FEE_DEBIT,
        )
        self.assertEqual(debit.amount, Decimal("500.00"))
        self.assertTrue(
            Notification.objects.filter(
                recipient=self.buyer, type=Notification.Type.CONTACT_FEE_PAID
            ).exists()
        )

    def test_seller_payment_covers_buyer_negotiation_without_a_second_charge(self):
        seller_wallet = Wallet.objects.create(user=self.seller)
        payment = Transaction.objects.create(
            wallet=seller_wallet,
            type=Transaction.Type.CONTACT_FEE_DEBIT,
            amount=Decimal("500.00"),
            status=Transaction.Status.COMPLETED,
            reference=f"CONTACT_FEE_{self.seller.id}_NEGOTIATION",
        )
        SellerContactAccess.objects.create(
            seller=self.seller,
            payment_transaction=payment,
            amount_paid=Decimal("500.00"),
            expires_at=timezone.now() + timedelta(days=3),
        )

        response = self.post_conversation()

        self.assertEqual(response.status_code, status.HTTP_201_CREATED, response.data)
        self.buyer_wallet.refresh_from_db()
        self.assertEqual(self.buyer_wallet.balance, Decimal("1000.00"))
        self.assertFalse(
            Transaction.objects.filter(
                wallet=self.buyer_wallet,
                type=Transaction.Type.CONTACT_FEE_DEBIT,
            ).exists()
        )

    def test_negotiation_within_the_window_is_not_charged_twice(self):
        self.assertEqual(self.post_conversation().status_code, status.HTTP_201_CREATED)

        other_seller = User.objects.create_user(
            email="neg-seller-2@test.com", password="password123",
            username="negseller2", is_seller=True,
        )
        second_offer = Offer.objects.create(
            buyer_request=self.demand, seller=other_seller,
            offered_price="880000.00", message="Blue color", delivery_days=2,
        )
        self.client.force_authenticate(user=self.buyer)
        response = self.client.post(
            reverse("conversation-create"),
            {"buyer_request": self.demand.id, "offer_id": second_offer.id},
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_201_CREATED, response.data)
        self.buyer_wallet.refresh_from_db()
        self.assertEqual(self.buyer_wallet.balance, Decimal("500.00"))
        self.assertEqual(
            Transaction.objects.filter(
                wallet=self.buyer_wallet, type=Transaction.Type.CONTACT_FEE_DEBIT
            ).count(),
            1,
        )

    def test_negotiation_with_insufficient_balance_is_rejected(self):
        self.buyer_wallet.balance = Decimal("100.00")
        self.buyer_wallet.save(update_fields=("balance",))

        response = self.post_conversation()

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("Insufficient balance", str(response.data["wallet"]))
        self.assertFalse(Conversation.objects.exists())
        self.buyer_wallet.refresh_from_db()
        self.assertEqual(self.buyer_wallet.balance, Decimal("100.00"))

    def test_buyer_requires_the_offer_id(self):
        self.client.force_authenticate(user=self.buyer)
        response = self.client.post(
            reverse("conversation-create"),
            {"buyer_request": self.demand.id},
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("offer_id", response.data)

    def test_buyer_cannot_negotiate_on_a_non_pending_offer(self):
        self.offer.status = Offer.Status.REJECTED
        self.offer.save(update_fields=("status",))

        response = self.post_conversation()

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("offer_id", response.data)

    def test_replying_requires_paid_access(self):
        conversation = Conversation.objects.create(
            buyer=self.buyer, seller=self.seller,
            buyer_request=self.demand, status=Conversation.Status.ACTIVE,
        )
        Message.objects.create(
            conversation=conversation, sender=self.seller, content="I have it here.",
        )

        blocked = self.post_message(conversation)
        self.assertEqual(blocked.status_code, status.HTTP_403_FORBIDDEN)
        self.assertEqual(blocked.data["code"], "contact_access_expired")

        paid = self.pay_contact_fee()
        self.assertEqual(paid, status.HTTP_200_OK)

        allowed = self.post_message(conversation)
        self.assertEqual(allowed.status_code, status.HTTP_201_CREATED, allowed.data)

    def pay_contact_fee(self):
        """Pay the fee through the public pay endpoint."""
        self.client.force_authenticate(user=self.buyer)
        return self.client.post(reverse("buyer-pay-contact-fee"), format="json").status_code

    def test_contact_access_endpoint_reports_the_window(self):
        self.client.force_authenticate(user=self.buyer)
        before = self.client.get(reverse("buyer-contact-access")).data
        self.assertFalse(before["has_access"])
        self.assertEqual(before["fee"], "500.00")
        self.assertEqual(before["duration_days"], 3)

        self.client.post(reverse("buyer-pay-contact-fee"), format="json")
        after = self.client.get(reverse("buyer-contact-access")).data
        self.assertTrue(after["has_access"])
        expiry = after["expires_at"]
        self.assertIsNotNone(expiry)

    def test_expired_window_requires_payment_again(self):
        self.client.force_authenticate(user=self.buyer)
        self.client.post(reverse("buyer-pay-contact-fee"), format="json")
        debit = Transaction.objects.get(
            wallet=self.buyer_wallet, type=Transaction.Type.CONTACT_FEE_DEBIT
        )
        # Backdate the purchase beyond the 3-day window.
        Transaction.objects.filter(pk=debit.pk).update(
            created_at=timezone.now() - timedelta(days=4),
            buyer_contact_access_expires_at=timezone.now() - timedelta(days=1),
        )

        self.assertFalse(
            self.client.get(reverse("buyer-contact-access")).data["has_access"]
        )
        conversation = Conversation.objects.create(
            buyer=self.buyer, seller=self.seller,
            buyer_request=self.demand, status=Conversation.Status.ACTIVE,
        )
        self.assertEqual(
            self.post_message(conversation).status_code, status.HTTP_403_FORBIDDEN
        )

    def test_active_contact_grant_allows_messaging_without_charging(self):
        conversation = Conversation.objects.create(
            buyer=self.buyer, seller=self.seller,
            buyer_request=self.demand, status=Conversation.Status.ACTIVE,
        )
        BuyerContactAccessGrant.objects.create(
            buyer=self.buyer,
            expires_at=timezone.now() + timedelta(days=1),
        )

        self.client.force_authenticate(user=self.buyer)
        access = self.client.get(reverse("buyer-contact-access"))
        response = self.post_message(conversation)

        self.assertTrue(access.data["has_access"])
        self.assertEqual(response.status_code, status.HTTP_201_CREATED, response.data)
        self.buyer_wallet.refresh_from_db()
        self.assertEqual(self.buyer_wallet.balance, Decimal("1000.00"))
        self.assertFalse(
            Transaction.objects.filter(
                wallet=self.buyer_wallet,
                type=Transaction.Type.CONTACT_FEE_DEBIT,
            ).exists()
        )

    def test_expired_contact_grant_does_not_allow_messaging(self):
        conversation = Conversation.objects.create(
            buyer=self.buyer, seller=self.seller,
            buyer_request=self.demand, status=Conversation.Status.ACTIVE,
        )
        BuyerContactAccessGrant.objects.create(
            buyer=self.buyer,
            expires_at=timezone.now() - timedelta(days=1),
        )

        self.client.force_authenticate(user=self.buyer)
        access = self.client.get(reverse("buyer-contact-access"))
        response = self.post_message(conversation)

        self.assertFalse(access.data["has_access"])
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)
        self.assertEqual(response.data["code"], "contact_access_expired")
        self.buyer_wallet.refresh_from_db()
        self.assertEqual(self.buyer_wallet.balance, Decimal("1000.00"))

    def test_conversation_list_can_be_filtered_by_buyer_request(self):
        self.assertEqual(self.post_conversation().status_code, status.HTTP_201_CREATED)
        other_request = BuyerRequest.objects.create(
            buyer=self.buyer, category=self.demand.category,
            title="Standing desk", description="Another demand.",
            budget="50000.00", quantity=1, location="Lagos",
            urgency="low", is_public=True,
        )
        Conversation.objects.create(
            buyer=self.buyer, seller=self.seller,
            buyer_request=other_request, status=Conversation.Status.ACTIVE,
        )

        response = self.client.get(
            reverse("conversation-list"),
            {"buyer_request": self.demand.id},
        )

        rows = response.data["results"] if isinstance(response.data, dict) else response.data
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]["buyer_request"], self.demand.id)
