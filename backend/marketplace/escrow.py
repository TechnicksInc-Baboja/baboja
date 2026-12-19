"""
Escrow money-movement helpers.

Every wallet mutation goes through this module so that the client flow, the
admin escrow flow and the dispute flows always behave identically (same
commission, same ledger entries, same transactions, same order fields).

IMPORTANT: every function here must be called from inside
``transaction.atomic()`` with the involved ``Escrow`` row locked for update
(``select_for_update()``). Callers must acquire locks in this order:
``Order`` → ``Escrow`` → ``Dispute`` → wallet rows (wallets by ascending id).
This consistent order prevents concurrent order, dispute, and settlement
operations from waiting on each other in a cycle.
"""
import logging
from decimal import Decimal, ROUND_HALF_UP

from django.conf import settings
from django.contrib.auth import get_user_model
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from platform_settings.fees import (
    COMMISSION_TIER_THRESHOLD,
    get_setting_decimal,
)
from platform_settings.models import PlatformSetting
from transactions.models import EscrowLedger, Transaction, Wallet

from .models import EscrowAuditLog, EscrowStatus, Notification

logger = logging.getLogger(__name__)

PLATFORM_WALLET_MISSING_DETAIL = (
    "Payout is temporarily unavailable because the platform fee account is not "
    "configured. No money has been moved. Please contact support."
)


# ── Config resolution ──────────────────────────────────────────────

def get_commission_fee(share=None):
    """Return the flat or percentage commission applicable to a gross share."""
    try:
        if share is not None and share > COMMISSION_TIER_THRESHOLD:
            percentage = get_setting_decimal("platform_commission_percent")
            return (share * percentage / Decimal("100")).quantize(
                Decimal("0.01"), rounding=ROUND_HALF_UP,
            )
        return get_setting_decimal("platform_commission_fee")
    except ValueError as exc:
        logger.error("Invalid platform commission setting: %s", exc)
        raise ValidationError({
            "detail": "Platform commission is misconfigured. No money has been moved. Please contact support."
        }) from exc


def _resolve_platform_user_id():
    """Locate the platform account that receives commission.

    Order of resolution:
      1. ``platform_wallet_user_id`` platform setting
      2. ``PLATFORM_WALLET_USER_ID`` environment variable / Django setting
      3. the user behind ``wallet_contact_fee_recipient`` (platform owner)

    Returns a user id or None when nothing is configured. Never guess a
    hardcoded user id — crediting a real customer's wallet is a money bug.
    """
    raw = PlatformSetting.get_value("platform_wallet_user_id", None)
    if raw in (None, ""):
        raw = getattr(settings, "PLATFORM_WALLET_USER_ID", None)
    if raw not in (None, ""):
        try:
            user_id = int(raw)
        except (TypeError, ValueError):
            user_id = None
        if user_id and user_id > 0:
            return user_id

    email = (
        PlatformSetting.get_value("wallet_contact_fee_recipient", None)
        or getattr(settings, "CONTACT_FEE_RECIPIENT_EMAIL", None)
    )
    if not email:
        from transactions.utils import get_contact_fee_settings

        email = get_contact_fee_settings()["recipient_email"]
    if email:
        return get_user_model().objects.filter(email__iexact=email).values_list("id", flat=True).first()
    return None


def get_platform_wallet(create=False, lock=False):
    """Locked wallet owned by the platform, or None when not configured.

    A None result means commission cannot be booked. Settlement helpers treat
    that as a hard error and refuse to move money rather than paying the
    seller 100% with no trace beyond a log line.
    """
    user_id = _resolve_platform_user_id()
    if not user_id:
        logger.warning(
            "No platform wallet configured (platform_wallet_user_id / "
            "PLATFORM_WALLET_USER_ID / wallet_contact_fee_recipient). "
            "Settlement will be blocked whenever commission is due."
        )
        return None

    qs = Wallet.objects.all()
    if lock:
        qs = qs.select_for_update()
    try:
        return qs.get(user_id=user_id)
    except Wallet.DoesNotExist:
        pass

    if not create or not get_user_model().objects.filter(pk=user_id).exists():
        logger.warning("Configured platform user id=%s has no wallet/user.", user_id)
        return None
    wallet = Wallet.objects.create(user_id=user_id)
    if lock:
        wallet = qs.get(pk=wallet.pk)
    return wallet


