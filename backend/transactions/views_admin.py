from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
import hashlib
import json

from django.db import transaction as db_transaction
from django.db.models import Count, Prefetch, Q, Sum
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import generics, permissions, status, views
from rest_framework.exceptions import APIException, ValidationError, PermissionDenied
from rest_framework.renderers import JSONRenderer
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle

from accounts.permissions import HasStaffPermission, IsSuperuser
from common.export_mixin import AdminExportMixin
from marketplace.models import Notification

from accounts.audit import log_audit
from platform_settings.models import PlatformSetting
from platform_settings.serializers import PlatformSettingSerializer, PlatformSettingUpdateSerializer

from .models import AdminWalletActionRequest, Transaction, Wallet, WalletAuditLog
from .paystack import (
    PaystackAmbiguousError,
    PaystackRejectedError,
    finalize_transfer,
    resend_transfer_otp,
    safe_paystack_error_message,
)
from .serializers import (
    AdminWalletActionSerializer,
    AdminWalletDetailSerializer,
    AdminWalletListSerializer,
    AdminWithdrawalOtpSerializer,
    TransactionSerializer,
    WalletAuditLogSerializer,
)
from .tasks import (
    _complete_withdrawal,
    _mark_withdrawal_provider_state,
    _release_reserved_withdrawal,
)
from .withdrawals import notify_withdrawal_otp_required


class AdminWalletListView(generics.ListAPIView):
    """List all wallets with search and status filter. Staff only."""
    queryset = Wallet.objects.select_related("user").all()
    serializer_class = AdminWalletListSerializer
    permission_classes = (permissions.IsAuthenticated, HasStaffPermission)
    required_staff_permission = "view_wallets"

    def get_queryset(self):
        qs = super().get_queryset()
        search = self.request.query_params.get("search", "").strip()
        status_filter = self.request.query_params.get("status", "").strip()

        if search:
            qs = qs.filter(
                Q(user__email__icontains=search)
                | Q(user__first_name__icontains=search)
                | Q(user__last_name__icontains=search)
                | Q(id__icontains=search)
            )
        if status_filter:
            qs = qs.filter(status=status_filter)

        return qs.order_by("-updated_at")


class AdminWalletDetailView(generics.RetrieveAPIView):
    """Full wallet detail with user info, transactions, audit logs. Staff only."""
    queryset = Wallet.objects.select_related("user").prefetch_related(
        Prefetch(
            "transactions",
            queryset=Transaction.objects.order_by("-created_at", "-id")[:50],
            to_attr="recent_transactions",
        ),
        Prefetch(
            "audit_logs",
            queryset=WalletAuditLog.objects.select_related("performed_by").order_by("-created_at", "-id")[:50],
            to_attr="recent_audit_logs",
        ),
    )
    serializer_class = AdminWalletDetailSerializer
    permission_classes = (permissions.IsAuthenticated, HasStaffPermission)
    required_staff_permission = "view_wallets"


