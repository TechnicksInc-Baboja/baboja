from django.contrib.auth import get_user_model
from django.test import TestCase
from django.urls import reverse
from rest_framework.test import APIClient

from transactions.models import Wallet
from trust.models import UserRisk

User = get_user_model()

REASON = "Approved restriction test"


class WalletRestrictionTests(TestCase):
    def setUp(self):
        self.admin = User.objects.create_superuser(
            email="admin-wallet@test.com",
            username="admin-wallet",
            password="testpass123",
        )
        self.owner = User.objects.create_user(
            email="wallet-owner@test.com",
            username="wallet-owner",
            password="testpass123",
        )
        self.wallet = Wallet.objects.create(user=self.owner)
        self.client = APIClient()
        self.client.force_authenticate(user=self.admin)

    def wallet_action(self, action):
        return self.client.post(
            f"/api/admin/wallets/{self.wallet.pk}/{action}/",
            {"reason": REASON},
            format="json",
        )

    def test_can_withdraw_matches_the_withdrawal_endpoint_for_frozen_wallets(self):
        self.wallet.status = Wallet.Status.FROZEN
        self.wallet.frozen_at = self.wallet.updated_at
        self.wallet.save(update_fields=("status", "frozen_at", "updated_at"))
        self.assertFalse(self.wallet.can_withdraw)

        self.client.force_authenticate(user=self.owner)
        response = self.client.post("/api/wallet/withdraw/", {}, format="json")

        self.assertEqual(response.status_code, 400)
        self.assertEqual(
            response.data["status"],
            "Your wallet is frozen. Withdrawals are not available.",
        )

    def test_unfreezing_does_not_remove_withdrawal_suspension(self):
        suspended_at = self.wallet.updated_at
        self.wallet.withdrawals_suspended_at = suspended_at
        self.wallet.withdrawals_suspended_by = self.admin
        self.wallet.status = Wallet.Status.WITHDRAWALS_SUSPENDED
        self.wallet.save()

        freeze_response = self.wallet_action("freeze")
        unfreeze_response = self.wallet_action("unfreeze")

        self.assertEqual(freeze_response.status_code, 200, freeze_response.data)
        self.assertEqual(unfreeze_response.status_code, 200, unfreeze_response.data)
        self.wallet.refresh_from_db()
        self.assertEqual(self.wallet.status, Wallet.Status.WITHDRAWALS_SUSPENDED)
        self.assertIsNotNone(self.wallet.withdrawals_suspended_at)
        self.assertIsNone(self.wallet.frozen_at)

    def test_unlocking_does_not_remove_withdrawal_suspension(self):
        self.wallet.withdrawals_suspended_at = self.wallet.updated_at
        self.wallet.withdrawals_suspended_by = self.admin
        self.wallet.status = Wallet.Status.WITHDRAWALS_SUSPENDED
        self.wallet.save()

        lock_response = self.wallet_action("lock")
        unlock_response = self.wallet_action("unlock")

        self.assertEqual(lock_response.status_code, 200, lock_response.data)
        self.assertEqual(unlock_response.status_code, 200, unlock_response.data)
        self.wallet.refresh_from_db()
        self.assertEqual(self.wallet.status, Wallet.Status.WITHDRAWALS_SUSPENDED)
        self.assertIsNotNone(self.wallet.withdrawals_suspended_at)
        self.assertIsNone(self.wallet.locked_at)

    def test_enabling_withdrawals_does_not_remove_freeze(self):
        self.wallet.frozen_at = self.wallet.updated_at
        self.wallet.frozen_by = self.admin
        self.wallet.status = Wallet.Status.FROZEN
        self.wallet.save()
        self.wallet.withdrawals_suspended_at = self.wallet.updated_at
        self.wallet.withdrawals_suspended_by = self.admin
        self.wallet.status = Wallet.Status.FROZEN
        self.wallet.save()

        response = self.wallet_action("enable-withdrawals")

        self.assertEqual(response.status_code, 200, response.data)
        self.wallet.refresh_from_db()
        self.assertEqual(self.wallet.status, Wallet.Status.FROZEN)
        self.assertIsNotNone(self.wallet.frozen_at)
        self.assertIsNone(self.wallet.withdrawals_suspended_at)

    def test_risk_dashboard_lock_records_lock_marker_and_preserves_suspension(self):
        self.wallet.withdrawals_suspended_at = self.wallet.updated_at
        self.wallet.withdrawals_suspended_by = self.admin
        self.wallet.status = Wallet.Status.WITHDRAWALS_SUSPENDED
        self.wallet.save()
        risk = UserRisk.objects.create(user=self.owner)

        response = self.client.post(
            reverse("admin-risk-user-action", kwargs={"pk": self.owner.pk}),
            {"action": "lock_wallet", "note": "Risk review requires a wallet lock"},
            format="json",
        )

        self.assertEqual(response.status_code, 200, response.data)
        self.wallet.refresh_from_db()
        self.assertEqual(self.wallet.status, Wallet.Status.LOCKED)
        self.assertEqual(self.wallet.locked_by, self.admin)
        self.assertIsNotNone(self.wallet.locked_at)
        self.assertIsNotNone(self.wallet.withdrawals_suspended_at)
        self.assertEqual(risk.pk, UserRisk.objects.get(user=self.owner).pk)

    def test_staff_cannot_lock_wallet_from_risk_dashboard(self):
        staff = User.objects.create_user(
            email="risk-staff@test.com",
            username="risk-staff",
            password="testpass123",
            is_staff=True,
        )
        UserRisk.objects.create(user=self.owner)
        self.client.force_authenticate(user=staff)

        response = self.client.post(
            reverse("admin-risk-user-action", kwargs={"pk": self.owner.pk}),
            {"action": "lock_wallet", "note": "Risk review requires a wallet lock"},
            format="json",
        )

        self.assertEqual(response.status_code, 403)
        self.wallet.refresh_from_db()
        self.assertEqual(self.wallet.status, Wallet.Status.ACTIVE)
        self.assertIsNone(self.wallet.locked_at)
