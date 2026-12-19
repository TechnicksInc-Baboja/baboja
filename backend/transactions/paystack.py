from dataclasses import dataclass
from decimal import Decimal, InvalidOperation
import logging
import re

import requests

from django.conf import settings

PAYSTACK_INIT_URL = "https://api.paystack.co/transaction/initialize"
PAYSTACK_VERIFY_URL = "https://api.paystack.co/transaction/verify/{reference}"
PAYSTACK_RESOLVE_URL = "https://api.paystack.co/bank/resolve?account_number={account_number}&bank_code={bank_code}"
PAYSTACK_CREATE_RECIPIENT_URL = "https://api.paystack.co/transferrecipient"
PAYSTACK_INITIATE_TRANSFER_URL = "https://api.paystack.co/transfer"
PAYSTACK_FINALIZE_TRANSFER_URL = "https://api.paystack.co/transfer/finalize_transfer"
PAYSTACK_RESEND_TRANSFER_OTP_URL = "https://api.paystack.co/transfer/resend_otp"
PAYSTACK_VERIFY_TRANSFER_URL = "https://api.paystack.co/transfer/verify/{reference}"

# Never let a slow Paystack response block a worker indefinitely.
PAYSTACK_TIMEOUT_SECONDS = 30
logger = logging.getLogger(__name__)


class PaystackError(Exception):
    """Base class for Paystack API failures."""


class PaystackRejectedError(PaystackError):
    """Paystack definitively rejected the request; nothing was executed."""


class PaystackTransferNotFoundError(PaystackError):
    """Paystack explicitly reports that no transfer exists for this reference."""


class PaystackAmbiguousError(PaystackError):
    """The request may have reached Paystack, but the outcome is unknown.

    Callers must not assume the operation failed. For money movement they
    should keep their reservation in place and reconcile with Paystack using
    the reference they supplied.
    """


@dataclass(frozen=True)
class TransferResult:
    reference: str
    fee: Decimal
    status: str
    transfer_code: str = ""


def _http_error_is_ambiguous(exc):
    """A 5xx, 408, or transport-level HTTP failure may still have been executed."""
    response = getattr(exc, "response", None)
    return response is None or response.status_code >= 500 or response.status_code == 408


def _headers():
    return {
        "Authorization": f"Bearer {settings.PAYSTACK_SECRET_KEY}",
        "Content-Type": "application/json",
    }


def _sanitize_provider_message(message):
    text = " ".join(str(message).split())
    text = re.sub(r"https?://\S+", "[link removed]", text)
    text = re.sub(r"\b\d{7,}\b", "[number removed]", text)
    return text[:497] + "..." if len(text) > 500 else text


def safe_paystack_error_message(exc, fallback):
    """Return a useful error without exposing request URLs or account numbers."""
    if isinstance(exc, requests.Timeout):
        return "Paystack did not respond in time. Please try again."
    if isinstance(exc, requests.ConnectionError):
        return "Could not reach Paystack. Please check your connection and try again."

    response = getattr(exc, "response", None) or getattr(
        getattr(exc, "__cause__", None), "response", None
    )
    if response is not None:
        status_code = getattr(response, "status_code", None)
        if status_code in (401, 403):
            return "Paystack rejected the server credentials or transfer permission. Check the Paystack dashboard configuration."
        if status_code == 429:
            return "Paystack is temporarily rate limiting requests. Please try again shortly."
        if status_code is not None and status_code >= 500:
            return "Paystack is temporarily unavailable. Please try again shortly."
        try:
            data = response.json()
        except (AttributeError, TypeError, ValueError):
            data = None
        if isinstance(data, dict) and data.get("message"):
            return _sanitize_provider_message(data["message"]) or fallback
        if status_code is not None and 400 <= status_code < 500:
            return "Paystack rejected the request. Check the bank account details and try again."

    if isinstance(exc, (PaystackError, ValueError, RuntimeError)):
        return _sanitize_provider_message(str(exc)) or fallback
    return fallback


def initialize_transaction(email, amount, callback_url=None, redirect_url=None):
    headers = _headers()
    payload = {
        "email": email,
        "amount": int(round(amount * 100)),
        "currency": "NGN",
        "callback_url": callback_url or settings.PAYSTACK_CALLBACK_URL,
    }
    if redirect_url:
        payload["redirect_url"] = redirect_url
    resp = requests.post(PAYSTACK_INIT_URL, json=payload, headers=headers, timeout=PAYSTACK_TIMEOUT_SECONDS)
    resp.raise_for_status()
    data = resp.json()
    if not data.get("status"):
        raise RuntimeError(data.get("message", "Paystack initialization failed"))
    return data["data"]["authorization_url"], data["data"]["reference"], data["data"]["access_code"]


