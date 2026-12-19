"""Tests for the seller contact-access fee.

The ₦500 / 3-day fee itself is unchanged; only the destination changed. The
fee is now credited to the platform wallet resolved by
``marketplace.escrow.get_platform_wallet`` instead of a hardcoded recipient
email.
"""
from datetime import timedelta
from decimal import Decimal
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.urls import reverse
from django.utils import timezone
from rest_framework.test import APIClient

from marketplace.models import BuyerRequest, Category, Notification
from messaging.models import Conversation
from platform_settings.models import PlatformSetting
from transactions.models import (
    BuyerContactAccessGrant,
    SellerContactAccess,
    Transaction,
    Wallet,
)
from transactions.utils import (
    ensure_contact_access_for_relationship,
    ensure_buyer_contact_access,
    ensure_seller_contact_access,
    get_contact_access_for_relationship,
    get_buyer_contact_access_expiry,
    get_contact_fee_settings,
    get_seller_contact_access,
)

User = get_user_model()


def make_user(email, **extra):
    return User.objects.create_user(
        email=email, password="testpass123", username=email.split("@")[0], **extra
    )


class ContactFeeSettingsTests(TestCase):
    """The configured fee and duration must keep their documented defaults."""

    def test_defaults_are_500_for_3_days(self):
        settings = get_contact_fee_settings()

        self.assertEqual(settings["fee"], Decimal("500.00"))
        self.assertEqual(settings["duration_days"], 3)


class BuyerContactAccessDurationTests(TestCase):
    def setUp(self):
        self.buyer = make_user("buyer-duration@test.com", is_buyer=True)
        self.platform = make_user(
            "platform-duration@test.com", is_staff=True, is_buyer=True,
        )
        self.buyer_wallet = Wallet.objects.create(
            user=self.buyer, balance=Decimal("1000.00"),
        )
        self.platform_wallet = Wallet.objects.create(
            user=self.platform, balance=Decimal("0.00"),
        )
        PlatformSetting.objects.update_or_create(
            key="platform_wallet_user_id",
            defaults={"value": self.platform.id, "label": "Platform wallet"},
        )
        PlatformSetting.objects.update_or_create(
            key="buyer_contact_fee",
            defaults={"value": "500.00", "label": "Buyer Contact Access Fee"},
        )
        PlatformSetting.objects.update_or_create(
            key="buyer_contact_duration_days",
            defaults={"value": "3", "label": "Buyer Contact Access Duration"},
        )
        self.client = APIClient()

    def test_buyer_payment_endpoint_renews_expired_access_once(self):
        Transaction.objects.create(
            wallet=self.buyer_wallet,
            type=Transaction.Type.CONTACT_FEE_DEBIT,
            amount=Decimal("500.00"),
            status=Transaction.Status.COMPLETED,
            reference=f"BUYER_CONTACT_FEE_{self.buyer.id}_PREVIOUS",
            buyer_contact_access_expires_at=timezone.now() - timedelta(seconds=1),
        )
        self.client.force_authenticate(user=self.buyer)

        response = self.client.post(reverse("buyer-pay-contact-fee"), {}, format="json")
        repeated_response = self.client.post(
            reverse("buyer-pay-contact-fee"), {}, format="json",
        )

        self.assertEqual(response.status_code, 200, response.data)
        self.assertTrue(response.data["has_access"])
        self.assertEqual(response.data["amount_paid"], "500.00")
        self.assertEqual(repeated_response.status_code, 200, repeated_response.data)
        self.buyer_wallet.refresh_from_db()
        self.assertEqual(self.buyer_wallet.balance, Decimal("500.00"))
        self.assertEqual(
            Transaction.objects.filter(
                wallet=self.buyer_wallet,
                type=Transaction.Type.CONTACT_FEE_DEBIT,
            ).count(),
            2,
        )

    def test_duration_changes_only_affect_purchases_made_after_the_change(self):
        purchased = ensure_buyer_contact_access(self.buyer)
        purchase = Transaction.objects.get(
            wallet=self.buyer_wallet,
            type=Transaction.Type.CONTACT_FEE_DEBIT,
        )
        original_expiry = purchase.buyer_contact_access_expires_at

        self.assertTrue(purchased["has_access"])
        self.assertEqual(purchased["expires_at"], original_expiry.isoformat())
        self.assertEqual(
            get_buyer_contact_access_expiry(self.buyer),
            original_expiry,
        )

        PlatformSetting.objects.filter(
            key="buyer_contact_duration_days",
        ).update(value="30")

        later_buyer = make_user("buyer-duration-later@test.com", is_buyer=True)
        later_wallet = Wallet.objects.create(
            user=later_buyer, balance=Decimal("1000.00"),
        )
        later_purchase = ensure_buyer_contact_access(later_buyer)
        later_expiry = Transaction.objects.get(
            wallet=later_wallet,
            type=Transaction.Type.CONTACT_FEE_DEBIT,
        ).buyer_contact_access_expires_at

        self.assertEqual(later_purchase["expires_at"], later_expiry.isoformat())
        self.assertAlmostEqual(
            (later_expiry - timezone.now()).total_seconds(),
            30 * 24 * 60 * 60,
            delta=5,
        )

        PlatformSetting.objects.filter(
            key="buyer_contact_duration_days",
        ).update(value="1")

        self.assertEqual(
            get_buyer_contact_access_expiry(self.buyer),
            original_expiry,
        )
        self.assertEqual(
            get_buyer_contact_access_expiry(later_buyer),
            later_expiry,
        )

    def test_platform_buyer_gets_access_without_a_false_debit(self):
        result = ensure_buyer_contact_access(self.platform)

        self.assertTrue(result["has_access"])
        self.assertEqual(result["amount_paid"], "0.00")
        self.assertEqual(self.platform_wallet.balance, Decimal("0.00"))
        self.assertFalse(
            Transaction.objects.filter(
                wallet=self.platform_wallet,
                type__in=(
                    Transaction.Type.CONTACT_FEE_DEBIT,
                    Transaction.Type.CONTACT_FEE_CREDIT,
                ),
            ).exists()
        )

        grant = BuyerContactAccessGrant.objects.get(buyer=self.platform)
        self.assertEqual(result["expires_at"], grant.expires_at.isoformat())
        self.assertEqual(
            get_buyer_contact_access_expiry(self.platform),
            grant.expires_at,
        )

        notification = Notification.objects.get(
            recipient=self.platform,
            type=Notification.Type.CONTACT_FEE_PAID,
        )
        self.assertIn("no charge", notification.message)
        self.assertNotIn("deducted", notification.message)