# ── Wallet/row helpers ─────────────────────────────────────────────

def ensure_wallet(user_id):
    """Return a locked wallet for the user, creating it when missing."""
    wallet, _ = Wallet.objects.get_or_create(user_id=user_id)
    return Wallet.objects.select_for_update().get(pk=wallet.pk)


def _lock_wallets_by_user_id(user_ids):
    wallet_ids = []
    for user_id in sorted(set(user_ids)):
        wallet, _ = Wallet.objects.get_or_create(user_id=user_id)
        wallet_ids.append(wallet.pk)

    return {
        wallet.user_id: wallet
        for wallet in Wallet.objects.select_for_update().filter(
            pk__in=wallet_ids,
        ).order_by("pk")
    }


# ── Audit / ledger / notification helpers ──────────────────────────

def create_audit_log(escrow, action, from_status, to_status, performed_by=None, details=None):
    return EscrowAuditLog.objects.create(
        escrow=escrow, action=action,
        from_status=from_status, to_status=to_status,
        performed_by=performed_by, details=details or {},
    )


def create_ledger_entry(escrow, entry_type, party, amount, wallet, description):
    if entry_type == "debit":
        balance_before = wallet.balance + amount
        balance_after = wallet.balance
    else:
        balance_before = wallet.balance - amount
        balance_after = wallet.balance
    return EscrowLedger.objects.create(
        escrow=escrow, entry_type=entry_type, party=party,
        amount=amount, balance_before=balance_before,
        balance_after=balance_after, description=description,
    )


def notify(recipient, notification_type, title, message, reference_id):
    return Notification.objects.create(
        recipient=recipient, type=notification_type, title=title,
        message=message, reference_id=reference_id,
    )


# ── Money movement ─────────────────────────────────────────────────

def _commission_due(share):
    """Commission owed on ``share`` under the configured tiered policy."""
    commission = get_commission_fee(share)
    if commission < 0:
        logger.error("Platform commission fee is negative (%s); settlement blocked.", commission)
        raise ValidationError({
            "detail": "Platform commission is misconfigured. No money has been moved. Please contact support."
        })
    return min(commission, share)


def _credit_seller_share(escrow, share, description, additional_user_ids=()):
    """Credit ``share`` (minus commission) to the seller and commission to the
    platform. Returns (net, fee, locked wallets by user id).

    A due commission requires a resolvable platform wallet: without one the
    settlement is refused (the caller's transaction rolls back) instead of
    silently paying the seller 100%. All involved wallets are locked in
    ascending primary-key order.
    """
    fee = _commission_due(share)
    platform_user_id = None
    if fee > 0:
        platform_wallet = get_platform_wallet(create=True)
        if platform_wallet is None:
            logger.error(
                "Settlement for escrow %s blocked: commission of %s is due but "
                "no platform wallet could be resolved.", escrow.pk, fee,
            )
            raise ValidationError({"detail": PLATFORM_WALLET_MISSING_DETAIL})
        platform_user_id = platform_wallet.user_id

    user_ids = [escrow.order.seller_id, *additional_user_ids]
    if platform_user_id is not None:
        user_ids.append(platform_user_id)
    wallets = _lock_wallets_by_user_id(user_ids)
    seller_wallet = wallets[escrow.order.seller_id]
    platform_wallet = wallets.get(platform_user_id)
    net = share - fee

    seller_wallet.balance += net
    seller_wallet.save(update_fields=("balance", "updated_at"))
    Transaction.objects.create(
        wallet=seller_wallet, type=Transaction.Type.ESCROW_RELEASE, amount=net,
        reference=escrow.order.order_number, status=Transaction.Status.COMPLETED,
    )
    create_ledger_entry(escrow, "credit", "seller", net, seller_wallet, description)

    if fee > 0:
        # A platform-owned seller shares the same wallet row, so reuse the
        # instance that already holds the locked, freshly saved balance.
        if platform_wallet.pk == seller_wallet.pk:
            platform_wallet = seller_wallet
        platform_wallet.balance += fee
        platform_wallet.save(update_fields=("balance", "updated_at"))
        Transaction.objects.create(
            wallet=platform_wallet, type=Transaction.Type.COMMISSION, amount=fee,
            reference=escrow.order.order_number, status=Transaction.Status.COMPLETED,
        )
        create_ledger_entry(escrow, "credit", "platform", fee, platform_wallet,
                            f"Commission for Order #{escrow.order_id}")

    return net, fee, wallets