def verify_transaction(reference):
    headers = _headers()
    resp = requests.get(PAYSTACK_VERIFY_URL.format(reference=reference), headers=headers, timeout=PAYSTACK_TIMEOUT_SECONDS)
    resp.raise_for_status()
    data = resp.json()
    if not data.get("status"):
        raise RuntimeError(data.get("message", "Paystack verification failed"))
    return data["data"]


def resolve_account_name(account_number, bank_code):
    """Ask Paystack who owns a bank account before sending money to it."""
    resp = requests.get(
        PAYSTACK_RESOLVE_URL.format(account_number=account_number, bank_code=bank_code),
        headers=_headers(),
        timeout=PAYSTACK_TIMEOUT_SECONDS,
    )
    resp.raise_for_status()
    data = resp.json()
    if not data.get("status"):
        raise RuntimeError(data.get("message", "Could not verify the bank account."))
    account_name = (data.get("data") or {}).get("account_name")
    if not account_name:
        raise RuntimeError("Could not verify the bank account holder's name.")
    return account_name


def _name_tokens(name):
    return set(re.findall(r"[a-z]+", (name or "").lower()))


def names_match(typed_name, resolved_name):
    """Allow middle-name/order differences but catch typos and wrong accounts."""
    typed = _name_tokens(typed_name)
    resolved = _name_tokens(resolved_name)
    if not typed or not resolved:
        return False
    if typed == resolved:
        return True
    return (
        len(typed & resolved) >= 2
        and (typed <= resolved or resolved <= typed)
    )


def verify_transfer(reference):
    """Look up a transfer by the reference we supplied when initiating it.

    Used to resolve withdrawals left PENDING after a timeout instead of
    guessing whether the money left the platform.
    """
    resp = requests.get(
        PAYSTACK_VERIFY_TRANSFER_URL.format(reference=reference),
        headers=_headers(),
        timeout=PAYSTACK_TIMEOUT_SECONDS,
    )
    try:
        resp.raise_for_status()
    except requests.HTTPError as exc:
        response = getattr(exc, "response", None) or resp
        try:
            response_data = response.json()
        except (AttributeError, TypeError, ValueError):
            response_data = None
        message = (
            response_data.get("message", "")
            if isinstance(response_data, dict)
            else ""
        )
        if (
            getattr(response, "status_code", None) in (400, 404)
            and _is_transfer_not_found_message(message)
        ):
            raise PaystackTransferNotFoundError(
                "Paystack has no transfer with this reference."
            ) from exc
        raise
    data = resp.json()
    if not data.get("status"):
        if _is_transfer_not_found_message(data.get("message", "")):
            raise PaystackTransferNotFoundError(
                "Paystack has no transfer with this reference."
            )
        raise RuntimeError(data.get("message", "Could not verify the transfer."))
    return data["data"]


def _is_transfer_not_found_message(message):
    normalized = str(message or "").strip().lower()
    return "transfer" in normalized and (
        "not found" in normalized or "does not exist" in normalized
    )


def _log_recipient_setup_failure(stage, exc):
    response = getattr(exc, "response", None) or getattr(
        getattr(exc, "__cause__", None), "response", None
    )
    http_status = getattr(response, "status_code", None) or "unavailable"
    logger.warning(
        "Paystack withdrawal %s failed (error_type=%s, http_status=%s)",
        stage, type(exc).__name__, http_status,
    )


def create_transfer_recipient(name, account_number, bank_code):
    """
    Verify the account holder's name, then create a Paystack transfer recipient.
    Returns the recipient_code.

    The name check protects users from typos in the account number: without it
    a mistyped number silently pays a stranger.
    """
    try:
        resolved_name = resolve_account_name(account_number, bank_code)
        if not names_match(name, resolved_name):
            raise ValueError(
                "The account name does not match this bank account "
                f"(holder: {resolved_name.title()}). Please check the account number and name."
            )
    except (
        requests.RequestException, RuntimeError, ValueError,
        KeyError, TypeError, AttributeError,
    ) as exc:
        _log_recipient_setup_failure("account_verification", exc)
        raise

    try:
        headers = _headers()
        payload = {
            "type": "nuban",
            "name": resolved_name,
            "account_number": account_number,
            "bank_code": bank_code,
            "currency": "NGN",
        }
        resp = requests.post(
            PAYSTACK_CREATE_RECIPIENT_URL,
            json=payload,
            headers=headers,
            timeout=PAYSTACK_TIMEOUT_SECONDS,
        )
        resp.raise_for_status()
        data = resp.json()
        if not data.get("status"):
            raise RuntimeError(data.get("message", "Failed to create transfer recipient"))
        return data["data"]["recipient_code"]
    except (
        requests.RequestException, RuntimeError, ValueError,
        KeyError, TypeError, AttributeError,
    ) as exc:
        _log_recipient_setup_failure("recipient_creation", exc)
        raise


