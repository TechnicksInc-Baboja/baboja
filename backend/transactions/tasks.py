import logging
from datetime import timedelta

from celery import shared_task
from django.core.management import call_command
from django.db import transaction as db_transaction
from django.db.models import Q
from django.utils import timezone

from marketplace.models import Notification

from .models import Transaction, Wallet
from .paystack import (
    PaystackAmbiguousError,
    PaystackRejectedError,
    create_transfer_recipient,
    initiate_transfer,
    safe_paystack_error_message,
)
from .withdrawals import decrypt_withdrawal_details, notify_withdrawal_otp_required

logger = logging.getLogger(__name__)

WITHDRAWAL_CLAIM_TIMEOUT = timedelta(minutes=10)


@shared_task(name="transactions.tasks.process_withdrawal")
def process_withdrawal(transaction_id):
    """Initiate a reserved transfer once; uncertain outcomes stay reserved."""
    now = timezone.now()
    with db_transaction.atomic():
        try:
            tx = Transaction.objects.select_for_update().get(
                pk=transaction_id,
                type=Transaction.Type.WITHDRAWAL,
            )
        except Transaction.DoesNotExist:
            logger.error("Withdrawal transaction #%s does not exist", transaction_id)
            return "missing"

        if tx.status != Transaction.Status.PENDING:
            return "not_pending"
        if tx.withdrawal_attempted_at is not None:
            return "already_attempted"
        if (
            tx.withdrawal_processing_started_at is not None
            and tx.withdrawal_processing_started_at > now - WITHDRAWAL_CLAIM_TIMEOUT
        ):
            return "already_processing"
        if not tx.withdrawal_recipient_code and not tx.withdrawal_encrypted_details:
            logger.error("Withdrawal transaction #%s has no bank details", tx.pk)
            return "missing_recipient"

        tx.withdrawal_processing_started_at = now
        tx.save(update_fields=("withdrawal_processing_started_at",))
        recipient_code = tx.withdrawal_recipient_code
        encrypted_details = tx.withdrawal_encrypted_details

    if not recipient_code:
        try:
            bank_details = decrypt_withdrawal_details(encrypted_details)
            recipient_code = create_transfer_recipient(
                name=bank_details["account_name"],
                account_number=bank_details["account_number"],
                bank_code=bank_details["bank_code"],
            )
        except Exception as exc:
            failure_reason = safe_paystack_error_message(
                exc,
                "Bank verification or recipient creation failed. "
                "Please check the account details and try again.",
            )
            logger.warning(
                "Bank verification or recipient creation failed for withdrawal #%s: %s",
                transaction_id,
                failure_reason,
            )
            _release_reserved_withdrawal(transaction_id, failure_reason)
            return "failed"

        with db_transaction.atomic():
            tx = Transaction.objects.select_for_update().get(pk=transaction_id)
            if (
                tx.status != Transaction.Status.PENDING
                or tx.withdrawal_processing_started_at != now
            ):
                return "claim_lost"
            tx.withdrawal_recipient_code = recipient_code
            tx.withdrawal_encrypted_details = ""
            tx.save(update_fields=(
                "withdrawal_recipient_code", "withdrawal_encrypted_details"
            ))

    with db_transaction.atomic():
        tx = Transaction.objects.select_for_update().get(pk=transaction_id)
        if (
            tx.status != Transaction.Status.PENDING
            or tx.withdrawal_attempted_at is not None
            or tx.withdrawal_processing_started_at != now
        ):
            return "claim_lost"
        tx.withdrawal_attempted_at = timezone.now()
        tx.save(update_fields=("withdrawal_attempted_at",))
        amount = tx.amount
        reference = tx.reference
        email = tx.wallet.user.email

    try:
        transfer_result = initiate_transfer(
            amount=amount,
            recipient_code=recipient_code,
            reason=f"Wallet withdrawal by {email}",
            reference=reference,
        )
    except PaystackAmbiguousError:
        with db_transaction.atomic():
            Transaction.objects.filter(
                pk=transaction_id,
                status=Transaction.Status.PENDING,
            ).update(withdrawal_processing_started_at=None)
        logger.warning(
            "Withdrawal #%s has an ambiguous Paystack outcome; it remains reserved.",
            transaction_id,
        )
        return "pending_reconciliation"
    except PaystackRejectedError as exc:
        failure_reason = safe_paystack_error_message(
            exc, "Paystack rejected the withdrawal."
        )
        logger.warning(
            "Paystack rejected withdrawal #%s: %s", transaction_id, failure_reason
        )
        _release_reserved_withdrawal(transaction_id, failure_reason)
        return "failed"

    if transfer_result.status == "success":
        return (
            "completed"
            if _complete_withdrawal(
                transaction_id,
                transfer_result.reference,
                transfer_result.fee,
                transfer_result.transfer_code,
            )
            else "already_finalized"
        )
    if transfer_result.status == "otp":
        changed = _mark_withdrawal_provider_state(transaction_id, transfer_result)
        return "awaiting_otp" if changed else "already_finalized"
    if transfer_result.status in {"failed", "reversed"}:
        _release_reserved_withdrawal(
            transaction_id, "Paystack reported this withdrawal as failed."
        )
        return "failed"

    _mark_withdrawal_provider_state(transaction_id, transfer_result)
    return "pending_reconciliation"


