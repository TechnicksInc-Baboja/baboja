"""Backfill existing demands into the matching state machine.

For each BuyerRequest, creates DemandStateLog entries based on real
marketplace activity. Patches created_at to match demand creation time.
"""
import logging

from django.core.management.base import BaseCommand
from django.utils import timezone

logger = logging.getLogger(__name__)


class Command(BaseCommand):
    help = "Backfill existing demands into matching engine state machine"

    def add_arguments(self, parser):
        parser.add_argument(
            "--force", action="store_true",
            help="Re-process demands that already have log entries",
        )

    def handle(self, *args, **options):
        from marketplace.models import BuyerRequest, Offer, Order, OrderStatus
        from ...models import DemandMatchState, DemandStateLog

        force = options.get("force", False)
        qs = BuyerRequest.objects.all().order_by("created_at")
        total = qs.count()
        processed = 0
        skipped = 0
        errors = 0

        self.stdout.write(f"Scanning {total} demands (force={force})…")

        for br in qs:
            try:
                has_log = DemandStateLog.objects.filter(demand_id=br.id).exists()
                if has_log and not force:
                    skipped += 1
                    continue

                # Determine real-world status
                has_pending_offers = Offer.objects.filter(
                    buyer_request=br,
                    status__in=[Offer.Status.PENDING, Offer.Status.ACCEPTED],
                ).exists()

                has_accepted_offer = Offer.objects.filter(
                    buyer_request=br,
                    status=Offer.Status.ACCEPTED,
                ).exists()

                has_completed_order = Order.objects.filter(
                    buyer_request=br,
                    status=OrderStatus.COMPLETED,
                ).exists()

                is_cancelled = br.status == BuyerRequest.Status.CANCELLED

                # Reset DemandMatchState to DRAFT so we can walk forward
                state, _ = DemandMatchState.objects.get_or_create(
                    demand_id=br.id,
                    defaults={"status": DemandMatchState.Status.DRAFT},
                )

                # Reset to DRAFT if not already (to allow re-transitioning)
                state.status = DemandMatchState.Status.DRAFT
                state.is_active = False
                state.save(update_fields=("status", "is_active"))

                # Delete existing log entries for this demand
                DemandStateLog.objects.filter(demand_id=br.id).delete()

                # Walk the state machine
                def safe_transition(target, reason):
                    try:
                        state.transition_to(target, reason=reason)
                    except ValueError as e:
                        logger.debug(f"Demand#{br.id} {state.status}→{target}: {e}")

                safe_transition(DemandMatchState.Status.APPROVED, "backfill")
                safe_transition(DemandMatchState.Status.MATCHING, "backfill")

                if has_pending_offers:
                    safe_transition(DemandMatchState.Status.NEGOTIATING,
                                     "backfill_offers_exist")

                if has_accepted_offer:
                    safe_transition(DemandMatchState.Status.OFFER_ACCEPTED,
                                     "backfill_offer_accepted")

                if has_completed_order:
                    safe_transition(DemandMatchState.Status.COMPLETED,
                                     "backfill_order_completed")

                if is_cancelled:
                    try:
                        state.transition_to(DemandMatchState.Status.CANCELLED,
                                             "backfill_cancelled")
                    except ValueError:
                        pass

                # Patch MATCHING_STARTED created_at to match demand creation time
                DemandStateLog.objects.filter(
                    demand_id=br.id,
                    event=DemandStateLog.Event.MATCHING_STARTED,
                ).update(created_at=br.created_at)

                processed += 1

            except Exception as e:
                logger.exception(f"Error backfilling demand#{br.id}: {e}")
                errors += 1

        self.stdout.write(self.style.SUCCESS(
            f"Done. Processed: {processed}, Skipped: {skipped}, Errors: {errors}"
        ))

        # Fix missing completed_at on completed orders
        fixed_orders = 0
        for o in Order.objects.filter(status=OrderStatus.COMPLETED, completed_at__isnull=True):
            o.completed_at = o.updated_at
            o.save(update_fields=("completed_at",))
            fixed_orders += 1
        if fixed_orders:
            self.stdout.write(self.style.SUCCESS(
                f"Fixed completed_at on {fixed_orders} completed orders"
            ))
