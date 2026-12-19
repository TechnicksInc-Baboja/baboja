from decimal import Decimal, InvalidOperation
from datetime import timedelta

from django.contrib.auth import get_user_model
from django.db import transaction as db_transaction
from django.db.models import F, Q
from django.utils import timezone
from rest_framework.exceptions import PermissionDenied, ValidationError

from platform_settings.fees import get_setting_decimal, get_setting_duration
from platform_settings.models import PlatformSetting

from marketplace.models import Notification

from .models import BuyerContactAccessGrant, SellerContactAccess, Transaction, Wallet


SELLER_CONTACT_FEE_KEY = "wallet_contact_fee"
SELLER_CONTACT_DURATION_KEY = "wallet_contact_duration_days"
SELLER_CONTACT_RECIPIENT_KEY = "wallet_contact_fee_recipient"

# Buyer-side contact access (negotiating with, and messaging, sellers).
# Purchases are recorded as ledger rows tagged with this prefix.
BUYER_CONTACT_REFERENCE_PREFIX = "BUYER_CONTACT_FEE_"
BUYER_CONTACT_FEE_KEY = "buyer_contact_fee"
BUYER_CONTACT_DURATION_KEY = "buyer_contact_duration_days"

MIN_WALLET_AMOUNT = Decimal("0.01")
MAX_WALLET_AMOUNT = Decimal("9999999999.99")
MAX_AMOUNT_INPUT_LENGTH = 64


def parse_wallet_amount(value):
    if value is None or value == "":
        raise ValidationError({"amount": "This field is required."})
    if isinstance(value, bool) or not isinstance(value, (str, int, float, Decimal)):
        raise ValidationError({"amount": "Invalid amount."})
    try:
        raw_amount = str(value).strip()
    except (TypeError, ValueError):
        raise ValidationError({"amount": "Invalid amount."})
    if not raw_amount or len(raw_amount) > MAX_AMOUNT_INPUT_LENGTH:
        raise ValidationError({"amount": "Amount is too long."})
    try:
        amount = Decimal(raw_amount)
    except (InvalidOperation, TypeError, ValueError):
        raise ValidationError({"amount": "Invalid amount."})
    if not amount.is_finite():
        raise ValidationError({"amount": "Amount must be a finite number."})
    if amount < MIN_WALLET_AMOUNT:
        raise ValidationError({"amount": "Amount must be at least 0.01."})
    if amount > MAX_WALLET_AMOUNT:
        raise ValidationError({
            "amount": f"Amount cannot exceed {MAX_WALLET_AMOUNT}."
        })
    if amount.as_tuple().exponent < -2:
        raise ValidationError({
            "amount": "Use no more than 2 decimal places."
        })
    return amount.quantize(Decimal("0.01"))


def get_contact_fee_settings():
    try:
        fee = get_setting_decimal(SELLER_CONTACT_FEE_KEY)
        duration_days = get_setting_duration(SELLER_CONTACT_DURATION_KEY)
    except ValueError as exc:
        raise ValidationError({"detail": f"Contact access settings are invalid: {exc}"}) from exc
    return {
        "fee": fee,
        "duration_days": duration_days,
        "recipient_email": PlatformSetting.get_value(SELLER_CONTACT_RECIPIENT_KEY, "aaronicks@gmail.com"),
    }


def get_buyer_contact_fee_settings():
    """Fee and window for buyer contact access.

    Dedicated settings keys let the fee be tuned for buyers without touching
    the seller fee; they default to the seller values (₦500 / 3 days).
    """
    seller = get_contact_fee_settings()
    try:
        fee = get_setting_decimal(BUYER_CONTACT_FEE_KEY, default=str(seller["fee"]))
        duration_days = get_setting_duration(
            BUYER_CONTACT_DURATION_KEY,
            default=str(seller["duration_days"]),
        )
    except ValueError as exc:
        raise ValidationError({"detail": f"Buyer contact settings are invalid: {exc}"}) from exc
    return {
        "fee": fee,
        "duration_days": duration_days,
    }