class ContactFeePlatformWalletTests(TestCase):
    def setUp(self):
        self.seller = make_user("seller@test.com", is_seller=True)
        self.platform = make_user("platform@test.com", is_staff=True)

        self.seller_wallet = Wallet.objects.create(
            user=self.seller, balance=Decimal("1000.00")
        )

        PlatformSetting.objects.create(
            key="platform_wallet_user_id",
            value=self.platform.id,
            label="Platform wallet",
        )
        self.client = APIClient()

    def _platform_wallet(self):
        return Wallet.objects.get(user=self.platform)

    def _create_paid_access(self, suffix="TEST"):
        payment = Transaction.objects.create(
            wallet=self.seller_wallet,
            type=Transaction.Type.CONTACT_FEE_DEBIT,
            amount=Decimal("500.00"),
            status=Transaction.Status.COMPLETED,
            reference=f"CONTACT_FEE_{self.seller.id}_{suffix}",
        )
        return SellerContactAccess.objects.create(
            seller=self.seller,
            payment_transaction=payment,
            expires_at=timezone.now() + timedelta(days=1),
            amount_paid=Decimal("500.00"),
        )

    def _create_call_conversation(self, buyer):
        category = Category.objects.create(
            name=f"Call access {buyer.pk}",
            slug=f"call-access-{buyer.pk}",
        )
        request = BuyerRequest.objects.create(
            buyer=buyer,
            category=category,
            title="Call access test",
            budget=Decimal("1000.00"),
            quantity=1,
            location="Lagos",
            is_public=True,
        )
        return Conversation.objects.create(
            buyer=buyer,
            seller=self.seller,
            buyer_request=request,
            status=Conversation.Status.ACTIVE,
        )

    def test_fee_is_credited_to_platform_wallet(self):
        result = ensure_seller_contact_access(self.seller)

        self.assertTrue(result["has_access"])
        self.assertEqual(result["amount_paid"], "500.00")

        self.seller_wallet.refresh_from_db()
        self.assertEqual(self.seller_wallet.balance, Decimal("500.00"))
        self.assertEqual(self._platform_wallet().balance, Decimal("500.00"))

        access = SellerContactAccess.objects.get(seller=self.seller)
        self.assertEqual(access.amount_paid, Decimal("500.00"))
        days_left = (access.expires_at - timezone.now()).total_seconds() / 86400
        self.assertGreater(days_left, 2.9)
        self.assertLessEqual(days_left, 3.0)

    def test_seller_payment_endpoint_renews_expired_access_once(self):
        previous_access = self._create_paid_access("PREVIOUS")
        previous_access.expires_at = timezone.now() - timedelta(seconds=1)
        previous_access.save(update_fields=("expires_at",))
        self.client.force_authenticate(user=self.seller)

        response = self.client.post(reverse("seller-pay-contact-fee"), {}, format="json")
        repeated_response = self.client.post(
            reverse("seller-pay-contact-fee"), {}, format="json",
        )

        self.assertEqual(response.status_code, 200, response.data)
        self.assertTrue(response.data["has_access"])
        self.assertEqual(response.data["amount_paid"], "500.00")
        self.assertEqual(repeated_response.status_code, 200, repeated_response.data)
        self.seller_wallet.refresh_from_db()
        self.assertEqual(self.seller_wallet.balance, Decimal("500.00"))
        self.assertEqual(
            Transaction.objects.filter(
                wallet=self.seller_wallet,
                type=Transaction.Type.CONTACT_FEE_DEBIT,
            ).count(),
            2,
        )

    def test_call_scope_charges_buyer_even_when_seller_contact_access_is_active(self):
        buyer = make_user("call-access-buyer@test.com", is_buyer=True)
        buyer_wallet = Wallet.objects.create(user=buyer, balance=Decimal("1000.00"))
        self._create_paid_access("CALL_SCOPE")
        conversation = self._create_call_conversation(buyer)
        self.client.force_authenticate(user=buyer)
        access_url = reverse("buyer-contact-access")
        payment_url = reverse("buyer-pay-contact-fee")
        call_scope = {"conversation_id": conversation.pk, "scope": "call"}

        access = self.client.get(access_url, call_scope)

        self.assertEqual(access.status_code, 200, access.data)
        self.assertFalse(access.data["has_access"])
        self.assertEqual(access.data["fee"], "500.00")

        payment = self.client.post(payment_url, call_scope, format="json")

        self.assertEqual(payment.status_code, 200, payment.data)
        self.assertTrue(payment.data["has_access"])
        self.assertEqual(payment.data["amount_paid"], "500.00")
        buyer_wallet.refresh_from_db()
        self.assertEqual(buyer_wallet.balance, Decimal("500.00"))

    def test_call_scope_charges_seller_even_when_buyer_contact_access_is_active(self):
        buyer = make_user("call-access-seller-buyer@test.com", is_buyer=True)
        buyer_wallet = Wallet.objects.create(user=buyer, balance=Decimal("1000.00"))
        Transaction.objects.create(
            wallet=buyer_wallet,
            type=Transaction.Type.CONTACT_FEE_DEBIT,
            amount=Decimal("500.00"),
            status=Transaction.Status.COMPLETED,
            reference=f"BUYER_CONTACT_FEE_{buyer.pk}_CALL_SCOPE",
            buyer_contact_access_expires_at=timezone.now() + timedelta(days=3),
        )
        conversation = self._create_call_conversation(buyer)
        self.client.force_authenticate(user=self.seller)
        access_url = reverse("seller-contact-access")
        payment_url = reverse("seller-pay-contact-fee")
        call_scope = {"conversation_id": conversation.pk, "scope": "call"}

        access = self.client.get(access_url, call_scope)

        self.assertEqual(access.status_code, 200, access.data)
        self.assertFalse(access.data["has_access"])
        self.assertEqual(access.data["fee"], "500.00")

        payment = self.client.post(payment_url, call_scope, format="json")

        self.assertEqual(payment.status_code, 200, payment.data)
        self.assertTrue(payment.data["has_access"])
        self.assertEqual(payment.data["amount_paid"], "500.00")
        self.seller_wallet.refresh_from_db()
        self.assertEqual(self.seller_wallet.balance, Decimal("500.00"))

    def test_both_ledger_entries_are_written(self):
        ensure_seller_contact_access(self.seller)

        debit = Transaction.objects.get(
            wallet=self.seller_wallet, type=Transaction.Type.CONTACT_FEE_DEBIT
        )
        credit = Transaction.objects.get(
            wallet=self._platform_wallet(), type=Transaction.Type.CONTACT_FEE_CREDIT
        )

        self.assertEqual(debit.amount, Decimal("500.00"))
        self.assertEqual(credit.amount, Decimal("500.00"))
        self.assertTrue(debit.reference.startswith("CONTACT_FEE_"))
        self.assertTrue(credit.reference.startswith("CONTACT_FEE_RECIP_"))

    def test_platform_user_is_notified(self):
        super_admin = User.objects.create_superuser(
            email="super-admin@test.com",
            username="super-admin",
            password="testpass123",
        )
        ensure_seller_contact_access(self.seller)

        self.assertTrue(
            Notification.objects.filter(
                recipient=self.seller,
                type=Notification.Type.CONTACT_FEE_PAID,
            ).exists()
        )
        self.assertTrue(
            Notification.objects.filter(
                recipient=self.platform,
                type=Notification.Type.CONTACT_FEE_RECEIVED,
            ).exists()
        )
        for recipient in (self.platform, super_admin):
            transaction_notifications = Notification.objects.filter(
                recipient=recipient,
                type=Notification.Type.TRANSACTION_ACTIVITY,
            )
            self.assertEqual(transaction_notifications.count(), 2)
            self.assertTrue(
                transaction_notifications.filter(message__contains="500.00").exists()
            )

    def test_existing_seller_access_does_not_debit_again(self):
        self._create_paid_access("EXISTING")

        result = ensure_seller_contact_access(self.seller)

        self.assertTrue(result["has_access"])
        self.assertEqual(
            Transaction.objects.filter(
                wallet=self.seller_wallet,
                type=Transaction.Type.CONTACT_FEE_DEBIT,
            ).count(),
            1,
        )

    def test_active_access_is_not_charged_twice(self):
        ensure_seller_contact_access(self.seller)
        result = ensure_seller_contact_access(self.seller)

        self.assertTrue(result["has_access"])
        self.seller_wallet.refresh_from_db()
        self.assertEqual(self.seller_wallet.balance, Decimal("500.00"))
        self.assertEqual(
            SellerContactAccess.objects.filter(seller=self.seller).count(), 1
        )

    def test_access_bought_while_waiting_for_the_lock_is_not_charged_again(self):
        """A concurrent buyer must be re-checked after the wallet is locked.

        Regression: the active-access check used to run before ``atomic()``.
        Two requests could both see no access, then the second one charged the
        fee again after waiting for the first request's wallet lock.
        """
        real_select_for_update = Wallet.objects.select_for_update

        def competing_request(*args, **kwargs):
            # Simulate the winning request committing its purchase while this
            # request is waiting to acquire the wallet lock.
            self._create_paid_access("COMPETING")
            return real_select_for_update(*args, **kwargs)

        with patch.object(
            Wallet.objects, "select_for_update", side_effect=competing_request,
        ):
            result = ensure_seller_contact_access(self.seller)

        self.assertTrue(result["has_access"])
        self.seller_wallet.refresh_from_db()
        self.assertEqual(self.seller_wallet.balance, Decimal("1000.00"))
        self.assertEqual(
            SellerContactAccess.objects.filter(seller=self.seller).count(), 1
        )
        self.assertEqual(
            Transaction.objects.filter(
                wallet=self.seller_wallet,
                type=Transaction.Type.CONTACT_FEE_DEBIT,
            ).count(),
            1,
        )

    def test_insufficient_balance_creates_nothing(self):
        Wallet.objects.filter(pk=self.seller_wallet.pk).update(balance=Decimal("100.00"))

        result = ensure_seller_contact_access(self.seller)

        self.assertFalse(result["has_access"])
        self.assertIn("Insufficient balance", result["error"])
        self.assertFalse(SellerContactAccess.objects.filter(seller=self.seller).exists())
        self.assertFalse(Transaction.objects.filter(wallet=self.seller_wallet).exists())

    def test_missing_platform_wallet_blocks_the_charge(self):
        PlatformSetting.objects.filter(key="platform_wallet_user_id").delete()

        result = ensure_seller_contact_access(self.seller)

        self.assertFalse(result["has_access"])
        self.assertIn("Platform wallet is not configured", result["error"])
        self.seller_wallet.refresh_from_db()
        self.assertEqual(self.seller_wallet.balance, Decimal("1000.00"))
        self.assertFalse(SellerContactAccess.objects.filter(seller=self.seller).exists())

    def test_default_contact_fee_recipient_is_used_as_platform_wallet_fallback(self):
        PlatformSetting.objects.filter(key="platform_wallet_user_id").delete()
        recipient = make_user("aaronicks@gmail.com")
        recipient_wallet = Wallet.objects.create(
            user=recipient, balance=Decimal("0.00"),
        )

        result = ensure_seller_contact_access(self.seller)

        self.assertTrue(result["has_access"])
        self.seller_wallet.refresh_from_db()
        recipient_wallet.refresh_from_db()
        self.assertEqual(self.seller_wallet.balance, Decimal("500.00"))
        self.assertEqual(recipient_wallet.balance, Decimal("500.00"))

    def test_platform_owned_seller_is_not_charged_against_itself(self):
        self.seller.is_staff = True
        self.seller.save(update_fields=("is_staff",))
        PlatformSetting.objects.filter(key="platform_wallet_user_id").update(
            value=self.seller.id
        )

        result = ensure_seller_contact_access(self.seller)

        self.assertTrue(result["has_access"])
        self.seller_wallet.refresh_from_db()
        self.assertEqual(self.seller_wallet.balance, Decimal("1000.00"))
        self.assertFalse(Transaction.objects.filter(wallet=self.seller_wallet).exists())
        self.assertTrue(SellerContactAccess.objects.filter(seller=self.seller).exists())


