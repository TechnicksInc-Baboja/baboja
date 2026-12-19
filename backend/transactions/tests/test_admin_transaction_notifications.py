from decimal import Decimal

from django.contrib.auth import get_user_model
from django.test import TestCase

from marketplace.models import Notification
from transactions.models import Transaction, Wallet
from transactions.views import _complete_pending_deposit


User = get_user_model()


class AdminTransactionNotificationTests(TestCase):
    def setUp(self):
        self.admin = User.objects.create_user(
            email="admin-transactions@test.com",
            username="admin-transactions",
            password="testpass123",
            is_staff=True,
        )
        self.super_admin = User.objects.create_superuser(
            email="super-admin-transactions@test.com",
            username="super-admin-transactions",
            password="testpass123",
        )
        self.owner = User.objects.create_user(
            email="transaction-owner@test.com",
            username="transaction-owner",
            password="testpass123",
            is_buyer=True,
        )
        self.wallet = Wallet.objects.create(user=self.owner)

    def test_every_transaction_type_notifies_active_admins_only_once(self):
        transaction_types = Transaction.Type.values

        for index, transaction_type in enumerate(transaction_types):
            Transaction.objects.create(
                wallet=self.wallet,
                type=transaction_type,
                amount=Decimal("10.00"),
                reference=f"transaction-{index}",
                status=Transaction.Status.COMPLETED,
            )

        for admin in (self.admin, self.super_admin):
            notifications = Notification.objects.filter(
                recipient=admin,
                type=Notification.Type.TRANSACTION_ACTIVITY,
            )
            self.assertEqual(notifications.count(), len(transaction_types))
            self.assertTrue(notifications.filter(message__contains=self.owner.email).exists())
            self.assertTrue(notifications.filter(message__contains="completed").exists())

        self.assertFalse(
            Notification.objects.filter(
                recipient=self.owner,
                type=Notification.Type.TRANSACTION_ACTIVITY,
            ).exists()
        )

        transaction = Transaction.objects.first()
        transaction.reference = "updated-reference"
        transaction.save(update_fields=("reference",))
        self.assertEqual(
            Notification.objects.filter(
                type=Notification.Type.TRANSACTION_ACTIVITY,
            ).count(),
            len(transaction_types) * 2,
        )

    def test_pending_deposit_notifies_admins_only_after_successful_completion(self):
        tx = Transaction.objects.create(
            wallet=self.wallet,
            type=Transaction.Type.DEPOSIT,
            amount=Decimal("500.00"),
            reference="pending-deposit",
            status=Transaction.Status.PENDING,
        )

        self.assertFalse(
            Notification.objects.filter(
                type=Notification.Type.TRANSACTION_ACTIVITY,
            ).exists()
        )

        credited, tx = _complete_pending_deposit(tx.pk, Decimal("500.00"))

        self.assertTrue(credited)
        self.assertEqual(tx.status, Transaction.Status.COMPLETED)
        self.assertEqual(
            Notification.objects.filter(
                type=Notification.Type.TRANSACTION_ACTIVITY,
            ).count(),
            2,
        )

        credited, _ = _complete_pending_deposit(tx.pk, Decimal("500.00"))
        self.assertFalse(credited)
        self.assertEqual(
            Notification.objects.filter(
                type=Notification.Type.TRANSACTION_ACTIVITY,
            ).count(),
            2,
        )

    def test_normal_status_transition_to_completed_notifies_once(self):
        tx = Transaction.objects.create(
            wallet=self.wallet,
            type=Transaction.Type.ESCROW_LOCK,
            amount=Decimal("500.00"),
            reference="escrow-lock",
            status=Transaction.Status.PENDING,
        )

        tx.status = Transaction.Status.COMPLETED
        tx.save(update_fields=("status",))
        tx.save(update_fields=("reference",))

        self.assertEqual(
            Notification.objects.filter(
                type=Notification.Type.TRANSACTION_ACTIVITY,
            ).count(),
            2,
        )