def _post_transfer_request(url, payload, ambiguous_message):
    try:
        resp = requests.post(
            url,
            json=payload,
            headers=_headers(),
            timeout=PAYSTACK_TIMEOUT_SECONDS,
        )
        resp.raise_for_status()
    except requests.Timeout as exc:
        raise PaystackAmbiguousError(ambiguous_message) from exc
    except requests.ConnectionError as exc:
        raise PaystackAmbiguousError(ambiguous_message) from exc
    except requests.HTTPError as exc:
        if _http_error_is_ambiguous(exc):
            raise PaystackAmbiguousError(ambiguous_message) from exc
        raise PaystackRejectedError(
            safe_paystack_error_message(exc, "Paystack rejected the transfer request.")
        ) from exc

    try:
        data = resp.json()
    except ValueError as exc:
        raise PaystackAmbiguousError(ambiguous_message) from exc
    if not isinstance(data, dict):
        raise PaystackAmbiguousError(ambiguous_message)
    if not data.get("status"):
        raise PaystackRejectedError(
            _sanitize_provider_message(data.get("message", "Paystack rejected the transfer request."))
        )
    return data


def _transfer_fee(data):
    raw_fee = (data.get("data") or {}).get("fee")
    try:
        fee = (
            Decimal(str(raw_fee)) / Decimal("100")
            if raw_fee not in (None, "")
            else Decimal("0.00")
        )
    except (ArithmeticError, TypeError, ValueError, InvalidOperation):
        fee = Decimal("0.00")
    return max(fee, Decimal("0.00"))


def _parse_transfer_result(data, fallback_reference=None):
    transfer = data.get("data")
    if not isinstance(transfer, dict):
        raise PaystackAmbiguousError(
            "Paystack returned an unreadable transfer response; verify the transfer before retrying."
        )
    provider_status = str(transfer.get("status") or "").strip().lower()
    if not provider_status:
        raise PaystackAmbiguousError(
            "Paystack returned no transfer status; the transfer may still complete."
        )
    reference_value = str(transfer.get("reference") or fallback_reference or "").strip()
    if not reference_value:
        raise PaystackAmbiguousError(
            "Paystack returned no transfer reference; the transfer may still complete."
        )
    return TransferResult(
        reference=reference_value,
        fee=_transfer_fee(data),
        status=provider_status,
        transfer_code=str(transfer.get("transfer_code") or "").strip(),
    )


def initiate_transfer(amount, recipient_code, reason="", reference=None):
    """Initiate a transfer and preserve Paystack's actual processing state."""
    payload = {
        "source": "balance",
        "amount": int(round(amount * 100)),
        "recipient": recipient_code,
        "reason": reason or "Wallet withdrawal",
    }
    if reference:
        payload["reference"] = reference
    data = _post_transfer_request(
        PAYSTACK_INITIATE_TRANSFER_URL,
        payload,
        "Paystack transfer timed out or could not be confirmed; the transfer may still complete.",
    )
    return _parse_transfer_result(data, reference)


def finalize_transfer(transfer_code, otp, reference=None):
    """Submit an OTP for a specific Paystack transfer without logging it."""
    data = _post_transfer_request(
        PAYSTACK_FINALIZE_TRANSFER_URL,
        {"transfer_code": transfer_code, "otp": otp},
        "Could not confirm OTP authorization; verify the transfer before trying again.",
    )
    return _parse_transfer_result(data, reference)


def resend_transfer_otp(transfer_code):
    data = _post_transfer_request(
        PAYSTACK_RESEND_TRANSFER_OTP_URL,
        {"transfer_code": transfer_code, "reason": "resend_otp"},
        "Could not confirm whether Paystack resent the OTP.",
    )
    if not isinstance(data.get("data"), dict):
        raise PaystackAmbiguousError("Paystack returned an unreadable OTP response.")
    return True