def get_seller_contact_access(seller):
    """Return the latest unexpired seller grant backed by its fee ledger row."""
    now = timezone.now()
    accesses = (
        SellerContactAccess.objects.filter(
            seller_id=seller.pk,
            expires_at__gt=now,
            paid_at__lte=now,
        )
        .filter(expires_at__gt=F("paid_at"))
        .select_related("payment_transaction__wallet")
        .order_by("-paid_at", "-id")
    )
    for access in accesses:
        payment = access.payment_transaction
        if payment is not None:
            if (
                payment.type == Transaction.Type.CONTACT_FEE_DEBIT
                and payment.status == Transaction.Status.COMPLETED
                and payment.wallet.user_id == seller.pk
                and payment.reference.startswith(f"CONTACT_FEE_{seller.pk}_")
                and payment.amount == access.amount_paid
                and payment.created_at <= access.paid_at
                and payment.contact_access_invalidated_at is None
            ):
                return access
            continue

        # Preserve the existing no-transfer exception for the configured
        # platform wallet, while requiring a ledger row for ordinary sellers.
        from marketplace.escrow import get_platform_wallet

        platform_wallet = get_platform_wallet(create=False)
        if platform_wallet is not None and platform_wallet.user_id == seller.pk:
            return access
    return None


def ensure_seller_contact_access(seller):
    """Check if seller has active contact access. If not, try to deduct and create access.

    The fee is credited to the platform wallet resolved by
    ``marketplace.escrow.get_platform_wallet`` so the money stays inside the
    platform ledger (no hardcoded recipient email). The fee amount and the
    access duration still come from platform settings.
    """
    # Imported lazily to avoid a circular import at module load time.
    from marketplace.escrow import get_platform_wallet

    settings = get_contact_fee_settings()
    fee = settings["fee"]

    with db_transaction.atomic():
        now = timezone.now()
        active = get_seller_contact_access(seller)
        if active:
            return {
                "has_access": True,
                "expires_at": active.expires_at.isoformat(),
                "amount_paid": "0.00",
            }

        # Serialize first-time purchases on the seller's wallet. The access
        # check is repeated after the lock in case another request just paid.
        try:
            wallet = Wallet.objects.select_for_update().get(user_id=seller.pk)
        except Wallet.DoesNotExist:
            return {"has_access": False, "error": "No wallet found.", "fee": str(fee)}

        # Re-check after acquiring the wallet lock so concurrent purchases
        # cannot charge twice while one request waits for the other.
        active = get_seller_contact_access(seller)
        if active:
            return {
                "has_access": True,
                "expires_at": active.expires_at.isoformat(),
                "amount_paid": "0.00",
            }

        if wallet.balance < fee:
            return {
                "has_access": False,
                "error": f"Insufficient balance. Need at least ₦{fee}.",
                "fee": str(fee),
                "balance": str(wallet.balance),
            }

        platform_wallet = get_platform_wallet(create=True, lock=True)
        if platform_wallet is None:
            return {
                "has_access": False,
                "error": "Platform wallet is not configured. Please contact support.",
                "fee": str(fee),
            }

        # Platform-owned seller account: the fee would move from the platform
        # wallet back to itself, so record the access without a transfer.
        seller_is_platform = platform_wallet.pk == wallet.pk

        payment_transaction = None
        if not seller_is_platform:
            wallet.balance -= fee
            wallet.save(update_fields=("balance", "updated_at"))

            platform_wallet.balance += fee
            platform_wallet.save(update_fields=("balance", "updated_at"))

            payment_transaction = Transaction.objects.create(
                wallet=wallet,
                type=Transaction.Type.CONTACT_FEE_DEBIT,
                amount=fee,
                status=Transaction.Status.COMPLETED,
                reference=f"CONTACT_FEE_{seller.id}_{int(now.timestamp())}",
            )

            Transaction.objects.create(
                wallet=platform_wallet,
                type=Transaction.Type.CONTACT_FEE_CREDIT,
                amount=fee,
                status=Transaction.Status.COMPLETED,
                reference=f"CONTACT_FEE_RECIP_{seller.id}_{int(timezone.now().timestamp())}",
            )

        expires_at = now + timedelta(days=settings["duration_days"])
        SellerContactAccess.objects.create(
            seller=seller,
            payment_transaction=payment_transaction,
            expires_at=expires_at,
            amount_paid=fee,
        )

        Notification.objects.create(
            recipient=seller,
            type=Notification.Type.CONTACT_FEE_PAID,
            title="Contact Access Fee Paid",
            message=f"₦{fee} has been deducted from your wallet for {settings['duration_days']} days of buyer contact access.",
        )

        if not seller_is_platform:
            Notification.objects.create(
                recipient=platform_wallet.user,
                type=Notification.Type.CONTACT_FEE_RECEIVED,
                title="Contact Fee Received",
                message=f"You received ₦{fee} as a contact access fee from {seller.email}.",
            )

    return {
        "has_access": True,
        "expires_at": expires_at.isoformat(),
        "amount_paid": str(fee),
    }


