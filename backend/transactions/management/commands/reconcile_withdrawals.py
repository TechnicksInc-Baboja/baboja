"""Resolve withdrawals whose Paystack outcome was delayed or uncertain.

Pending withdrawals keep their reservation until Paystack confirms success or a
terminal failure. Older rows that were incorrectly marked completed before
provider status was recorded are verified and corrected only when Paystack says
the transfer did not succeed.
"""
from decimal import Decimal
from datetime import timedelta

from django.core.management.base import BaseCommand
from django.db import transaction as db_transaction
from django.db.models import Q
from django.utils import timezone

from transactions.models import Transaction
from transactions.paystack import (
    PaystackTransferNotFoundError,
    TransferResult,
    verify_transfer,
)
from transactions.tasks import (
    WITHDRAWAL_CLAIM_TIMEOUT,
    _complete_withdrawal,
    _mark_withdrawal_provider_state,
    _release_reserved_withdrawal,
)

FAILED_TRANSFER_STATUSES = {"failed", "reversed"}
# Allow Paystack's transfer lookup time to settle before treating absence as definitive.
NOT_FOUND_RETRY_DELAY = timedelta(minutes=10)


def _can_retry_missing_transfer(tx, retry_before, claim_expired_before):
    return (
        tx.status == Transaction.Status.PENDING
        and tx.withdrawal_attempted_at is not None
        and tx.withdrawal_attempted_at <= retry_before
        and tx.withdrawal_provider_status == ""
        and not tx.withdrawal_transfer_code
        and bool(tx.withdrawal_recipient_code or tx.withdrawal_encrypted_details)
        and (
            tx.withdrawal_processing_started_at is None
            or tx.withdrawal_processing_started_at <= claim_expired_before
        )
    )


def _transfer_fee(data):
    raw = (data or {}).get("fee", (data or {}).get("fees"))
    if raw in (None, ""):
        return Decimal("0.00")
    try:
        fee = Decimal(str(raw)) / Decimal("100")
    except (ArithmeticError, TypeError, ValueError):
        return Decimal("0.00")
    return max(fee, Decimal("0.00")).quantize(Decimal("0.01"))


