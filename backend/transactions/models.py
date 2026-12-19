from decimal import Decimal
import uuid

from django.conf import settings
from django.core.validators import MinValueValidator
from django.db import models
from django.utils import timezone


class Wallet(models.Model):
    class Status(models.TextChoices):
        ACTIVE = "active", "Active"
        LOCKED = "locked", "Locked"
        FROZEN = "frozen", "Frozen"
        WITHDRAWALS_SUSPENDED = "withdrawals_suspended", "Withdrawals Suspended"

    user = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="wallet")
    balance = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal("0.00"))
    status = models.CharField(max_length=22, choices=Status.choices, default=Status.ACTIVE)
    locked_at = models.DateTimeField(null=True, blank=True)
    locked_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name="locked_wallets")
    frozen_at = models.DateTimeField(null=True, blank=True)
    frozen_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name="frozen_wallets")
    withdrawals_suspended_at = models.DateTimeField(null=True, blank=True)
    withdrawals_suspended_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name="suspended_wallets")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("-created_at",)
        constraints = [
            models.CheckConstraint(
                condition=models.Q(balance__gte=0),
                name="wallet_balance_non_negative",
            ),
        ]

    def __str__(self):
        return f"Wallet #{self.id} - {self.user} ({self.balance})"

    def sync_status(self):
        if self.locked_at is not None:
            self.status = self.Status.LOCKED
        elif self.frozen_at is not None:
            self.status = self.Status.FROZEN
        elif self.withdrawals_suspended_at is not None:
            self.status = self.Status.WITHDRAWALS_SUSPENDED
        else:
            self.status = self.Status.ACTIVE
        return self.status

    @property
    def is_active(self):
        return self.status == self.Status.ACTIVE

    @property
    def can_withdraw(self):
        return self.status == self.Status.ACTIVE


class WalletAuditLog(models.Model):
    class Action(models.TextChoices):
        LOCKED = "locked", "Locked"
        UNLOCKED = "unlocked", "Unlocked"
        FROZEN = "frozen", "Frozen"
        UNFROZEN = "unfrozen", "Unfrozen"
        WITHDRAWALS_SUSPENDED = "withdrawals_suspended", "Withdrawals Suspended"
        WITHDRAWALS_ENABLED = "withdrawals_enabled", "Withdrawals Enabled"
        CREDITED = "credited", "Credited"
        DEBITED = "debited", "Debited"

    wallet = models.ForeignKey(Wallet, on_delete=models.CASCADE, related_name="audit_logs")
    action = models.CharField(max_length=22, choices=Action.choices)
    reason = models.TextField()
    previous_balance = models.DecimalField(max_digits=12, decimal_places=2, null=True, blank=True)
    new_balance = models.DecimalField(max_digits=12, decimal_places=2, null=True, blank=True)
    performed_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("-created_at",)

    def __str__(self):
        return f"Audit #{self.id} - Wallet #{self.wallet_id} - {self.action}"


class AdminWalletActionRequest(models.Model):
    actor = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="admin_wallet_action_requests",
    )
    idempotency_key = models.CharField(max_length=128)
    wallet = models.ForeignKey(Wallet, on_delete=models.CASCADE)
    action = models.CharField(max_length=22)
    request_hash = models.CharField(max_length=64)
    response_data = models.JSONField(default=dict)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=("actor", "idempotency_key"),
                name="unique_admin_wallet_action_key",
            ),
        ]


