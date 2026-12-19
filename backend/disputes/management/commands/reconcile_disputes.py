"""Resolve disputes whose escrow was already finalised outside the dispute flow.

Refunding or releasing an escrow from the Escrow admin page used to leave any
open dispute on that order stranded: the dispute action endpoints only accept
``disputed`` / ``under_review`` escrows, so every financial action failed with
"Escrow status ... does not allow this action."

Run this once after deploying the reconciliation change to repair historical
rows. It is idempotent and only touches open/reviewing disputes.
"""
from django.core.management.base import BaseCommand
from django.db import transaction

from disputes.models import Dispute
from disputes.services import resolve_open_disputes_for_escrow
from marketplace.models import Escrow, EscrowStatus, Order


# escrow status -> (dispute status, resolution type)
RESOLUTIONS = {
    EscrowStatus.REFUNDED: (Dispute.Status.RESOLVED, Dispute.ResolutionType.FULL_REFUND),
    EscrowStatus.RELEASED: (Dispute.Status.RESOLVED, Dispute.ResolutionType.FULL_RELEASE),
    EscrowStatus.SETTLED: (Dispute.Status.RESOLVED, Dispute.ResolutionType.SPLIT),
    EscrowStatus.CANCELLED: (Dispute.Status.REJECTED, None),
}


class Command(BaseCommand):
    help = (
        "Resolve open/reviewing disputes whose escrow is already refunded, "
        "released, settled, or cancelled."
    )

    def add_arguments(self, parser):
        parser.add_argument(
            "--dry-run",
            action="store_true",
            help="Report what would change without writing anything.",
        )

    def handle(self, *args, **options):
        dry_run = options["dry_run"]
        disputes = (
            Dispute.objects.filter(
                status__in=(Dispute.Status.OPEN, Dispute.Status.REVIEWING),
            )
            .select_related("order__escrow")
            .order_by("pk")
        )

        reconciled = 0
        for dispute in disputes:
            escrow = getattr(dispute.order, "escrow", None)
            if escrow is None:
                continue
            resolution = RESOLUTIONS.get(escrow.status)
            if resolution is None:
                continue

            dispute_status, resolution_type = resolution
            label = (
                f"dispute #{dispute.pk} (order #{dispute.order_id}) "
                f"escrow={escrow.status} -> {dispute_status}"
            )

            if dry_run:
                self.stdout.write(f"[dry-run] would reconcile {label}")
                reconciled += 1
                continue

            with transaction.atomic():
                Order.objects.select_for_update(of=("self",)).get(
                    pk=escrow.order_id,
                )
                locked = Escrow.objects.select_for_update(of=("self",)).get(
                    pk=escrow.pk,
                )
                is_split = locked.status == EscrowStatus.SETTLED
                changed = resolve_open_disputes_for_escrow(
                    locked,
                    resolution_type=resolution_type,
                    dispute_status=dispute_status,
                    note=f"Auto-reconciled: escrow already {locked.status}.",
                    action="reconcile_escrow",
                    settled_amount_buyer=locked.settled_amount_buyer if is_split else None,
                    settled_amount_seller=locked.settled_amount_seller if is_split else None,
                )
                reconciled += changed
                if changed:
                    self.stdout.write(f"Reconciled {label}")

        if not reconciled:
            self.stdout.write(self.style.SUCCESS("No open disputes needed reconciliation."))
        elif dry_run:
            self.stdout.write(
                self.style.WARNING(f"{reconciled} dispute(s) would be reconciled.")
            )
        else:
            self.stdout.write(self.style.SUCCESS(f"Reconciled {reconciled} dispute(s)."))