def _mark_withdrawal_provider_state(transaction_id, transfer_result):
    now = timezone.now()
    with db_transaction.atomic():
        try:
            tx = Transaction.objects.select_for_update().select_related(
                "wallet", "wallet__user"
            ).get(pk=transaction_id)
        except Transaction.DoesNotExist:
            logger.error("Withdrawal transaction #%s disappeared", transaction_id)
            return False
        if tx.status != Transaction.Status.PENDING:
            return False

        newly_requires_otp = (
            transfer_result.status == "otp" and tx.withdrawal_provider_status != "otp"
        )
        tx.withdrawal_provider_status = transfer_result.status
        if transfer_result.transfer_code:
            tx.withdrawal_transfer_code = transfer_result.transfer_code
        if transfer_result.status == "otp":
            if tx.withdrawal_otp_required_at is None:
                tx.withdrawal_otp_required_at = now
            if tx.withdrawal_otp_last_sent_at is None:
                tx.withdrawal_otp_last_sent_at = now
        tx.withdrawal_processing_started_at = None
        tx.save(update_fields=(
            "withdrawal_provider_status", "withdrawal_transfer_code",
            "withdrawal_otp_required_at", "withdrawal_otp_last_sent_at",
            "withdrawal_processing_started_at",
        ))
        if newly_requires_otp:
            notify_withdrawal_otp_required(tx)
        return True


def _complete_withdrawal(
    transaction_id, transfer_reference, transfer_fee, transfer_code=""
):
    with db_transaction.atomic():
        try:
            tx = Transaction.objects.select_for_update().select_related(
                "wallet", "wallet__user"
            ).get(pk=transaction_id)
        except Transaction.DoesNotExist:
            logger.error("Withdrawal transaction #%s disappeared", transaction_id)
            return False
        if tx.status != Transaction.Status.PENDING:
            return False

        tx.status = Transaction.Status.COMPLETED
        tx.fee = transfer_fee
        if transfer_reference:
            tx.reference = transfer_reference
        if transfer_code:
            tx.withdrawal_transfer_code = transfer_code
        tx.withdrawal_provider_status = "success"
        tx.withdrawal_encrypted_details = ""
        tx.withdrawal_recipient_code = ""
        tx.withdrawal_processing_started_at = None
        tx.withdrawal_failure_reason = ""
        tx.save(update_fields=(
            "status", "reference", "fee", "withdrawal_transfer_code",
            "withdrawal_provider_status", "withdrawal_encrypted_details",
            "withdrawal_recipient_code", "withdrawal_processing_started_at",
            "withdrawal_failure_reason",
        ))
        Notification.objects.create(
            recipient=tx.wallet.user,
            type=Notification.Type.WALLET_WITHDRAWAL,
            title="Withdrawal Successful",
            message=f"Your withdrawal of ₦{tx.amount} has been sent.",
        )
        return True


def _release_reserved_withdrawal(transaction_id, failure_reason=""):
    with db_transaction.atomic():
        try:
            wallet_id = Transaction.objects.values_list(
                "wallet_id", flat=True
            ).get(pk=transaction_id)
        except Transaction.DoesNotExist:
            logger.error("Withdrawal transaction #%s disappeared", transaction_id)
            return False

        wallet = Wallet.objects.select_for_update().get(pk=wallet_id)
        tx = Transaction.objects.select_for_update().get(pk=transaction_id)
        if tx.status != Transaction.Status.PENDING:
            return False

        wallet.balance += tx.amount
        wallet.save(update_fields=("balance", "updated_at"))
        tx.status = Transaction.Status.FAILED
        tx.withdrawal_encrypted_details = ""
        tx.withdrawal_recipient_code = ""
        tx.withdrawal_processing_started_at = None
        tx.withdrawal_provider_status = "failed"
        tx.withdrawal_failure_reason = failure_reason
        tx.save(update_fields=(
            "status", "withdrawal_encrypted_details", "withdrawal_recipient_code",
            "withdrawal_processing_started_at", "withdrawal_provider_status",
            "withdrawal_failure_reason",
        ))
        Notification.objects.create(
            recipient=wallet.user,
            type=Notification.Type.WALLET_WITHDRAWAL,
            title="Withdrawal Failed — Funds Returned",
            message=(
                f"Your withdrawal of ₦{tx.amount} could not be completed. "
                "The amount has been returned to your wallet."
            ),
        )
        logger.info("Released reserved funds for withdrawal #%s", transaction_id)
        return True


@shared_task(name="transactions.tasks.dispatch_pending_withdrawals")
def dispatch_pending_withdrawals(limit=200):
    """Recover pending withdrawals whose first task was not published."""
    stale_before = timezone.now() - WITHDRAWAL_CLAIM_TIMEOUT
    transaction_ids = list(
        Transaction.objects.filter(
            type=Transaction.Type.WITHDRAWAL,
            status=Transaction.Status.PENDING,
            withdrawal_attempted_at__isnull=True,
        ).filter(
            Q(withdrawal_recipient_code__gt="")
            | Q(withdrawal_encrypted_details__gt="")
        ).filter(
            Q(withdrawal_processing_started_at__isnull=True)
            | Q(withdrawal_processing_started_at__lte=stale_before)
        ).order_by("created_at").values_list("pk", flat=True)[:limit]
    )
    queued = 0
    for transaction_id in transaction_ids:
        try:
            process_withdrawal.delay(transaction_id)
            queued += 1
        except Exception:
            logger.exception(
                "Could not redispatch withdrawal transaction #%s", transaction_id
            )
    return queued


@shared_task(name="transactions.tasks.reconcile_pending_withdrawals")
def reconcile_pending_withdrawals():
    """Periodically reconcile transfer outcomes that could not be confirmed."""
    call_command("reconcile_withdrawals", limit=200)