class Transaction(models.Model):
    class Type(models.TextChoices):
        DEPOSIT = "deposit", "Deposit"
        WITHDRAWAL = "withdrawal", "Withdrawal"
        ESCROW_LOCK = "escrow_lock", "Escrow Lock"
        ESCROW_RELEASE = "escrow_release", "Escrow Release"
        REFUND = "refund", "Refund"
        COMMISSION = "commission", "Commission"
        ADMIN_CREDIT = "admin_credit", "Admin Credit"
        ADMIN_DEBIT = "admin_debit", "Admin Debit"
        # Contact access fees have their own types so they are not mistaken
        # for a real admin credit/debit in the ledger.
        CONTACT_FEE_DEBIT = "contact_fee_debit", "Contact Fee"
        CONTACT_FEE_CREDIT = "contact_fee_credit", "Contact Fee Received"
        REEL_FEE_DEBIT = "reel_fee_debit", "Reel Fee"
        REEL_FEE_CREDIT = "reel_fee_credit", "Reel Fee Received"

    class Status(models.TextChoices):
        COMPLETED = "completed", "Completed"
        PENDING = "pending", "Pending"
        FAILED = "failed", "Failed"

    wallet = models.ForeignKey(Wallet, on_delete=models.CASCADE, related_name="transactions")
    type = models.CharField(max_length=20, choices=Type.choices)
    amount = models.DecimalField(max_digits=12, decimal_places=2, validators=[MinValueValidator(Decimal("0.01"))])
    reference = models.CharField(max_length=100, blank=True)
    # Processing fee charged by the payment provider for this transaction
    # (already deducted from the credited amount, kept for accounting).
    fee = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal("0.00"))
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.COMPLETED)
    contact_access_invalidated_at = models.DateTimeField(null=True, blank=True)
    # App deep link (e.g. ``mobile://wallet``) that receives the browser after
    # a mobile checkout. Empty for website deposits, which redirect to
    # ``FRONTEND_URL`` instead.
    mobile_return_url = models.CharField(max_length=500, blank=True, default="")
    buyer_contact_access_expires_at = models.DateTimeField(null=True, blank=True)
    withdrawal_idempotency_key = models.CharField(max_length=64, blank=True, default="")
    withdrawal_request_hash = models.CharField(max_length=64, blank=True, default="")
    withdrawal_encrypted_details = models.TextField(blank=True, default="")
    withdrawal_recipient_code = models.CharField(max_length=100, blank=True, default="")
    withdrawal_processing_started_at = models.DateTimeField(null=True, blank=True)
    withdrawal_attempted_at = models.DateTimeField(null=True, blank=True)
    withdrawal_transfer_code = models.CharField(max_length=100, blank=True, default="")
    withdrawal_provider_status = models.CharField(max_length=30, blank=True, default="")
    withdrawal_otp_required_at = models.DateTimeField(null=True, blank=True)
    withdrawal_otp_last_sent_at = models.DateTimeField(null=True, blank=True)
    withdrawal_failure_reason = models.CharField(max_length=500, blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("-created_at",)
        constraints = [
            # One deposit per Paystack reference. Escrow rows intentionally
            # share the order number, so the constraint is scoped to deposits.
            models.UniqueConstraint(
                fields=["reference"],
                condition=models.Q(type="deposit") & ~models.Q(reference=""),
                name="unique_nonblank_deposit_reference",
            ),
            models.UniqueConstraint(
                fields=["wallet", "withdrawal_idempotency_key"],
                condition=models.Q(type="withdrawal") & ~models.Q(withdrawal_idempotency_key=""),
                name="unique_withdrawal_idempotency_key",
            ),
        ]

    def __str__(self):
        return f"{self.get_type_display()} #{self.id} ({self.amount})"


class BuyerContactAccessGrant(models.Model):
    buyer = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="buyer_contact_access_grants",
    )
    expires_at = models.DateTimeField()
    created_at = models.DateTimeField(default=timezone.now)

    class Meta:
        ordering = ("-created_at", "-id")


class EscrowLedger(models.Model):
    escrow = models.ForeignKey("marketplace.Escrow", on_delete=models.CASCADE, related_name="ledger")
    entry_type = models.CharField(max_length=10, choices=[("debit", "Debit"), ("credit", "Credit")])
    party = models.CharField(max_length=10, choices=[("buyer", "Buyer"), ("seller", "Seller"), ("platform", "Platform")])
    amount = models.DecimalField(max_digits=12, decimal_places=2, validators=[MinValueValidator(Decimal("0.01"))])
    balance_before = models.DecimalField(max_digits=12, decimal_places=2)
    balance_after = models.DecimalField(max_digits=12, decimal_places=2)
    reference = models.CharField(max_length=36, unique=True, default=uuid.uuid4)
    description = models.CharField(max_length=255)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("-created_at",)

    def __str__(self):
        return f"Ledger #{self.id} for Escrow #{self.escrow_id} ({self.entry_type} {self.amount})"


class SellerContactAccess(models.Model):
    seller = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="contact_access")
    payment_transaction = models.ForeignKey(
        Transaction,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="seller_contact_accesses",
    )
    paid_at = models.DateTimeField(auto_now_add=True)
    expires_at = models.DateTimeField()
    amount_paid = models.DecimalField(max_digits=10, decimal_places=2)

    class Meta:
        ordering = ("-paid_at",)

    def __str__(self):
        return f"ContactAccess #{self.id} - {self.seller} (expires {self.expires_at})"

    @property
    def is_active(self):
        return timezone.now() < self.expires_at
