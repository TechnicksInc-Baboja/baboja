from datetime import timedelta
from decimal import Decimal
from io import StringIO

from django.contrib.auth import get_user_model
from django.core.management import call_command
from django.test import TestCase
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APIClient

from accounts.models import AuditLog
from marketplace.models import (
    BuyerRequest,
    Category,
    Escrow,
    EscrowStatus,
    Notification,
    Offer,
    Order,
    OrderStatus,
)
from marketplace.nonpayment import (
    record_buyer_nonpayment_strike,
    reset_buyer_nonpayment_strikes,
    restore_expired_nonpayment_suspensions,
    restore_nonpayment_suspension_if_expired,
)
from transactions.models import Wallet

User = get_user_model()


class NonpaymentPolicyTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.buyer = User.objects.create_user(
            email="nonpayment-buyer@test.com",
            username="nonpayment-buyer",
            password="testpass123",
            is_buyer=True,
        )
        cls.seller = User.objects.create_user(
            email="nonpayment-seller@test.com",
            username="nonpayment-seller",
            password="testpass123",
            is_seller=True,
        )
        cls.category = Category.objects.create(
            name="Nonpayment category", slug="nonpayment-category"
        )
        cls.demand = BuyerRequest.objects.create(
            buyer=cls.buyer,
            category=cls.category,
            title="Nonpayment test demand",
            budget=Decimal("90.00"),
        )

    def make_escrow(self, escrow_status=EscrowStatus.PENDING, **extra):
        offer = Offer.objects.create(
            buyer_request=self.demand,
            seller=self.seller,
            offered_price=Decimal("90.00"),
            message="Test offer",
            delivery_days=3,
            status=Offer.Status.REJECTED,
            **extra.pop("offer_fields", {}),
        )
        order = Order.objects.create(
            buyer=self.buyer,
            seller=self.seller,
            offer=offer,
            buyer_request=self.demand,
            total_amount=Decimal("90.00"),
            status=OrderStatus.PENDING_PAYMENT,
        )
        return Escrow.objects.create(
            order=order,
            amount=Decimal("90.00"),
            status=escrow_status,
            **extra,
        )

    def expire_timestamp(self, escrow, hours=72):
        old = timezone.now() - timedelta(hours=hours)
        Escrow.objects.filter(pk=escrow.pk).update(updated_at=old)
        escrow.refresh_from_db()

    def test_strike_is_idempotent_per_escrow(self):
        escrow = self.make_escrow()

        self.assertTrue(record_buyer_nonpayment_strike(escrow, "buyer_not_verified"))
        self.assertFalse(record_buyer_nonpayment_strike(escrow, "buyer_not_verified"))

        self.buyer.refresh_from_db()
        escrow.refresh_from_db()
        self.assertEqual(self.buyer.buyer_nonpayment_strikes, 1)
        self.assertEqual(escrow.nonpayment_strike_reason, "buyer_not_verified")
        self.assertIsNotNone(escrow.nonpayment_strike_at)
        self.assertEqual(
            AuditLog.objects.filter(action="buyer_nonpayment_strike").count(), 1
        )

    def test_five_strikes_suspend_for_48_hours_without_extending(self):
        escrows = [self.make_escrow() for _ in range(6)]
        for escrow in escrows[:5]:
            record_buyer_nonpayment_strike(escrow, "buyer_not_verified")

        self.buyer.refresh_from_db()
        self.assertEqual(self.buyer.buyer_nonpayment_strikes, 5)
        self.assertEqual(self.buyer.account_status, User.AccountStatus.SUSPENDED)
        self.assertEqual(self.buyer.suspension_source, User.SuspensionSource.NONPAYMENT)
        self.assertTrue(self.buyer.is_active)
        deadline = self.buyer.suspended_until
        self.assertGreater(deadline, timezone.now() + timedelta(hours=47))
        self.assertLessEqual(deadline, timezone.now() + timedelta(hours=48))
        self.assertTrue(Notification.objects.filter(
            recipient=self.buyer,
            type=Notification.Type.ACCOUNT_SUSPENDED,
        ).exists())

        record_buyer_nonpayment_strike(escrows[5], "buyer_not_verified")
        self.buyer.refresh_from_db()
        self.assertEqual(self.buyer.buyer_nonpayment_strikes, 6)
        self.assertEqual(self.buyer.suspended_until, deadline)

    def test_successful_funding_reset_clears_consecutive_strikes(self):
        self.buyer.buyer_nonpayment_strikes = 4
        self.buyer.save(update_fields=("buyer_nonpayment_strikes",))

        self.assertTrue(reset_buyer_nonpayment_strikes(self.buyer.pk))
        self.assertFalse(reset_buyer_nonpayment_strikes(self.buyer.pk))
        self.buyer.refresh_from_db()
        self.assertEqual(self.buyer.buyer_nonpayment_strikes, 0)

    def test_admin_suspension_is_not_replaced_or_extended_by_strikes(self):
        self.buyer.account_status = User.AccountStatus.SUSPENDED
        self.buyer.is_active = False
        self.buyer.suspension_source = ""
        self.buyer.suspended_until = None
        self.buyer.save(update_fields=(
            "account_status", "is_active", "suspension_source", "suspended_until",
        ))

        for _ in range(5):
            record_buyer_nonpayment_strike(self.make_escrow(), "buyer_not_verified")

        self.buyer.refresh_from_db()
        self.assertEqual(self.buyer.buyer_nonpayment_strikes, 5)
        self.assertEqual(self.buyer.account_status, User.AccountStatus.SUSPENDED)
        self.assertEqual(self.buyer.suspension_source, "")
        self.assertIsNone(self.buyer.suspended_until)
        self.assertFalse(self.buyer.is_active)

    def test_expired_timed_suspension_restores_without_resetting_strikes(self):
        self.buyer.account_status = User.AccountStatus.SUSPENDED
        self.buyer.suspension_source = User.SuspensionSource.NONPAYMENT
        self.buyer.suspended_until = timezone.now() - timedelta(minutes=1)
        self.buyer.buyer_nonpayment_strikes = 5
        self.buyer.save(update_fields=(
            "account_status", "suspension_source", "suspended_until",
            "buyer_nonpayment_strikes",
        ))

        self.assertTrue(restore_nonpayment_suspension_if_expired(self.buyer))
        self.assertFalse(restore_nonpayment_suspension_if_expired(self.buyer))
        self.buyer.refresh_from_db()
        self.assertEqual(self.buyer.account_status, User.AccountStatus.ACTIVE)
        self.assertEqual(self.buyer.suspension_source, "")
        self.assertIsNone(self.buyer.suspended_until)
        self.assertEqual(self.buyer.buyer_nonpayment_strikes, 5)
        self.assertTrue(AuditLog.objects.filter(
            action="nonpayment_suspension_restored",
            target_user=self.buyer,
        ).exists())

    def test_future_and_indefinite_suspensions_do_not_restore(self):
        self.buyer.account_status = User.AccountStatus.SUSPENDED
        self.buyer.suspension_source = User.SuspensionSource.NONPAYMENT
        self.buyer.suspended_until = timezone.now() + timedelta(hours=1)
        self.buyer.save(update_fields=(
            "account_status", "suspension_source", "suspended_until",
        ))
        self.assertFalse(restore_nonpayment_suspension_if_expired(self.buyer))

        admin_suspended = User.objects.create_user(
            email="indefinite@test.com", username="indefinite", password="x",
            is_buyer=True, account_status=User.AccountStatus.SUSPENDED,
            is_active=False, suspended_until=timezone.now() - timedelta(days=1),
        )
        self.assertFalse(restore_nonpayment_suspension_if_expired(admin_suspended))
        self.assertEqual(restore_expired_nonpayment_suspensions(), 0)

    def test_scheduled_restoration_only_restores_expired_timed_suspensions(self):
        self.buyer.account_status = User.AccountStatus.SUSPENDED
        self.buyer.suspension_source = User.SuspensionSource.NONPAYMENT
        self.buyer.suspended_until = timezone.now() - timedelta(minutes=5)
        self.buyer.save(update_fields=(
            "account_status", "suspension_source", "suspended_until",
        ))
        future = User.objects.create_user(
            email="future@test.com", username="future", password="x",
            is_buyer=True, account_status=User.AccountStatus.SUSPENDED,
            suspension_source=User.SuspensionSource.NONPAYMENT,
            suspended_until=timezone.now() + timedelta(hours=1),
        )
        indefinite = User.objects.create_user(
            email="admin-held@test.com", username="admin-held", password="x",
            is_buyer=True, account_status=User.AccountStatus.SUSPENDED,
            is_active=False, suspended_until=timezone.now() - timedelta(days=1),
        )

        self.assertEqual(restore_expired_nonpayment_suspensions(), 1)
        self.buyer.refresh_from_db()
        future.refresh_from_db()
        indefinite.refresh_from_db()
        self.assertEqual(self.buyer.account_status, User.AccountStatus.ACTIVE)
        self.assertEqual(future.account_status, User.AccountStatus.SUSPENDED)
        self.assertEqual(indefinite.account_status, User.AccountStatus.SUSPENDED)

    def test_expiry_classifies_buyer_and_seller_fault_and_skips_funded(self):
        buyer_fault = self.make_escrow(EscrowStatus.PENDING)
        seller_fault = self.make_escrow(
            EscrowStatus.VERIFICATION_PENDING,
            buyer_verified_at=timezone.now(),
        )
        unfunded = self.make_escrow(EscrowStatus.VERIFIED)
        recent = self.make_escrow(EscrowStatus.PENDING)
        funded = self.make_escrow(EscrowStatus.FUNDED)
        for escrow in (buyer_fault, seller_fault, unfunded, funded):
            self.expire_timestamp(escrow)

        output = StringIO()
        call_command("expire_verifications", hours=48, funding_hours=48, stdout=output)

        for escrow in (buyer_fault, seller_fault, unfunded):
            escrow.refresh_from_db()
            escrow.order.refresh_from_db()
            self.assertEqual(escrow.status, EscrowStatus.CANCELLED)
            self.assertEqual(escrow.order.status, OrderStatus.CANCELLED)
        buyer_fault.refresh_from_db()
        unfunded.refresh_from_db()
        self.assertEqual(buyer_fault.nonpayment_strike_reason, "buyer_not_verified")
        self.assertEqual(unfunded.nonpayment_strike_reason, "verified_not_funded")
        seller_fault.refresh_from_db()
        self.assertIsNone(seller_fault.nonpayment_strike_at)
        recent.refresh_from_db()
        funded.refresh_from_db()
        self.assertEqual(recent.status, EscrowStatus.PENDING)
        self.assertEqual(funded.status, EscrowStatus.FUNDED)
        self.buyer.refresh_from_db()
        self.assertEqual(self.buyer.buyer_nonpayment_strikes, 2)
        self.assertIn("recorded 2 buyer nonpayment strike", output.getvalue())
        self.assertTrue(Notification.objects.filter(
            recipient=self.buyer,
            type=Notification.Type.VERIFICATION_EXPIRED,
            message__contains=self.demand.title,
        ).exists())


