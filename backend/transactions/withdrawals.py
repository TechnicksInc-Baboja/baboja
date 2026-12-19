import base64
import hashlib
import json
import os

from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.exceptions import InvalidTag
from django.conf import settings
from django.core.exceptions import ImproperlyConfigured

WITHDRAWAL_DETAILS_CONTEXT = b"reverse-ecommerce:withdrawal:v1"


def _withdrawal_details_key():
    secret_key = settings.SECRET_KEY
    if not secret_key:
        raise ImproperlyConfigured(
            "DJANGO_SECRET_KEY must be configured to encrypt withdrawal details."
        )
    return hashlib.sha256(
        secret_key.encode("utf-8") + WITHDRAWAL_DETAILS_CONTEXT
    ).digest()


def encrypt_withdrawal_details(account_name, account_number, bank_code):
    """Encrypt bank details before they are persisted for async processing."""
    nonce = os.urandom(12)
    payload = json.dumps({
        "account_name": account_name,
        "account_number": account_number,
        "bank_code": bank_code,
    }, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
    ciphertext = AESGCM(_withdrawal_details_key()).encrypt(
        nonce, payload, WITHDRAWAL_DETAILS_CONTEXT
    )
    return base64.urlsafe_b64encode(nonce + ciphertext).decode("ascii")


def decrypt_withdrawal_details(value):
    """Decrypt a pending withdrawal's bank details for its Celery task."""
    try:
        encoded = base64.urlsafe_b64decode(value.encode("ascii"))
        nonce, ciphertext = encoded[:12], encoded[12:]
        payload = AESGCM(_withdrawal_details_key()).decrypt(
            nonce, ciphertext, WITHDRAWAL_DETAILS_CONTEXT
        )
        details = json.loads(payload.decode("utf-8"))
    except (InvalidTag, ValueError, TypeError, UnicodeError) as exc:
        raise ValueError("Stored withdrawal details could not be decrypted.") from exc
    if not isinstance(details, dict) or not all(
        isinstance(details.get(field), str)
        for field in ("account_name", "account_number", "bank_code")
    ):
        raise ValueError("Stored withdrawal details are invalid.")
    return details


def notify_withdrawal_otp_required(transaction, resent=False):
    from django.contrib.auth import get_user_model

    from marketplace.models import Notification

    user_title = "Withdrawal OTP Resent" if resent else "Withdrawal OTP Required"
    user_message = (
        f"Your withdrawal of ₦{transaction.amount} is awaiting authorization. "
        "An OTP has been sent to the business phone to complete the transaction."
    )
    user_notification = {
        "recipient": transaction.wallet.user,
        "type": Notification.Type.WALLET_WITHDRAWAL,
        "reference_id": transaction.id,
        "title": user_title,
        "message": user_message,
    }
    if resent:
        Notification.objects.create(**user_notification)
    else:
        Notification.objects.get_or_create(
            recipient=transaction.wallet.user,
            type=Notification.Type.WALLET_WITHDRAWAL,
            reference_id=transaction.id,
            title=user_title,
            defaults={"message": user_message},
        )
        staff_message = (
            f"{transaction.wallet.user.email} has a withdrawal of ₦{transaction.amount} "
            "awaiting OTP authorization. Open Admin → Wallets to enter the OTP sent "
            "to the registered business phone."
        )
        for staff_user in get_user_model().objects.filter(is_staff=True, is_active=True):
            Notification.objects.get_or_create(
                recipient=staff_user,
                type=Notification.Type.TRANSACTION_ACTIVITY,
                reference_id=transaction.id,
                title="Withdrawal OTP Required",
                defaults={"message": staff_message},
            )