def get_buyer_contact_access_expiry(buyer):
    """Return an unexpired buyer grant backed by a valid fee or admin grant.

    The internal ledger reference and completed status are the payment proof;
    the separate expiry snapshot prevents later setting changes from extending
    an existing purchase. Grants do not represent wallet transactions.
    """
    now = timezone.now()
    paid_access = (
        Transaction.objects.filter(
            wallet__user_id=buyer.pk,
            type=Transaction.Type.CONTACT_FEE_DEBIT,
            status=Transaction.Status.COMPLETED,
            reference__startswith=f"{BUYER_CONTACT_REFERENCE_PREFIX}{buyer.pk}_",
            buyer_contact_access_expires_at__isnull=False,
            buyer_contact_access_expires_at__gt=now,
            created_at__lte=now,
            contact_access_invalidated_at__isnull=True,
        )
        .filter(buyer_contact_access_expires_at__gt=F("created_at"))
        .order_by("-created_at", "-id")
        .values_list("created_at", "buyer_contact_access_expires_at")
        .first()
    )
    granted_access = (
        BuyerContactAccessGrant.objects.filter(
            buyer_id=buyer.pk,
            expires_at__gt=now,
            created_at__lte=now,
        )
        .filter(expires_at__gt=F("created_at"))
        .order_by("-created_at", "-id")
        .values_list("created_at", "expires_at")
        .first()
    )
    latest_access = max(
        (access for access in (paid_access, granted_access) if access),
        key=lambda access: access[0],
        default=None,
    )
    return latest_access[1] if latest_access is not None else None


def buyer_has_contact_access(buyer):
    return get_buyer_contact_access_expiry(buyer) is not None


def get_contact_access_for_relationship(buyer, seller):
    """Resolve the existing account-wide access grants for one conversation."""
    seller_access = get_seller_contact_access(seller)
    buyer_expiry = get_buyer_contact_access_expiry(buyer)
    expiries = [
        expiry for expiry in (
            seller_access.expires_at if seller_access else None,
            buyer_expiry,
        )
        if expiry is not None
    ]
    expiry = max(expiries) if expiries else None
    return {
        "has_access": expiry is not None,
        "expires_at": expiry,
        "paid_by": (
            "both" if seller_access and buyer_expiry
            else "seller" if seller_access
            else "buyer" if buyer_expiry
            else None
        ),
    }


def assert_contact_relationship_available(buyer, seller):
    if (
        buyer.account_status != buyer.AccountStatus.ACTIVE
        or seller.account_status != seller.AccountStatus.ACTIVE
    ):
        raise PermissionDenied("Contact is unavailable while either account is suspended or banned.")

    from accounts.models import UserBlock

    if UserBlock.objects.filter(
        Q(blocker=buyer, blocked=seller) | Q(blocker=seller, blocked=buyer)
    ).exists():
        raise PermissionDenied("Contact is unavailable for this blocked relationship.")


def ensure_contact_access_for_relationship(buyer, seller, payer):
    """Reuse either participant's account-wide grant before charging the payer."""
    if not (
        (payer.pk == seller.pk and payer.is_seller)
        or (payer.pk == buyer.pk and payer.is_buyer)
    ):
        raise ValidationError({"detail": "The payer must be a participant in this contact relationship."})

    user_model = get_user_model()
    with db_transaction.atomic():
        list(
            user_model.objects.select_for_update()
            .filter(pk__in=(buyer.pk, seller.pk))
            .order_by("pk")
            .values_list("pk", flat=True)
        )
        assert_contact_relationship_available(buyer, seller)
        access = get_contact_access_for_relationship(buyer, seller)
        if access["has_access"]:
            return {
                "has_access": True,
                "expires_at": access["expires_at"].isoformat(),
                "amount_paid": "0.00",
                "paid_by": access["paid_by"],
            }
        if payer.pk == seller.pk:
            return ensure_seller_contact_access(seller)
        return ensure_buyer_contact_access(buyer)