class Command(BaseCommand):
    help = "Verify and reconcile pending or legacy unverified withdrawals."

    def add_arguments(self, parser):
        parser.add_argument(
            "--reference",
            help="Only reconcile the withdrawal with this exact reference.",
        )
        parser.add_argument(
            "--limit",
            type=int,
            default=200,
            help="Maximum number of withdrawals to inspect (default 200).",
        )
        parser.add_argument(
            "--dry-run",
            action="store_true",
            help="Report what would change without writing anything.",
        )

    def handle(self, *args, **options):
        dry_run = options["dry_run"]
        now = timezone.now()
        reconcile_before = now - timedelta(minutes=2)
        claim_expired_before = now - WITHDRAWAL_CLAIM_TIMEOUT
        retry_before = now - NOT_FOUND_RETRY_DELAY
        qs = Transaction.objects.filter(
            type=Transaction.Type.WITHDRAWAL,
        ).filter(
            Q(status=Transaction.Status.PENDING)
            | Q(
                status=Transaction.Status.COMPLETED,
                withdrawal_provider_status="",
                withdrawal_attempted_at__isnull=False,
            )
        ).filter(
            Q(
                withdrawal_processing_started_at__isnull=True,
                withdrawal_attempted_at__isnull=True,
                created_at__lte=reconcile_before,
            )
            | Q(withdrawal_attempted_at__lte=reconcile_before)
        ).filter(
            Q(withdrawal_processing_started_at__isnull=True)
            | Q(withdrawal_processing_started_at__lte=claim_expired_before)
        ).order_by("created_at")
        if options["reference"]:
            qs = qs.filter(reference=options["reference"])
        if options["limit"]:
            qs = qs[: options["limit"]]

        completed = 0
        released = 0
        still_pending = 0
        retry_ready = 0
        errors = 0

        for tx in qs:
            if not tx.reference:
                self.stderr.write(
                    f"Transaction #{tx.pk} has no reference; cannot reconcile."
                )
                errors += 1
                continue

            try:
                data = verify_transfer(tx.reference)
            except PaystackTransferNotFoundError:
                if dry_run:
                    if _can_retry_missing_transfer(
                        tx, retry_before, claim_expired_before,
                    ):
                        retry_ready += 1
                        self.stdout.write(
                            f"[dry-run] would make #{tx.pk} ({tx.reference}) "
                            "eligible for redispatch."
                        )
                    else:
                        still_pending += 1
                        self.stdout.write(
                            f"#{tx.pk} ({tx.reference}) remains reserved; "
                            "it is not yet safe to redispatch."
                        )
                elif self._reset_missing_transfer_attempt(
                    tx.pk,
                    tx.withdrawal_attempted_at,
                    retry_before,
                    claim_expired_before,
                ):
                    retry_ready += 1
                    self.stdout.write(
                        f"#{tx.pk} ({tx.reference}) is eligible for redispatch."
                    )
                else:
                    still_pending += 1
                    self.stdout.write(
                        f"#{tx.pk} ({tx.reference}) remains reserved; "
                        "it is not yet safe to redispatch."
                    )
                continue
            except Exception as exc:
                self.stderr.write(
                    f"Transaction #{tx.pk} ({tx.reference}): {exc}"
                )
                errors += 1
                continue

            status_value = str((data or {}).get("status") or "unknown").lower()
            result = TransferResult(
                reference=str((data or {}).get("reference") or tx.reference),
                fee=_transfer_fee(data),
                status=status_value,
                transfer_code=str((data or {}).get("transfer_code") or ""),
            )
            legacy_completed = tx.status == Transaction.Status.COMPLETED

            if dry_run:
                if status_value == "success":
                    action = "confirm completed"
                    completed += 1
                elif status_value in FAILED_TRANSFER_STATUSES:
                    action = f"release NGN {tx.amount}"
                    released += 1
                else:
                    action = f"keep pending as {status_value}"
                    still_pending += 1
                self.stdout.write(
                    f"[dry-run] would {action} for #{tx.pk} ({tx.reference})"
                )
                continue

            if status_value == "success":
                if legacy_completed:
                    if self._record_verified_completion(tx.pk, result):
                        completed += 1
                elif self._complete_withdrawal(tx, result):
                    completed += 1
            elif status_value in FAILED_TRANSFER_STATUSES:
                if legacy_completed:
                    self._restore_pending(tx.pk)
                if _release_reserved_withdrawal(
                    tx.pk, "Paystack reported this withdrawal as failed."
                ):
                    released += 1
            else:
                if legacy_completed:
                    self._restore_pending(tx.pk)
                _mark_withdrawal_provider_state(tx.pk, result)
                still_pending += 1
                self.stdout.write(
                    f"#{tx.pk} ({tx.reference}) remains '{status_value}'."
                )

        prefix = "[dry-run] " if dry_run else ""
        self.stdout.write(
            self.style.SUCCESS(
                f"{prefix}completed={completed} released={released} "
                f"still_pending={still_pending} retry_ready={retry_ready} "
                f"errors={errors}"
            )
        )

    def _reset_missing_transfer_attempt(
        self,
        transaction_id,
        expected_attempted_at,
        retry_before,
        claim_expired_before,
    ):
        with db_transaction.atomic():
            try:
                tx = Transaction.objects.select_for_update().get(pk=transaction_id)
            except Transaction.DoesNotExist:
                return False
            if (
                tx.withdrawal_attempted_at != expected_attempted_at
                or not _can_retry_missing_transfer(
                    tx, retry_before, claim_expired_before,
                )
            ):
                return False
            tx.withdrawal_attempted_at = None
            tx.withdrawal_processing_started_at = None
            tx.save(update_fields=(
                "withdrawal_attempted_at",
                "withdrawal_processing_started_at",
            ))
            return True

    def _record_verified_completion(self, transaction_id, result):
        with db_transaction.atomic():
            tx = Transaction.objects.select_for_update().get(pk=transaction_id)
            if tx.status != Transaction.Status.COMPLETED:
                return False
            tx.fee = result.fee
            tx.withdrawal_transfer_code = result.transfer_code or tx.withdrawal_transfer_code
            tx.withdrawal_provider_status = "success"
            tx.withdrawal_processing_started_at = None
            tx.withdrawal_failure_reason = ""
            tx.save(update_fields=(
                "fee", "withdrawal_transfer_code", "withdrawal_provider_status",
                "withdrawal_processing_started_at", "withdrawal_failure_reason",
            ))
            return True

    def _restore_pending(self, transaction_id):
        with db_transaction.atomic():
            tx = Transaction.objects.select_for_update().get(pk=transaction_id)
            if (
                tx.status == Transaction.Status.COMPLETED
                and tx.withdrawal_provider_status != "success"
            ):
                tx.status = Transaction.Status.PENDING
                tx.save(update_fields=("status",))

    def _complete_withdrawal(self, tx, result):
        return _complete_withdrawal(
            tx.pk, result.reference, result.fee, result.transfer_code
        )