class NonpaymentEscrowAPITests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.buyer = User.objects.create_user(
            email="nonpayment-api-buyer@test.com",
            username="nonpayment-api-buyer",
            password="testpass123",
            is_buyer=True,
        )
        cls.seller = User.objects.create_user(
            email="nonpayment-api-seller@test.com",
            username="nonpayment-api-seller",
            password="testpass123",
            is_seller=True,
        )
        cls.category = Category.objects.create(
            name="Nonpayment API category", slug="nonpayment-api-category"
        )
        cls.demand = BuyerRequest.objects.create(
            buyer=cls.buyer,
            category=cls.category,
            title="Nonpayment API demand",
            budget=Decimal("90.00"),
        )

    def make_order_and_escrow(self, escrow_status):
        offer = Offer.objects.create(
            buyer_request=self.demand,
            seller=self.seller,
            offered_price=Decimal("90.00"),
            message="Test offer",
            delivery_days=3,
            status=Offer.Status.ACCEPTED,
        )
        order = Order.objects.create(
            buyer=self.buyer,
            seller=self.seller,
            offer=offer,
            buyer_request=self.demand,
            total_amount=Decimal("90.00"),
            status=OrderStatus.PENDING_PAYMENT,
        )
        escrow = Escrow.objects.create(
            order=order, amount=Decimal("90.00"), status=escrow_status
        )
        return order, escrow

    def buyer_client(self):
        client = APIClient()
        client.force_authenticate(user=self.buyer)
        return client

    def test_buyer_cancellation_records_one_strike(self):
        order, escrow = self.make_order_and_escrow(EscrowStatus.PENDING)

        response = self.buyer_client().post(f"/api/orders/{order.id}/cancel-escrow/")

        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)
        escrow.refresh_from_db()
        self.buyer.refresh_from_db()
        self.assertEqual(escrow.status, EscrowStatus.CANCELLED)
        self.assertEqual(escrow.nonpayment_strike_reason, "buyer_cancelled_before_verification")
        self.assertEqual(self.buyer.buyer_nonpayment_strikes, 1)

    def test_failed_funding_does_not_reset_strikes(self):
        self.buyer.buyer_nonpayment_strikes = 3
        self.buyer.save(update_fields=("buyer_nonpayment_strikes",))
        order, escrow = self.make_order_and_escrow(EscrowStatus.VERIFIED)
        wallet, _ = Wallet.objects.get_or_create(user=self.buyer)
        wallet.balance = Decimal("10.00")
        wallet.save(update_fields=("balance", "updated_at"))

        response = self.buyer_client().post(f"/api/orders/{order.id}/fund-escrow/")

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.buyer.refresh_from_db()
        escrow.refresh_from_db()
        self.assertEqual(self.buyer.buyer_nonpayment_strikes, 3)
        self.assertEqual(escrow.status, EscrowStatus.VERIFIED)

    def test_successful_funding_resets_strikes_atomically(self):
        self.buyer.buyer_nonpayment_strikes = 4
        self.buyer.save(update_fields=("buyer_nonpayment_strikes",))
        order, escrow = self.make_order_and_escrow(EscrowStatus.VERIFIED)
        wallet, _ = Wallet.objects.get_or_create(user=self.buyer)
        wallet.balance = Decimal("100.00")
        wallet.save(update_fields=("balance", "updated_at"))

        response = self.buyer_client().post(f"/api/orders/{order.id}/fund-escrow/")

        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)
        self.buyer.refresh_from_db()
        escrow.refresh_from_db()
        wallet.refresh_from_db()
        self.assertEqual(self.buyer.buyer_nonpayment_strikes, 0)
        self.assertEqual(escrow.status, EscrowStatus.FUNDED)
        self.assertEqual(wallet.balance, Decimal("10.00"))