class ContactRelationshipAccessTests(TestCase):
    def setUp(self):
        self.buyer = make_user("relationship-buyer@test.com", is_buyer=True)
        self.seller = make_user("relationship-seller@test.com", is_seller=True)
        self.buyer_wallet = Wallet.objects.create(user=self.buyer)
        self.seller_wallet = Wallet.objects.create(user=self.seller)

    def test_buyer_access_requires_completed_referenced_non_invalidated_fee(self):
        payment = Transaction.objects.create(
            wallet=self.buyer_wallet,
            type=Transaction.Type.CONTACT_FEE_DEBIT,
            amount=Decimal("500.00"),
            status=Transaction.Status.PENDING,
            reference=f"BUYER_CONTACT_FEE_{self.buyer.id}_TEST",
            buyer_contact_access_expires_at=timezone.now() + timedelta(hours=72),
        )
        self.assertIsNone(get_buyer_contact_access_expiry(self.buyer))

        payment.status = Transaction.Status.FAILED
        payment.save(update_fields=("status",))
        self.assertIsNone(get_buyer_contact_access_expiry(self.buyer))

        payment.status = Transaction.Status.COMPLETED
        payment.reference = f"NOT_A_CONTACT_FEE_{self.buyer.id}"
        payment.save(update_fields=("status", "reference"))
        self.assertIsNone(get_buyer_contact_access_expiry(self.buyer))

        payment.reference = f"BUYER_CONTACT_FEE_{self.buyer.id + 1}_TEST"
        payment.save(update_fields=("reference",))
        self.assertIsNone(get_buyer_contact_access_expiry(self.buyer))

        payment.reference = f"BUYER_CONTACT_FEE_{self.buyer.id}_TEST"
        payment.save(update_fields=("reference",))
        self.assertIsNotNone(get_buyer_contact_access_expiry(self.buyer))

        payment.contact_access_invalidated_at = timezone.now()
        payment.save(update_fields=("contact_access_invalidated_at",))
        self.assertIsNone(get_buyer_contact_access_expiry(self.buyer))

    def test_seller_access_requires_a_matching_valid_fee_ledger_row(self):
        payment = Transaction.objects.create(
            wallet=self.seller_wallet,
            type=Transaction.Type.CONTACT_FEE_DEBIT,
            amount=Decimal("500.00"),
            status=Transaction.Status.COMPLETED,
            reference=f"CONTACT_FEE_{self.seller.id}_TEST",
        )
        access = SellerContactAccess.objects.create(
            seller=self.seller,
            payment_transaction=payment,
            amount_paid=Decimal("500.00"),
            expires_at=timezone.now() + timedelta(hours=72),
        )

        self.assertEqual(get_seller_contact_access(self.seller), access)

        payment.status = Transaction.Status.FAILED
        payment.save(update_fields=("status",))
        self.assertIsNone(get_seller_contact_access(self.seller))

    def test_one_participant_access_covers_the_relationship(self):
        buyer_payment = Transaction.objects.create(
            wallet=self.buyer_wallet,
            type=Transaction.Type.CONTACT_FEE_DEBIT,
            amount=Decimal("500.00"),
            status=Transaction.Status.COMPLETED,
            reference=f"BUYER_CONTACT_FEE_{self.buyer.id}_TEST",
            buyer_contact_access_expires_at=timezone.now() + timedelta(hours=72),
        )

        access = get_contact_access_for_relationship(self.buyer, self.seller)

        self.assertTrue(access["has_access"])
        self.assertEqual(access["paid_by"], "buyer")
        self.assertGreater(access["expires_at"], timezone.now())

        buyer_payment.buyer_contact_access_expires_at = timezone.now() - timedelta(seconds=1)
        buyer_payment.save(update_fields=("buyer_contact_access_expires_at",))
        seller_payment = Transaction.objects.create(
            wallet=self.seller_wallet,
            type=Transaction.Type.CONTACT_FEE_DEBIT,
            amount=Decimal("500.00"),
            status=Transaction.Status.COMPLETED,
            reference=f"CONTACT_FEE_{self.seller.id}_TEST",
        )
        SellerContactAccess.objects.create(
            seller=self.seller,
            payment_transaction=seller_payment,
            amount_paid=Decimal("500.00"),
            expires_at=timezone.now() + timedelta(hours=72),
        )

        access = get_contact_access_for_relationship(self.buyer, self.seller)

        self.assertTrue(access["has_access"])
        self.assertEqual(access["paid_by"], "seller")

    def test_relationship_payment_rechecks_access_after_locking_both_participants(self):
        Wallet.objects.filter(pk=self.buyer_wallet.pk).update(balance=Decimal("1000.00"))
        Wallet.objects.filter(pk=self.seller_wallet.pk).update(balance=Decimal("1000.00"))
        platform = make_user("relationship-platform@test.com", is_staff=True)
        Wallet.objects.create(user=platform)
        PlatformSetting.objects.create(
            key="platform_wallet_user_id",
            value=platform.pk,
            label="Platform wallet",
        )
        select_for_update = User.objects.select_for_update

        def seller_pays_while_buyer_waits(*args, **kwargs):
            ensure_seller_contact_access(self.seller)
            return select_for_update(*args, **kwargs)

        with patch.object(
            User.objects,
            "select_for_update",
            side_effect=seller_pays_while_buyer_waits,
        ):
            result = ensure_contact_access_for_relationship(
                self.buyer,
                self.seller,
                self.buyer,
            )

        self.assertTrue(result["has_access"])
        self.assertEqual(result["paid_by"], "seller")
        self.buyer_wallet.refresh_from_db()
        self.seller_wallet.refresh_from_db()
        self.assertEqual(self.buyer_wallet.balance, Decimal("1000.00"))
        self.assertEqual(self.seller_wallet.balance, Decimal("500.00"))
        self.assertEqual(SellerContactAccess.objects.filter(seller=self.seller).count(), 1)
        self.assertFalse(
            Transaction.objects.filter(
                wallet=self.buyer_wallet,
                type=Transaction.Type.CONTACT_FEE_DEBIT,
            ).exists()
        )