def ensure_buyer_contact_access(buyer):
    """Charge the platform fee for a window of buyer contact access.

    Mirrors ``ensure_seller_contact_access``: the wallet row is locked so
    concurrent negotiations cannot both pass the check and debit twice. A
    buyer with an unexpired purchase is never charged again.
    """
    from marketplace.escrow import get_platform_wallet

    settings = get_buyer_contact_fee_settings()
    fee = settings["fee"]

    with db_transaction.atomic():
        now = timezone.now()
        expires_at = get_buyer_contact_access_expiry(buyer)
        if expires_at is not None:
            return {"has_access": True, "expires_at": expires_at.isoformat(), "amount_paid": "0.00"}

        try:
            wallet = Wallet.objects.select_for_update().get(user_id=buyer.pk)
        except Wallet.DoesNotExist:
            return {"has_access": False, "error": "No wallet found.", "fee": str(fee)}

        # Re-check under the wallet lock to prevent duplicate concurrent charges.
        expires_at = get_buyer_contact_access_expiry(buyer)
        if expires_at is not None:
            return {"has_access": True, "expires_at": expires_at.isoformat(), "amount_paid": "0.00"}

        platform_wallet = get_platform_wallet(create=False)
        buyer_is_platform = platform_wallet is not None and platform_wallet.pk == wallet.pk
        if not buyer_is_platform:
            if wallet.balance < fee:
                return {
                    "has_access": False,
                    "error": f"Insufficient balance. Need at least ₦{fee}.",
                    "fee": str(fee),
                    "balance": str(wallet.balance),
                }
            platform_wallet = get_platform_wallet(create=True, lock=True)
            if platform_wallet is None:
                return {
                    "has_access": False,
                    "error": "Platform wallet is not configured. Please contact support.",
                    "fee": str(fee),
                }

        reference = f"{BUYER_CONTACT_REFERENCE_PREFIX}{buyer.id}_{int(now.timestamp())}"
        expiry = timezone.now() + timedelta(days=settings["duration_days"])

        if not buyer_is_platform:
            wallet.balance -= fee
            wallet.save(update_fields=("balance", "updated_at"))

            platform_wallet.balance += fee
            platform_wallet.save(update_fields=("balance", "updated_at"))

            Transaction.objects.create(
                wallet=platform_wallet,
                type=Transaction.Type.CONTACT_FEE_CREDIT,
                amount=fee,
                status=Transaction.Status.COMPLETED,
                reference=f"{reference}_RECIP",
            )

            Transaction.objects.create(
                wallet=wallet,
                type=Transaction.Type.CONTACT_FEE_DEBIT,
                amount=fee,
                status=Transaction.Status.COMPLETED,
                reference=reference,
                buyer_contact_access_expires_at=expiry,
            )
        else:
            BuyerContactAccessGrant.objects.create(
                buyer=buyer,
                expires_at=expiry,
            )

        Notification.objects.create(
            recipient=buyer,
            type=Notification.Type.CONTACT_FEE_PAID,
            title="Contact Access Granted" if buyer_is_platform else "Contact Access Fee Paid",
            message=(
                f"Contact access was granted at no charge for "
                f"{settings['duration_days']} days."
                if buyer_is_platform else
                f"₦{fee} has been deducted from your wallet for "
                f"{settings['duration_days']} days of contact access to negotiate "
                "and message sellers."
            ),
        )

        if not buyer_is_platform:
            Notification.objects.create(
                recipient=platform_wallet.user,
                type=Notification.Type.CONTACT_FEE_RECEIVED,
                title="Contact Fee Received",
                message=f"You received ₦{fee} as a buyer contact access fee from {buyer.email}.",
            )

    return {
        "has_access": True,
        "expires_at": expiry.isoformat(),
        "amount_paid": "0.00" if buyer_is_platform else str(fee),
    }
