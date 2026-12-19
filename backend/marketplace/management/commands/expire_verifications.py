"""Cancel unfunded escrows after their verification or funding window.

Unverified escrows and fully verified escrows waiting for buyer funding cannot
remain pending indefinitely. Buyer-caused failures are counted once; a buyer
who verified while the seller did not is not penalised.
"""
from datetime import timedelta

from django.conf import settings
from django.core.management.base import BaseCommand
from django.db import transaction
from django.db.models import Q
from django.utils import timezone

from marketplace.escrow import notify
from marketplace.models import (
    Escrow,
    EscrowStatus,
    Notification,
    Order,
    OrderStatus,
)
from marketplace.views import create_audit_log


class Command(BaseCommand):
    help = "Cancel expired unfunded escrows and count buyer-caused nonpayment strikes."

    def add_arguments(self, parser):
        parser.add_argument(
            "--hours",
            type=int,
            default=None,
            help="Verification timeout in hours (defaults to ESCROW_VERIFICATION_TIMEOUT_HOURS / 48).",
        )
        parser.add_argument(
            "--funding-hours",
            type=int,
            default=None,
            help="Funding timeout after both parties verify (defaults to ESCROW_FUNDING_TIMEOUT_HOURS / 48).",
        )

    def handle(self, *args, **options):
        verification_hours = options.get("hours") or int(
            getattr(settings, "ESCROW_VERIFICATION_TIMEOUT_HOURS", 48)
        )
        funding_hours = options.get("funding-hours") or int(
            getattr(settings, "ESCROW_FUNDING_TIMEOUT_HOURS", 48)
        )
        now = timezone.now()
        verification_cutoff = now - timedelta(hours=verification_hours)
        funding_cutoff = now - timedelta(hours=funding_hours)

        stale_ids = list(
            Escrow.objects.filter(
                Q(
                    status__in=[EscrowStatus.PENDING, EscrowStatus.VERIFICATION_PENDING],
                    updated_at__lt=verification_cutoff,
                )
                | Q(status=EscrowStatus.VERIFIED, updated_at__lt=funding_cutoff)
            ).values_list("id", "order_id")
        )

        expired = 0
        strikes = 0
        for escrow_id, order_id in stale_ids:
            with transaction.atomic():
                order = (
                    Order.objects.select_for_update(of=("self",))
                    .select_related("buyer_request", "buyer", "seller")
                    .filter(pk=order_id)
                    .first()
                )
                if order is None:
                    continue
                escrow = (
                    Escrow.objects.select_for_update(of=("self",))
                    .filter(pk=escrow_id, order_id=order_id)
                    .first()
                )
                if escrow is None:
                    continue

                if escrow.status in (EscrowStatus.PENDING, EscrowStatus.VERIFICATION_PENDING):
                    if escrow.updated_at >= verification_cutoff:
                        continue
                    buyer_fault = escrow.buyer_verified_at is None
                    strike_reason = (
                        "buyer_not_verified" if buyer_fault else "seller_not_verified"
                    )
                    window = "verification"
                elif escrow.status == EscrowStatus.VERIFIED:
                    if escrow.updated_at >= funding_cutoff:
                        continue
                    buyer_fault = True
                    strike_reason = "verified_not_funded"
                    window = "funding"
                else:
                    continue

                if order.status != OrderStatus.PENDING_PAYMENT:
                    continue

                from_status = escrow.status
                escrow.status = EscrowStatus.CANCELLED
                escrow.cancelled_at = now
                escrow.save(update_fields=("status", "cancelled_at", "updated_at"))

                order.status = OrderStatus.CANCELLED
                order.cancelled_at = now
                order.save(update_fields=("status", "cancelled_at", "updated_at"))

                create_audit_log(
                    escrow,
                    f"{window.title()} window expired — escrow auto-cancelled",
                    from_status,
                    EscrowStatus.CANCELLED,
                    None,
                )
                if buyer_fault:
                    from marketplace.nonpayment import record_buyer_nonpayment_strike

                    strikes += int(record_buyer_nonpayment_strike(escrow, strike_reason))
                expired += 1

            demand_title = order.buyer_request.title
            message = (
                f"The {window} window for '{demand_title}' has expired and "
                "the transaction has been cancelled."
            )
            notify(
                order.buyer,
                Notification.Type.VERIFICATION_EXPIRED,
                title="Escrow Expired",
                message=message,
                reference_id=order.id,
            )
            notify(
                order.seller,
                Notification.Type.VERIFICATION_EXPIRED,
                title="Escrow Expired",
                message=message,
                reference_id=order.id,
            )

        self.stdout.write(
            self.style.SUCCESS(
                f"Expired {expired} escrow(s) and recorded {strikes} buyer nonpayment strike(s)."
            )
        )