class AdminWalletAnalyticsView(generics.GenericAPIView):
    """Wallet analytics — totals, status distribution, transaction volume."""
    permission_classes = (permissions.IsAuthenticated, HasStaffPermission)
    required_staff_permission = "view_wallets"

    def get(self, request, *args, **kwargs):
        total_wallets = Wallet.objects.count()
        total_balance = Wallet.objects.aggregate(total=Sum("balance"))["total"] or Decimal("0.00")

        status_counts = (
            Wallet.objects.values("status")
            .annotate(count=Count("id"))
            .order_by("status")
        )
        status_distribution = {s["status"]: s["count"] for s in status_counts}

        now = timezone.now()
        today_start = now.replace(hour=0, minute=0, second=0, microsecond=0)

        tx_today = Transaction.objects.filter(created_at__gte=today_start).count()
        tx_volume_today = (
            Transaction.objects.filter(created_at__gte=today_start)
            .aggregate(total=Sum("amount"))["total"]
            or Decimal("0.00")
        )

        week_start = today_start - timezone.timedelta(days=now.weekday())
        tx_this_week = Transaction.objects.filter(created_at__gte=week_start).count()
        tx_volume_week = (
            Transaction.objects.filter(created_at__gte=week_start)
            .aggregate(total=Sum("amount"))["total"]
            or Decimal("0.00")
        )

        month_start = today_start.replace(day=1)
        tx_this_month = Transaction.objects.filter(created_at__gte=month_start).count()
        tx_volume_month = (
            Transaction.objects.filter(created_at__gte=month_start)
            .aggregate(total=Sum("amount"))["total"]
            or Decimal("0.00")
        )

        return Response({
            "total_wallets": total_wallets,
            "total_balance": str(total_balance),
            "status_distribution": status_distribution,
            "transactions_today": tx_today,
            "transaction_volume_today": str(tx_volume_today),
            "transactions_this_week": tx_this_week,
            "transaction_volume_week": str(tx_volume_week),
            "transactions_this_month": tx_this_month,
            "transaction_volume_month": str(tx_volume_month),
        })


