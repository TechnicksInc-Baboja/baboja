"""Reconcile open disputes when escrow money is moved outside the dispute flow.

An admin can refund or release an escrow from the Escrow admin page while a
dispute for that order is still open. The dispute action endpoints only accept
escrows in ``disputed`` / ``under_review``, so once the escrow is finalised the
dispute can never be resolved from the Disputes page and every financial action
returns "Escrow status ... does not allow this action."

These helpers keep the dispute row in sync with the escrow. Call them inside
``transaction.atomic()``; the dispute rows are locked so concurrent admin
actions cannot resolve the same dispute twice.
"""
from django.utils import timezone

from .models import Dispute, DisputeAuditLog


def lock_open_disputes_for_escrow(escrow):
    """Lock open disputes in a stable order after their Order and Escrow."""
    return list(
        Dispute.objects.select_for_update()
        .filter(
            order_id=escrow.order_id,
            status__in=(Dispute.Status.OPEN, Dispute.Status.REVIEWING),
        )
        .order_by("pk")
    )


def resolve_open_disputes_for_escrow(
    escrow,
    *,
    resolution_type,
    dispute_status=Dispute.Status.RESOLVED,
    performed_by=None,
    note="",
    settled_amount_buyer=None,
    settled_amount_seller=None,
    action="escrow_reconciled",
):
    """Resolve/reject every open dispute attached to ``escrow``'s order.

    Returns the number of disputes updated. Only ``open`` / ``reviewing`` rows
    are touched, so the helper is safe to call repeatedly.
    """
    disputes = lock_open_disputes_for_escrow(escrow)
    if not disputes:
        return 0

    now = timezone.now()
    for dispute in disputes:
        DisputeAuditLog.objects.create(
            dispute=dispute,
            action=action,
            from_status=dispute.status,
            to_status=dispute_status,
            note=note,
            performed_by=performed_by,
        )
        dispute.status = dispute_status
        dispute.resolution_type = resolution_type
        dispute.resolved_at = now
        dispute.resolved_by = performed_by
        if note:
            dispute.admin_notes = note

        update_fields = [
            "status", "resolution_type", "resolved_at", "resolved_by",
            "admin_notes", "updated_at",
        ]
        if settled_amount_buyer is not None:
            dispute.settled_amount_buyer = settled_amount_buyer
            update_fields.append("settled_amount_buyer")
        if settled_amount_seller is not None:
            dispute.settled_amount_seller = settled_amount_seller
            update_fields.append("settled_amount_seller")

        dispute.save(update_fields=update_fields)

    return len(disputes)
