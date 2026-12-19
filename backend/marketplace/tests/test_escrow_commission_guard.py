"""Commission must never silently become zero.

A missing platform wallet used to make ``_credit_seller_share`` book a zero
fee, paying the seller 100% with only a server log line. These tests pin the
new contract: a due commission requires a resolvable platform wallet, and an
impossible commission setting blocks settlement instead of minting money.
"""
from decimal import Decimal

from django.contrib.auth import get_user_model
from django.urls import reverse
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APITestCase

from marketplace.models import (
    BuyerRequest,
    Category,
    Escrow,
    EscrowStatus,
    Offer,
    Order,
    OrderStatus,
)
from platform_settings.models import PlatformSetting
from transactions.models import Transaction, Wallet

User = get_user_model()

REASON = "Reviewed and approved for release."


def make_user(email, **extra):
    return User.objects.create_user(
        email=email, password="testpass123", username=email.split("@")[0], **extra
    )


def set_setting(key, value):
    PlatformSetting.objects.update_or_create(
        key=key, defaults={"value": value, "label": key},
    )


class EscrowCommissionGuardTests(APITestCase):
    def setUp(self):
        self.buyer = make_user("guard-buyer@test.com", is_buyer=True)
        self.seller = make_user("guard-seller@test.com", is_seller=True)
        self.platform = make_user("guard-platform@test.com", is_staff=True)

        category = Category.objects.create(name="Phones", slug="phones")
        self.demand = BuyerRequest.objects.create(
            buyer=self.buyer,
            category=category,
            title="Commission guard demand",
            budget=Decimal("100.00"),
        )
        self.offer = Offer.objects.create(
            buyer_request=self.demand,
            seller=self.seller,
            offered_price=Decimal("90.00"),
            message="Offer",
            delivery_days=5,
        )

    def _make_order(self, order_status=OrderStatus.DELIVERED):
        order = Order.objects.create(
            buyer=self.buyer,
            seller=self.seller,
            offer=self.offer,
            buyer_request=self.demand,
            status=order_status,
        )
        escrow = Escrow.objects.create(
            order=order,
            amount=Decimal("90.00"),
            status=EscrowStatus.LOCKED,
            funded_at=timezone.now(),
        )
        return order, escrow

    def _release_as_buyer(self, order):
        self.client.force_authenticate(user=self.buyer)
        return self.client.post(reverse("order-release-escrow", args=[order.id]))

    def _configure_platform_wallet(self):
        Wallet.objects.create(user=self.platform, balance=Decimal("0.00"))
        set_setting("platform_wallet_user_id", self.platform.id)

    def test_missing_platform_wallet_blocks_release_without_moving_money(self):
        set_setting("platform_commission_fee", "1.00")
        order, escrow = self._make_order()

        response = self._release_as_buyer(order)

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("platform fee account", str(response.data))
        escrow.refresh_from_db()
        order.refresh_from_db()
        self.assertEqual(escrow.status, EscrowStatus.LOCKED)
        self.assertEqual(order.status, OrderStatus.DELIVERED)
        self.assertFalse(Wallet.objects.filter(user=self.seller).exists())
        self.assertFalse(Transaction.objects.exists())

    def test_admin_release_is_blocked_too_when_wallet_is_missing(self):
        admin = User.objects.create_superuser(
            email="guard-admin@test.com", username="guard-admin", password="testpass123"
        )
        set_setting("platform_commission_fee", "1.00")
        order, escrow = self._make_order(order_status=OrderStatus.DISPUTED)

        self.client.force_authenticate(user=admin)
        response = self.client.post(
            reverse("admin-escrow-release", args=[escrow.pk]),
            {"reason": REASON},
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        escrow.refresh_from_db()
        self.assertEqual(escrow.status, EscrowStatus.LOCKED)
        self.assertFalse(Wallet.objects.filter(user=self.seller).exists())
        self.assertFalse(Transaction.objects.exists())

    def test_zero_commission_needs_no_platform_wallet(self):
        set_setting("platform_commission_fee", "0.00")
        seller_wallet = Wallet.objects.create(user=self.seller, balance=Decimal("0.00"))
        order, escrow = self._make_order()

        response = self._release_as_buyer(order)

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        seller_wallet.refresh_from_db()
        escrow.refresh_from_db()
        order.refresh_from_db()
        self.assertEqual(seller_wallet.balance, Decimal("90.00"))
        self.assertEqual(order.platform_commission, Decimal("0.00"))
        self.assertEqual(order.seller_payout, Decimal("90.00"))
        self.assertEqual(escrow.status, EscrowStatus.RELEASED)
        self.assertFalse(Wallet.objects.filter(user=self.platform).exists())

    def test_configured_platform_user_without_an_account_blocks_release(self):
        set_setting("platform_wallet_user_id", 999999)
        set_setting("platform_commission_fee", "1.00")
        order, escrow = self._make_order()

        response = self._release_as_buyer(order)

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("platform fee account", str(response.data))
        escrow.refresh_from_db()
        self.assertEqual(escrow.status, EscrowStatus.LOCKED)
        self.assertFalse(Transaction.objects.exists())

    def test_platform_wallet_is_created_for_a_configured_user(self):
        set_setting("platform_wallet_user_id", self.platform.id)
        set_setting("platform_commission_fee", "1.00")
        order, escrow = self._make_order()

        response = self._release_as_buyer(order)

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        platform_wallet = Wallet.objects.get(user=self.platform)
        self.assertEqual(platform_wallet.balance, Decimal("1.00"))

    def test_commission_is_credited_to_the_configured_platform_wallet(self):
        self._configure_platform_wallet()
        set_setting("platform_commission_fee", "1.00")
        seller_wallet = Wallet.objects.create(user=self.seller, balance=Decimal("0.00"))
        order, escrow = self._make_order()

        response = self._release_as_buyer(order)

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        seller_wallet.refresh_from_db()
        order.refresh_from_db()
        platform_wallet = Wallet.objects.get(user=self.platform)
        self.assertEqual(seller_wallet.balance, Decimal("89.00"))
        self.assertEqual(platform_wallet.balance, Decimal("1.00"))
        self.assertEqual(order.platform_commission, Decimal("1.00"))
        self.assertEqual(order.seller_payout, Decimal("89.00"))

    def test_commission_larger_than_share_is_capped_at_the_share(self):
        self._configure_platform_wallet()
        set_setting("platform_commission_fee", "500.00")
        seller_wallet = Wallet.objects.create(user=self.seller, balance=Decimal("0.00"))
        order, escrow = self._make_order()

        response = self._release_as_buyer(order)

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        seller_wallet.refresh_from_db()
        order.refresh_from_db()
        platform_wallet = Wallet.objects.get(user=self.platform)
        self.assertEqual(seller_wallet.balance, Decimal("0.00"))
        self.assertEqual(platform_wallet.balance, Decimal("90.00"))
        self.assertEqual(order.platform_commission, Decimal("90.00"))

    def test_negative_commission_blocks_settlement(self):
        self._configure_platform_wallet()
        set_setting("platform_commission_fee", "-1.00")
        seller_wallet = Wallet.objects.create(user=self.seller, balance=Decimal("0.00"))
        order, escrow = self._make_order()

        response = self._release_as_buyer(order)

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("misconfigured", str(response.data))
        seller_wallet.refresh_from_db()
        self.assertEqual(seller_wallet.balance, Decimal("0.00"))
        self.assertFalse(Transaction.objects.exists())

    def test_platform_owned_seller_receives_the_full_amount_once(self):
        # The platform account is also the seller, so both credits land on the
        # same wallet row. The second credit must not overwrite the first.
        set_setting("platform_wallet_user_id", self.seller.id)
        set_setting("platform_commission_fee", "1.00")
        seller_wallet = Wallet.objects.create(user=self.seller, balance=Decimal("0.00"))
        order, escrow = self._make_order()

        response = self._release_as_buyer(order)

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        seller_wallet.refresh_from_db()
        order.refresh_from_db()
        self.assertEqual(seller_wallet.balance, Decimal("90.00"))
        self.assertEqual(order.platform_commission, Decimal("1.00"))
        self.assertEqual(
            Transaction.objects.filter(wallet=seller_wallet).count(), 2
        )