class _BaseAdminWalletActionView(generics.GenericAPIView):
    """Base for all wallet action views. Subclasses define `action` and `execute()`."""
    action = None  # e.g. WalletAuditLog.Action.LOCKED
    permission_classes = (permissions.IsAuthenticated, IsSuperuser)

    def post(self, request, pk, *args, **kwargs):
        wallet = self._get_wallet(pk)
        serializer = AdminWalletActionSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        reason = serializer.validated_data["reason"]
        amount = serializer.validated_data.get("amount")
        idempotency_record = None

        if self.action in (
            WalletAuditLog.Action.CREDITED,
            WalletAuditLog.Action.DEBITED,
        ):
            idempotency_key = request.headers.get("Idempotency-Key", "").strip()
            if not idempotency_key or len(idempotency_key) > 128:
                return Response(
                    {"detail": "A valid Idempotency-Key header is required."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            request_data = {
                "action": self.action,
                "wallet_id": wallet.pk,
                "reason": reason,
                "amount": str(amount) if amount is not None else None,
            }
            request_hash = hashlib.sha256(
                json.dumps(request_data, sort_keys=True, separators=(",", ":")).encode()
            ).hexdigest()

        with db_transaction.atomic():
            if self.action in (
                WalletAuditLog.Action.CREDITED,
                WalletAuditLog.Action.DEBITED,
            ):
                idempotency_record, created = AdminWalletActionRequest.objects.get_or_create(
                    actor=request.user,
                    idempotency_key=idempotency_key,
                    defaults={
                        "wallet": wallet,
                        "action": self.action,
                        "request_hash": request_hash,
                    },
                )
                if not created:
                    if idempotency_record.request_hash != request_hash:
                        return Response(
                            {"detail": "Idempotency-Key was already used for a different request."},
                            status=status.HTTP_409_CONFLICT,
                        )
                    if idempotency_record.response_data:
                        return Response(idempotency_record.response_data, status=status.HTTP_200_OK)
                    raise APIException("The matching wallet action is still being processed.")

            # Re-read under a row lock: the wallet was fetched before the
            # transaction started, so two admins acting at once would otherwise
            # both write a balance derived from the same stale value.
            wallet = Wallet.objects.select_for_update().select_related("user").get(pk=wallet.pk)
            previous_balance = wallet.balance
            self.execute(wallet, reason, amount, request.user)
            new_balance = wallet.balance

            WalletAuditLog.objects.create(
                wallet=wallet,
                action=self.action,
                reason=reason,
                previous_balance=previous_balance,
                new_balance=new_balance,
                performed_by=request.user,
            )
            # Invalidate stale prefetch cache so the response includes the new audit log
            if hasattr(wallet, '_prefetched_objects_cache'):
                wallet._prefetched_objects_cache.pop('audit_logs', None)
            log_audit(request.user, self.action, "wallet", target_user=wallet.user,
                       resource_type="wallet", resource_id=wallet.pk,
                       resource_ref=f"Wallet #{wallet.pk} ({wallet.user.email})",
                       description=reason, details=self.get_audit_details(previous_balance, new_balance),
                       request=request)

            notif_type_map = {
                WalletAuditLog.Action.LOCKED: Notification.Type.WALLET_LOCKED,
                WalletAuditLog.Action.UNLOCKED: Notification.Type.WALLET_UNLOCKED,
                WalletAuditLog.Action.FROZEN: Notification.Type.WALLET_FROZEN,
                WalletAuditLog.Action.UNFROZEN: Notification.Type.WALLET_UNFROZEN,
                WalletAuditLog.Action.WITHDRAWALS_SUSPENDED: Notification.Type.WALLET_WITHDRAWALS_SUSPENDED,
                WalletAuditLog.Action.WITHDRAWALS_ENABLED: Notification.Type.WALLET_WITHDRAWALS_ENABLED,
                WalletAuditLog.Action.CREDITED: Notification.Type.WALLET_CREDITED,
                WalletAuditLog.Action.DEBITED: Notification.Type.WALLET_DEBITED,
            }
            amount_str = self.get_notification_amount(amount)
            Notification.objects.create(
                recipient=wallet.user,
                type=notif_type_map[self.action],
                title=self.action.label,
                message=f"{self.action.label}: {reason}{amount_str}",
                reference_id=wallet.pk,
            )

            response_data = AdminWalletDetailSerializer(
                wallet, context={"request": request}
            ).data
            if idempotency_record is not None:
                idempotency_record.response_data = json.loads(
                    JSONRenderer().render(response_data)
                )
                idempotency_record.save(update_fields=("response_data",))

        return Response(response_data, status=status.HTTP_200_OK)

    def get_audit_details(self, previous_balance, new_balance):
        return {
            "previous_balance": str(previous_balance),
            "new_balance": str(new_balance),
        }

    def get_notification_amount(self, amount):
        return f" — Amount: ₦{amount}" if amount else ""

    def _get_wallet(self, pk):
        try:
            return Wallet.objects.select_related("user").prefetch_related(
                "transactions", "audit_logs__performed_by"
            ).get(pk=pk)
        except Wallet.DoesNotExist:
            raise ValidationError({"id": "Wallet not found."})

    def execute(self, wallet, reason, amount, staff_user):
        raise NotImplementedError


class AdminWalletLockView(_BaseAdminWalletActionView):
    action = WalletAuditLog.Action.LOCKED

    def execute(self, wallet, reason, amount, staff_user):
        if wallet.locked_at is not None or wallet.status == Wallet.Status.LOCKED:
            raise ValidationError({"status": "Wallet is already locked."})
        wallet.locked_at = timezone.now()
        wallet.locked_by = staff_user
        wallet.sync_status()
        wallet.save(update_fields=("status", "locked_at", "locked_by", "updated_at"))


class AdminWalletUnlockView(_BaseAdminWalletActionView):
    action = WalletAuditLog.Action.UNLOCKED

    def execute(self, wallet, reason, amount, staff_user):
        if wallet.locked_at is None and wallet.status != Wallet.Status.LOCKED:
            raise ValidationError({"status": "Wallet is not locked."})
        wallet.locked_at = None
        wallet.locked_by = None
        wallet.sync_status()
        wallet.save(update_fields=("status", "locked_at", "locked_by", "updated_at"))


class AdminWalletFreezeView(_BaseAdminWalletActionView):
    action = WalletAuditLog.Action.FROZEN

    def execute(self, wallet, reason, amount, staff_user):
        if wallet.frozen_at is not None or wallet.status == Wallet.Status.FROZEN:
            raise ValidationError({"status": "Wallet is already frozen."})
        if wallet.locked_at is not None or wallet.status == Wallet.Status.LOCKED:
            raise ValidationError({"status": "Cannot freeze a locked wallet. Unlock first."})
        wallet.frozen_at = timezone.now()
        wallet.frozen_by = staff_user
        wallet.sync_status()
        wallet.save(update_fields=("status", "frozen_at", "frozen_by", "updated_at"))


class AdminWalletUnfreezeView(_BaseAdminWalletActionView):
    action = WalletAuditLog.Action.UNFROZEN

    def execute(self, wallet, reason, amount, staff_user):
        if wallet.frozen_at is None and wallet.status != Wallet.Status.FROZEN:
            raise ValidationError({"status": "Wallet is not frozen."})
        wallet.frozen_at = None
        wallet.frozen_by = None
        wallet.sync_status()
        wallet.save(update_fields=("status", "frozen_at", "frozen_by", "updated_at"))


class AdminWalletSuspendWithdrawalsView(_BaseAdminWalletActionView):
    action = WalletAuditLog.Action.WITHDRAWALS_SUSPENDED

    def execute(self, wallet, reason, amount, staff_user):
        if (
            wallet.withdrawals_suspended_at is not None
            or wallet.status == Wallet.Status.WITHDRAWALS_SUSPENDED
        ):
            raise ValidationError({"status": "Withdrawals are already suspended."})
        if wallet.locked_at is not None or wallet.status == Wallet.Status.LOCKED:
            raise ValidationError({"status": "Wallet is locked. Unlock first to modify withdrawal settings."})
        wallet.withdrawals_suspended_at = timezone.now()
        wallet.withdrawals_suspended_by = staff_user
        wallet.sync_status()
        wallet.save(update_fields=("status", "withdrawals_suspended_at", "withdrawals_suspended_by", "updated_at"))


class AdminWalletEnableWithdrawalsView(_BaseAdminWalletActionView):
    action = WalletAuditLog.Action.WITHDRAWALS_ENABLED

    def execute(self, wallet, reason, amount, staff_user):
        if (
            wallet.withdrawals_suspended_at is None
            and wallet.status != Wallet.Status.WITHDRAWALS_SUSPENDED
        ):
            raise ValidationError({"status": "Withdrawals are not currently suspended."})
        wallet.withdrawals_suspended_at = None
        wallet.withdrawals_suspended_by = None
        wallet.sync_status()
        wallet.save(update_fields=("status", "withdrawals_suspended_at", "withdrawals_suspended_by", "updated_at"))


class AdminWalletCreditView(_BaseAdminWalletActionView):
    action = WalletAuditLog.Action.CREDITED

    def execute(self, wallet, reason, amount, staff_user):
        if not amount:
            raise ValidationError({"amount": "Amount is required for credit."})
        if amount <= 0:
            raise ValidationError({"amount": "Amount must be positive."})

        from marketplace.escrow import get_platform_wallet

        platform_wallet = get_platform_wallet(create=True, lock=True)
        if platform_wallet is None:
            raise ValidationError({"wallet": "Platform wallet is not configured."})
        if platform_wallet.pk == wallet.pk:
            raise ValidationError({"wallet": "Choose a wallet other than the platform wallet."})
        if platform_wallet.status != Wallet.Status.ACTIVE:
            raise ValidationError({"wallet": "The platform wallet must be active to fund credits."})
        if platform_wallet.balance < amount:
            raise ValidationError({
                "amount": (
                    f"Insufficient platform wallet balance. "
                    f"Available: ₦{platform_wallet.balance}."
                )
            })

        fee_percent = _get_admin_credit_fee_percent()
        fee = (amount * fee_percent / Decimal("100")).quantize(
            Decimal("0.01"), rounding=ROUND_HALF_UP,
        )
        credit_amount = amount - fee
        if credit_amount <= 0:
            raise ValidationError({"amount": "The fee must be less than the credit amount."})

        platform_previous_balance = platform_wallet.balance
        platform_wallet.balance -= credit_amount
        platform_wallet.save(update_fields=("balance", "updated_at"))
        wallet.balance += credit_amount
        wallet.save(update_fields=("balance", "updated_at"))

        reference_suffix = timezone.now().timestamp()
        Transaction.objects.create(
            wallet=platform_wallet,
            type=Transaction.Type.ADMIN_DEBIT,
            amount=credit_amount,
            reference=f"admin-credit-source-{platform_wallet.id}-{reference_suffix}",
            status=Transaction.Status.COMPLETED,
        )
        Transaction.objects.create(
            wallet=wallet,
            type=Transaction.Type.ADMIN_CREDIT,
            amount=credit_amount,
            fee=fee,
            reference=f"admin-credit-{wallet.id}-{reference_suffix}",
            status=Transaction.Status.COMPLETED,
        )
        WalletAuditLog.objects.create(
            wallet=platform_wallet,
            action=WalletAuditLog.Action.DEBITED,
            reason=f"Admin credit to wallet #{wallet.pk}: {reason}",
            previous_balance=platform_previous_balance,
            new_balance=platform_wallet.balance,
            performed_by=staff_user,
        )
        log_audit(
            staff_user,
            WalletAuditLog.Action.DEBITED,
            "wallet",
            target_user=platform_wallet.user,
            resource_type="wallet",
            resource_id=platform_wallet.pk,
            resource_ref=f"Wallet #{platform_wallet.pk} ({platform_wallet.user.email})",
            description=f"Admin credit to wallet #{wallet.pk}: {reason}",
            details={
                "gross_amount": str(amount),
                "fee": str(fee),
                "credited_amount": str(credit_amount),
                "new_balance": str(platform_wallet.balance),
            },
            request=self.request,
        )
        Notification.objects.create(
            recipient=platform_wallet.user,
            type=Notification.Type.WALLET_DEBITED,
            title="Platform Wallet Credit",
            message=(
                f"₦{credit_amount} was debited to fund an admin credit of "
                f"₦{amount} to {wallet.user.email}. The ₦{fee} fee remains "
                "in the platform wallet."
            ),
            reference_id=wallet.pk,
        )
        self.platform_wallet_id = platform_wallet.pk
        self.credit_gross_amount = amount
        self.credit_fee = fee
        self.credit_amount = credit_amount

    def get_audit_details(self, previous_balance, new_balance):
        details = super().get_audit_details(previous_balance, new_balance)
        details.update({
            "platform_wallet_id": self.platform_wallet_id,
            "gross_amount": str(self.credit_gross_amount),
            "fee": str(self.credit_fee),
            "credited_amount": str(self.credit_amount),
        })
        return details

    def get_notification_amount(self, amount):
        return (
            f" — Gross: ₦{self.credit_gross_amount}; "
            f"Fee: ₦{self.credit_fee}; "
            f"Credited: ₦{self.credit_amount}"
        )


class AdminWalletDebitView(_BaseAdminWalletActionView):
    action = WalletAuditLog.Action.DEBITED

    def execute(self, wallet, reason, amount, staff_user):
        if not amount:
            raise ValidationError({"amount": "Amount is required for debit."})
        if amount <= 0:
            raise ValidationError({"amount": "Amount must be positive."})
        if wallet.balance < amount:
            raise ValidationError({"amount": f"Insufficient balance. Current balance: {wallet.balance}."})
        wallet.balance -= amount
        wallet.save(update_fields=("balance", "updated_at"))
        Transaction.objects.create(
            wallet=wallet,
            type=Transaction.Type.ADMIN_DEBIT,
            amount=amount,
            reference=f"admin-debit-{wallet.id}-{timezone.now().timestamp()}",
            status=Transaction.Status.COMPLETED,
        )


# ``wallet_contact_fee_recipient`` is also the fallback platform wallet for
# commission, so it is not editable by wallet managers here. Change it from the
# super-admin-only platform settings endpoint instead.
WALLET_SETTING_KEYS = [
    "wallet_contact_fee",
    "wallet_contact_duration_days",
    "wallet_admin_credit_fee_percent",
]

WALLET_SETTING_DEFAULTS = {
    "wallet_contact_fee": {
        "value": "500.00",
        "value_type": "decimal",
        "label": "Seller Contact Fee",
    },
    "wallet_contact_duration_days": {
        "value": "3",
        "value_type": "decimal",
        "label": "Contact Access Duration (Days)",
    },
    "wallet_admin_credit_fee_percent": {
        "value": "1.00",
        "value_type": "decimal",
        "label": "Admin Credit Fee (%)",
    },
}


def _get_admin_credit_fee_percent():
    key = "wallet_admin_credit_fee_percent"
    try:
        fee_percent = Decimal(str(PlatformSetting.get_value(key, "1.00")))
    except (InvalidOperation, TypeError, ValueError) as exc:
        raise ValidationError({key: "The admin credit fee setting is invalid."}) from exc
    if not fee_percent.is_finite() or fee_percent < 0 or fee_percent >= 100:
        raise ValidationError({key: "The admin credit fee must be between 0 and 100 percent."})
    return fee_percent


class AdminWalletSettingsView(generics.GenericAPIView):
    required_staff_permission = "manage_wallets"

    def get_permissions(self):
        if self.request.method in permissions.SAFE_METHODS:
            return [permissions.IsAuthenticated(), HasStaffPermission()]
        return [permissions.IsAuthenticated(), IsSuperuser()]

    def get(self, request, *args, **kwargs):
        settings = [
            PlatformSetting.objects.get_or_create(
                key=key,
                defaults={"key": key, **WALLET_SETTING_DEFAULTS[key]},
            )[0]
            for key in WALLET_SETTING_KEYS
        ]
        serializer = PlatformSettingSerializer(settings, many=True)
        return Response(serializer.data)

    def put(self, request, *args, **kwargs):
        serializer = PlatformSettingUpdateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        updates = serializer.validated_data["settings"]
        updated = []
        for key, value in updates.items():
            if key not in WALLET_SETTING_KEYS:
                continue

            if isinstance(value, bool):
                raise ValidationError({"settings": {key: "Enter a valid value."}})

            if key in ("wallet_contact_fee", "wallet_admin_credit_fee_percent"):
                try:
                    amount = Decimal(str(value))
                    is_valid_amount = (
                        amount.is_finite()
                        and amount >= 0
                        and amount.quantize(Decimal("0.01")) == amount
                    )
                    if key == "wallet_admin_credit_fee_percent":
                        is_valid_amount = is_valid_amount and amount < 100
                except (InvalidOperation, TypeError, ValueError):
                    raise ValidationError({"settings": {key: "Enter a valid fee amount."}})
                if not is_valid_amount:
                    message = (
                        "Fee percentage must be from 0 to less than 100 with at most 2 decimal places."
                        if key == "wallet_admin_credit_fee_percent"
                        else "Fee must be a non-negative amount with at most 2 decimal places."
                    )
                    raise ValidationError({"settings": {key: message}})
                value = format(amount, ".2f")
            else:
                try:
                    duration_days = int(value)
                except (OverflowError, TypeError, ValueError):
                    raise ValidationError({
                        "settings": {key: "Duration must be a positive whole number of days."}
                    })
                if duration_days < 1 or str(value).strip() != str(duration_days):
                    raise ValidationError({
                        "settings": {key: "Duration must be a positive whole number of days."}
                    })
                value = str(duration_days)

            PlatformSetting.objects.update_or_create(
                key=key,
                defaults={**WALLET_SETTING_DEFAULTS[key], "value": value},
            )
            updated.append(key)
        return Response({"updated": updated}, status=status.HTTP_200_OK)


class AdminWalletExportView(AdminExportMixin, views.APIView):
    permission_classes = (HasStaffPermission,)
    required_staff_permission = "view_wallets"
    export_model = Wallet
    export_fields = ["id", "user__email", "balance", "status", "created_at", "updated_at"]
    export_headers = ["ID", "User Email", "Balance", "Status", "Created", "Updated"]
    export_filename = "wallets"

    def filter_export_queryset(self, qs, request):
        from django.db.models import Q as Q_
        search = request.query_params.get("search", "").strip()
        if search:
            qs = qs.filter(Q_(user__email__icontains=search) | Q_(user__first_name__icontains=search) | Q_(user__last_name__icontains=search))
        status = request.query_params.get("status", "").strip()
        if status:
            qs = qs.filter(status=status)
        return qs.order_by("-created_at")


class WithdrawalOtpConflict(APIException):
    status_code = status.HTTP_409_CONFLICT
    default_detail = "This withdrawal authorization is already being processed."


class AdminWalletWithdrawalOtpBaseView(generics.GenericAPIView):
    permission_classes = (permissions.IsAuthenticated, IsSuperuser)
    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = "withdrawal_otp"
    serializer_class = AdminWithdrawalOtpSerializer

    def _validate_otp_state(self, tx):
        if tx.status != Transaction.Status.PENDING:
            raise ValidationError("This withdrawal is no longer awaiting authorization.")
        if tx.withdrawal_provider_status != "otp":
            raise ValidationError("This withdrawal does not require OTP authorization.")
        if not tx.withdrawal_transfer_code:
            raise ValidationError("Paystack did not provide a transfer code for this withdrawal.")
        if tx.withdrawal_processing_started_at is not None:
            raise WithdrawalOtpConflict()

    def _claim_withdrawal(self, wallet_id, transaction_id):
        wallet = get_object_or_404(Wallet, pk=wallet_id)
        get_object_or_404(
            Transaction,
            pk=transaction_id,
            wallet=wallet,
            type=Transaction.Type.WITHDRAWAL,
        )
        with db_transaction.atomic():
            tx = Transaction.objects.select_for_update().select_related(
                "wallet", "wallet__user"
            ).get(pk=transaction_id)
            self._validate_otp_state(tx)
            tx.withdrawal_processing_started_at = timezone.now()
            tx.save(update_fields=("withdrawal_processing_started_at",))
        return wallet, tx

    def _clear_claim(self, transaction_id):
        Transaction.objects.filter(
            pk=transaction_id,
            status=Transaction.Status.PENDING,
            withdrawal_provider_status="otp",
        ).update(withdrawal_processing_started_at=None)

    def _wallet_payload(self, wallet):
        wallet = Wallet.objects.select_related("user").get(pk=wallet.pk)
        return AdminWalletDetailSerializer(wallet).data

    def _audit(self, request, tx, action, provider_status, audit_status="success"):
        log_audit(
            request.user,
            action,
            "wallets",
            target_user=tx.wallet.user,
            resource_type="wallet_withdrawal",
            resource_id=tx.id,
            resource_ref=tx.reference,
            description=action.replace("_", " ").capitalize(),
            details={
                "transaction_id": tx.id,
                "provider_status": provider_status,
            },
            status=audit_status,
            request=request,
        )


class AdminWalletWithdrawalFinalizeOtpView(AdminWalletWithdrawalOtpBaseView):
    def post(self, request, wallet_id, transaction_id):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        wallet, tx = self._claim_withdrawal(wallet_id, transaction_id)
        try:
            result = finalize_transfer(
                tx.withdrawal_transfer_code,
                serializer.validated_data["otp"],
                reference=tx.reference,
            )
        except PaystackRejectedError as exc:
            self._clear_claim(tx.pk)
            message = safe_paystack_error_message(
                exc, "Paystack rejected the OTP. Check it and try again."
            )
            self._audit(request, tx, "withdrawal_otp_finalization", "rejected", "failed")
            return Response(
                {"message": message, "wallet": self._wallet_payload(wallet)},
                status=status.HTTP_400_BAD_REQUEST,
            )
        except PaystackAmbiguousError:
            message = (
                "Could not confirm OTP authorization. Do not retry immediately; "
                "the withdrawal will be verified automatically."
            )
            self._audit(request, tx, "withdrawal_otp_finalization", "unknown", "failed")
            return Response(
                {"message": message, "wallet": self._wallet_payload(wallet)},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )

        if result.status == "success":
            _complete_withdrawal(
                tx.pk, result.reference, result.fee, result.transfer_code
            )
            tx.refresh_from_db()
            if tx.status != Transaction.Status.COMPLETED:
                raise WithdrawalOtpConflict()
            message = "Withdrawal completed successfully."
            response_status = status.HTTP_200_OK
        elif result.status in {"failed", "reversed"}:
            _release_reserved_withdrawal(
                tx.pk, "Paystack reported this withdrawal as failed."
            )
            tx.refresh_from_db()
            if tx.status != Transaction.Status.FAILED:
                raise WithdrawalOtpConflict()
            message = "Paystack reported the withdrawal as failed. The reserved funds were returned."
            response_status = status.HTTP_200_OK
        else:
            _mark_withdrawal_provider_state(tx.pk, result)
            tx.refresh_from_db()
            if tx.status != Transaction.Status.PENDING:
                raise WithdrawalOtpConflict()
            if result.status == "otp":
                message = "Paystack still requires OTP authorization. Check the code and try again."
            elif result.status == "pending":
                message = "OTP accepted. Paystack is now processing the transfer."
            else:
                message = "Paystack returned an unrecognized state. The withdrawal remains pending for verification."
            response_status = status.HTTP_202_ACCEPTED

        self._audit(request, tx, "withdrawal_otp_finalization", result.status)
        return Response(
            {"message": message, "wallet": self._wallet_payload(wallet)},
            status=response_status,
        )


class AdminWalletWithdrawalResendOtpView(AdminWalletWithdrawalOtpBaseView):
    def post(self, request, wallet_id, transaction_id):
        wallet, tx = self._claim_withdrawal(wallet_id, transaction_id)
        try:
            resend_transfer_otp(tx.withdrawal_transfer_code)
        except PaystackRejectedError as exc:
            self._clear_claim(tx.pk)
            message = safe_paystack_error_message(exc, "Paystack rejected the OTP resend request.")
            self._audit(request, tx, "withdrawal_otp_resend", "rejected", "failed")
            return Response(
                {"message": message, "wallet": self._wallet_payload(wallet)},
                status=status.HTTP_400_BAD_REQUEST,
            )
        except PaystackAmbiguousError:
            self._clear_claim(tx.pk)
            message = "Could not confirm whether Paystack resent the OTP. Please try again shortly."
            self._audit(request, tx, "withdrawal_otp_resend", "unknown", "failed")
            return Response(
                {"message": message, "wallet": self._wallet_payload(wallet)},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )

        now = timezone.now()
        updated = Transaction.objects.filter(
            pk=tx.pk,
            status=Transaction.Status.PENDING,
            withdrawal_provider_status="otp",
        ).update(
            withdrawal_otp_last_sent_at=now,
            withdrawal_processing_started_at=None,
        )
        if not updated:
            raise WithdrawalOtpConflict()
        tx.refresh_from_db()
        notify_withdrawal_otp_required(tx, resent=True)
        self._audit(request, tx, "withdrawal_otp_resend", "otp")
        return Response({
            "message": "A new OTP has been sent to the business phone.",
            "wallet": self._wallet_payload(wallet),
        })

