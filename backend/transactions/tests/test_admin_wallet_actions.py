"""Regression tests for admin wallet credit/debit.

The view used to read the wallet outside its transaction, so on PostgreSQL two
admins acting at the same moment could each write a balance derived from the
same stale value and one change would disappear.
"""
from decimal import Decimal
import threading
import uuid
from unittest import skipUnless

from django.contrib.auth import get_user_model
from django.db import close_old_connections, connection
from django.test import TransactionTestCase
from django.urls import reverse
from rest_framework.test import APIClient, APITestCase

from accounts.models import StaffPermission, StaffPermissionAssignment, StaffProfile
from platform_settings.models import PlatformSetting
from transactions.models import Transaction, Wallet, WalletAuditLog

User = get_user_model()

CREDIT_URL = "/api/admin/wallets/{pk}/credit/"
DEBIT_URL = "/api/admin/wallets/{pk}/debit/"
REASON = "Manual adjustment approved by finance"


class AdminWalletActionTests(APITestCase):
    def setUp(self):
        self.admin = User.objects.create_user(
            email="admin@test.com", username="admin", password="testpass123",
            is_staff=True,
        )
        StaffProfile.objects.create(
            user=self.admin, role=StaffProfile.Role.CHIEF,
        )
        self.wallet_manager = User.objects.create_user(
            email="wallet-manager@test.com",
            username="wallet-manager",
            password="testpass123",
            is_staff=True,
        )
        staff_profile = StaffProfile.objects.create(
            user=self.wallet_manager, role=StaffProfile.Role.STAFF,
        )
        permission = StaffPermission.objects.get(codename="manage_wallets")
        StaffPermissionAssignment.objects.create(
            staff_profile=staff_profile, permission=permission,
        )
        self.owner = User.objects.create_user(
            email="owner@test.com", username="owner", password="testpass123", is_buyer=True
        )
        self.wallet = Wallet.objects.create(user=self.owner, balance=Decimal("100.00"))
        self.platform = User.objects.create_user(
            email="platform@test.com", username="platform", password="testpass123",
            is_staff=True,
        )
        self.platform_wallet = Wallet.objects.create(
            user=self.platform, balance=Decimal("1000.00"),
        )
        PlatformSetting.objects.create(
            key="platform_wallet_user_id", value=self.platform.id, label="Platform wallet",
        )
        PlatformSetting.objects.create(
            key="wallet_admin_credit_fee_percent", value="1.00",
            label="Admin Credit Fee (%)",
        )
        self.client.force_authenticate(user=self.admin)

    def post_wallet_action(self, action, wallet, data, idempotency_key=None):
        return self.client.post(
            f"/api/admin/wallets/{wallet.pk}/{action}/",
            data,
            format="json",
            HTTP_IDEMPOTENCY_KEY=idempotency_key or uuid.uuid4().hex,
        )

    def test_credit_debits_platform_wallet_and_credits_net_after_fee(self):
        response = self.post_wallet_action(
            "credit", self.wallet, {"reason": REASON, "amount": "25.00"},
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(Wallet.objects.get(pk=self.wallet.pk).balance, Decimal("124.75"))
        self.assertEqual(
            Wallet.objects.get(pk=self.platform_wallet.pk).balance, Decimal("975.25"),
        )
        self.assertEqual(
            Wallet.objects.get(pk=self.wallet.pk).balance
            + Wallet.objects.get(pk=self.platform_wallet.pk).balance,
            Decimal("1100.00"),
        )
        log = WalletAuditLog.objects.get(wallet=self.wallet)
        self.assertEqual(log.previous_balance, Decimal("100.00"))
        self.assertEqual(log.new_balance, Decimal("124.75"))
        tx = Transaction.objects.get(wallet=self.wallet, type=Transaction.Type.ADMIN_CREDIT)
        self.assertEqual(tx.amount, Decimal("24.75"))
        self.assertEqual(tx.fee, Decimal("0.25"))
        self.assertEqual(response.data["admin_credit_fee_percent"], "1.00")
        source_tx = Transaction.objects.get(
            wallet=self.platform_wallet, type=Transaction.Type.ADMIN_DEBIT,
        )
        self.assertEqual(source_tx.amount, Decimal("24.75"))
        source_log = WalletAuditLog.objects.get(wallet=self.platform_wallet)
        self.assertEqual(source_log.action, WalletAuditLog.Action.DEBITED)
        self.assertEqual(source_log.new_balance, Decimal("975.25"))

    def test_credit_fails_when_platform_wallet_cannot_cover_gross_amount(self):
        Wallet.objects.filter(pk=self.platform_wallet.pk).update(balance=Decimal("24.99"))

        response = self.post_wallet_action(
            "credit", self.wallet, {"reason": REASON, "amount": "25.00"},
        )

        self.assertEqual(response.status_code, 400)
        self.assertEqual(Wallet.objects.get(pk=self.wallet.pk).balance, Decimal("100.00"))
        self.assertEqual(
            Wallet.objects.get(pk=self.platform_wallet.pk).balance, Decimal("24.99"),
        )
        self.assertFalse(Transaction.objects.exists())

    def test_configured_fee_percent_is_applied_to_the_gross_credit(self):
        PlatformSetting.objects.filter(
            key="wallet_admin_credit_fee_percent"
        ).update(value="2.50")

        response = self.post_wallet_action(
            "credit", self.wallet, {"reason": REASON, "amount": "100.00"},
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(Wallet.objects.get(pk=self.wallet.pk).balance, Decimal("197.50"))
        tx = Transaction.objects.get(wallet=self.wallet, type=Transaction.Type.ADMIN_CREDIT)
        self.assertEqual(tx.amount, Decimal("97.50"))
        self.assertEqual(tx.fee, Decimal("2.50"))
        self.assertEqual(
            Wallet.objects.get(pk=self.platform_wallet.pk).balance, Decimal("902.50"),
        )

    def test_credit_fails_when_platform_wallet_is_not_configured(self):
        PlatformSetting.objects.filter(key="platform_wallet_user_id").delete()

        response = self.post_wallet_action(
            "credit", self.wallet, {"reason": REASON, "amount": "25.00"},
        )

        self.assertEqual(response.status_code, 400)
        self.assertEqual(Wallet.objects.get(pk=self.wallet.pk).balance, Decimal("100.00"))
        self.assertEqual(
            Wallet.objects.get(pk=self.platform_wallet.pk).balance, Decimal("1000.00"),
        )
        self.assertFalse(Transaction.objects.exists())

    def test_platform_wallet_cannot_fund_itself(self):
        response = self.post_wallet_action(
            "credit", self.platform_wallet, {"reason": REASON, "amount": "25.00"},
        )

        self.assertEqual(response.status_code, 400)
        self.assertEqual(
            Wallet.objects.get(pk=self.platform_wallet.pk).balance, Decimal("1000.00"),
        )
        self.assertFalse(Transaction.objects.exists())

    def test_detail_bounds_recent_transactions_and_audit_logs(self):
        Transaction.objects.bulk_create([
            Transaction(
                wallet=self.wallet,
                type=Transaction.Type.ADMIN_CREDIT,
                amount=Decimal("1.00"),
            )
            for _ in range(60)
        ])
        WalletAuditLog.objects.bulk_create([
            WalletAuditLog(
                wallet=self.wallet,
                action=WalletAuditLog.Action.CREDITED,
                reason="Bounded history regression test",
                previous_balance=Decimal("100.00"),
                new_balance=Decimal("101.00"),
            )
            for _ in range(60)
        ])

        response = self.client.get(f"/api/admin/wallets/{self.wallet.pk}/")

        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(len(response.data["recent_transactions"]), 50)
        self.assertEqual(response.data["transactions_count"], 60)
        self.assertEqual(len(response.data["audit_logs"]), 50)
        self.assertEqual(response.data["audit_logs_count"], 60)

    def test_debit_cannot_overdraw_after_a_concurrent_change(self):
        # Simulate another request changing the balance after the view fetched
        # the wallet but before it applied the debit.
        Wallet.objects.filter(pk=self.wallet.pk).update(balance=Decimal("10.00"))

        response = self.post_wallet_action(
            "debit", self.wallet, {"reason": REASON, "amount": "50.00"},
        )

        self.assertEqual(response.status_code, 400)
        self.assertEqual(Wallet.objects.get(pk=self.wallet.pk).balance, Decimal("10.00"))
        self.assertFalse(
            Transaction.objects.filter(wallet=self.wallet, type=Transaction.Type.ADMIN_DEBIT).exists()
        )

    def test_wallet_manager_cannot_credit_wallets(self):
        self.client.force_authenticate(user=self.wallet_manager)

        response = self.post_wallet_action(
            "credit", self.wallet, {"reason": REASON, "amount": "25.00"},
        )

        self.assertEqual(response.status_code, 403)
        self.assertEqual(Wallet.objects.get(pk=self.wallet.pk).balance, Decimal("100.00"))
        self.assertEqual(
            Wallet.objects.get(pk=self.platform_wallet.pk).balance,
            Decimal("1000.00"),
        )
        self.assertFalse(Transaction.objects.exists())

    def test_credit_retry_with_same_key_replays_original_result_without_mutating_twice(self):
        key = "credit-retry-key"
        data = {"reason": REASON, "amount": "25.00"}

        first_response = self.post_wallet_action("credit", self.wallet, data, key)
        retry_response = self.post_wallet_action("credit", self.wallet, data, key)

        self.assertEqual(first_response.status_code, 200)
        self.assertEqual(retry_response.status_code, 200)
        self.assertEqual(retry_response.data, first_response.data)
        self.assertEqual(Wallet.objects.get(pk=self.wallet.pk).balance, Decimal("124.75"))
        self.assertEqual(
            Wallet.objects.get(pk=self.platform_wallet.pk).balance, Decimal("975.25"),
        )
        self.assertEqual(
            Transaction.objects.filter(type=Transaction.Type.ADMIN_CREDIT).count(), 1,
        )
        self.assertEqual(
            WalletAuditLog.objects.filter(wallet=self.wallet).count(), 1,
        )

    def test_same_idempotency_key_cannot_be_reused_for_different_request(self):
        key = "credit-payload-mismatch"
        self.post_wallet_action(
            "credit", self.wallet, {"reason": REASON, "amount": "25.00"}, key,
        )

        response = self.post_wallet_action(
            "credit", self.wallet, {"reason": REASON, "amount": "35.00"}, key,
        )

        self.assertEqual(response.status_code, 409)
        self.assertEqual(Wallet.objects.get(pk=self.wallet.pk).balance, Decimal("124.75"))
        self.assertEqual(
            Transaction.objects.filter(type=Transaction.Type.ADMIN_CREDIT).count(), 1,
        )

    def test_credit_requires_idempotency_key(self):
        response = self.client.post(
            CREDIT_URL.format(pk=self.wallet.pk),
            {"reason": REASON, "amount": "25.00"},
            format="json",
        )

        self.assertEqual(response.status_code, 400)
        self.assertEqual(Wallet.objects.get(pk=self.wallet.pk).balance, Decimal("100.00"))

    def test_debit_retry_with_same_key_does_not_repeat_balance_change(self):
        key = "debit-retry-key"
        data = {"reason": REASON, "amount": "25.00"}

        first_response = self.post_wallet_action("debit", self.wallet, data, key)
        retry_response = self.post_wallet_action("debit", self.wallet, data, key)

        self.assertEqual(first_response.status_code, 200)
        self.assertEqual(retry_response.status_code, 200)
        self.assertEqual(retry_response.data, first_response.data)
        self.assertEqual(Wallet.objects.get(pk=self.wallet.pk).balance, Decimal("75.00"))
        self.assertEqual(
            Transaction.objects.filter(
                wallet=self.wallet, type=Transaction.Type.ADMIN_DEBIT,
            ).count(),
            1,
        )

    def test_staff_cannot_read_or_update_wallet_settings(self):
        self.client.force_authenticate(user=self.wallet_manager)

        read_response = self.client.get(reverse("admin-wallet-settings"))
        write_response = self.client.put(
            reverse("admin-wallet-settings"),
            {"settings": {"wallet_admin_credit_fee_percent": "2.00"}},
            format="json",
        )

        self.assertEqual(read_response.status_code, 403)
        self.assertEqual(write_response.status_code, 403)
        self.assertEqual(
            PlatformSetting.objects.get(
                key="wallet_admin_credit_fee_percent"
            ).value,
            "1.00",
        )

    def test_chief_can_read_and_update_wallet_settings(self):
        read_response = self.client.get(reverse("admin-wallet-settings"))
        write_response = self.client.put(
            reverse("admin-wallet-settings"),
            {"settings": {"wallet_admin_credit_fee_percent": "2.00"}},
            format="json",
        )

        self.assertEqual(read_response.status_code, 200)
        self.assertEqual(write_response.status_code, 200)
        self.assertEqual(
            PlatformSetting.objects.get(
                key="wallet_admin_credit_fee_percent"
            ).value,
            "2.00",
        )


@skipUnless(connection.vendor == "postgresql", "Row locking requires PostgreSQL")
class AdminWalletConcurrencyTests(TransactionTestCase):
    def test_concurrent_credits_are_both_applied(self):
        admin = User.objects.create_superuser(
            email="admin2@test.com", username="admin2", password="testpass123"
        )
        owner = User.objects.create_user(
            email="owner2@test.com", username="owner2", password="testpass123", is_buyer=True
        )
        wallet = Wallet.objects.create(user=owner, balance=Decimal("0.00"))
        platform = User.objects.create_user(
            email="platform2@test.com", username="platform2", password="testpass123",
            is_staff=True,
        )
        platform_wallet = Wallet.objects.create(
            user=platform, balance=Decimal("300.00"),
        )
        PlatformSetting.objects.create(
            key="platform_wallet_user_id", value=platform.id, label="Platform wallet",
        )
        statuses = []
        barrier = threading.Barrier(2)

        def _credit():
            close_old_connections()
            try:
                client = APIClient()
                client.force_authenticate(user=admin)
                barrier.wait()
                response = client.post(
                    CREDIT_URL.format(pk=wallet.pk),
                    {"reason": REASON, "amount": "100.00"},
                    format="json",
                    HTTP_IDEMPOTENCY_KEY=uuid.uuid4().hex,
                )
                statuses.append(response.status_code)
            finally:
                close_old_connections()

        threads = [threading.Thread(target=_credit) for _ in range(2)]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join()

        self.assertEqual(statuses, [200, 200])
        self.assertEqual(Wallet.objects.get(pk=wallet.pk).balance, Decimal("198.00"))
        self.assertEqual(
            Wallet.objects.get(pk=platform_wallet.pk).balance, Decimal("100.00"),
        )