def release_to_seller(escrow, *, settle=False, description=None):
    """Move the full escrow amount to the seller (minus commission).

    Writes Transactions + EscrowLedger rows and sets the escrow to RELEASED
    (settle=False) or SETTLED with settled_amount_seller=net (settle=True).
    Returns (net, fee).
    """
    description = description or f"Escrow release for Order #{escrow.order_id}"
    net, fee, _ = _credit_seller_share(escrow, escrow.amount, description)

    if settle:
        escrow.status = EscrowStatus.SETTLED
        escrow.released_at = timezone.now()
        escrow.settled_at = timezone.now()
        escrow.settled_amount_seller = net
        escrow.save(update_fields=("status", "released_at", "settled_at",
                                   "settled_amount_seller", "updated_at"))
    else:
        escrow.status = EscrowStatus.RELEASED
        escrow.released_at = timezone.now()
        escrow.save(update_fields=("status", "released_at", "updated_at"))
    return net, fee


def refund_to_buyer(escrow, *, amount=None, description=None):
    """Credit ``amount`` (default: the full escrow) back to the buyer wallet.

    Writes the Transaction + EscrowLedger row and sets the escrow to REFUNDED.
    Returns the refunded amount.
    """
    amount = escrow.amount if amount is None else amount
    description = description or f"Escrow refund for Order #{escrow.order_id}"

    buyer_wallet = ensure_wallet(escrow.order.buyer_id)
    buyer_wallet.balance += amount
    buyer_wallet.save(update_fields=("balance", "updated_at"))
    Transaction.objects.create(
        wallet=buyer_wallet, type=Transaction.Type.REFUND, amount=amount,
        reference=escrow.order.order_number, status=Transaction.Status.COMPLETED,
    )
    create_ledger_entry(escrow, "credit", "buyer", amount, buyer_wallet, description)

    escrow.status = EscrowStatus.REFUNDED
    escrow.refunded_at = timezone.now()
    escrow.save(update_fields=("status", "refunded_at", "updated_at"))
    return amount


def split_settlement(escrow, buyer_amount, seller_amount, *, description=None):
    """Split the escrow: buyer_amount back to the buyer, seller_amount minus
    commission to the seller. Escrow → SETTLED.

    The two amounts must add up to the escrow amount (validated by callers).
    Returns (buyer_amount, seller_net, fee).
    """
    description = description or f"Split settlement for Order #{escrow.order_id}"
    seller_net, fee, wallets = _credit_seller_share(
        escrow,
        seller_amount,
        description,
        additional_user_ids=(escrow.order.buyer_id,),
    )

    buyer_wallet = wallets[escrow.order.buyer_id]
    buyer_wallet.balance += buyer_amount
    buyer_wallet.save(update_fields=("balance", "updated_at"))
    Transaction.objects.create(
        wallet=buyer_wallet, type=Transaction.Type.REFUND, amount=buyer_amount,
        reference=escrow.order.order_number, status=Transaction.Status.COMPLETED,
    )
    create_ledger_entry(escrow, "credit", "buyer", buyer_amount, buyer_wallet,
                        f"Buyer share of split settlement for Order #{escrow.order_id}")

    escrow.status = EscrowStatus.SETTLED
    settled_at = timezone.now()
    escrow.released_at = settled_at
    escrow.settled_at = settled_at
    escrow.settled_amount_buyer = buyer_amount
    escrow.settled_amount_seller = seller_net
    escrow.save(update_fields=("status", "released_at", "settled_at",
                               "settled_amount_buyer", "settled_amount_seller",
                               "updated_at"))
    return buyer_amount, seller_net, fee


def net_after_commission(gross, commission=None):
    """Seller payout for a gross amount when the fee was stored on the order."""
    if commission is None:
        commission = min(get_commission_fee(gross), gross)
    return gross - commission
