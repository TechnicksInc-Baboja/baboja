from decimal import Decimal
import hashlib
import hmac
import json
import logging
import uuid
from urllib.parse import urlencode, urlsplit, urlunsplit

from django.conf import settings
from django.db import IntegrityError, transaction as db_transaction
from django.db.models import Q
from django.http import HttpResponse
from django.urls import reverse
from django.utils import timezone
from django.utils.decorators import method_decorator
from django.utils.html import escape
from django.views import View
from django.views.decorators.csrf import csrf_exempt
from rest_framework import generics, permissions, status
from rest_framework.exceptions import APIException, ValidationError
from rest_framework.response import Response

from marketplace.models import BuyerRequest, Notification, Offer

from .models import SellerContactAccess, Transaction, Wallet
from .signals import notify_staff_about_transaction
from .serializers import SellerContactAccessSerializer, TransactionSerializer, WalletSerializer
from .paystack import TransferResult, initialize_transaction, verify_transaction, verify_transfer
from .tasks import (
    _complete_withdrawal,
    _mark_withdrawal_provider_state,
    _release_reserved_withdrawal,
)
from .utils import (
    ensure_contact_access_for_relationship,
    ensure_buyer_contact_access,
    ensure_seller_contact_access,
    get_contact_access_for_relationship,
    get_buyer_contact_access_expiry,
    get_buyer_contact_fee_settings,
    get_contact_fee_settings,
    get_seller_contact_access,
    parse_wallet_amount,
)
from .withdrawals import encrypt_withdrawal_details


class WithdrawalConflict(APIException):
    status_code = status.HTTP_409_CONFLICT
    default_detail = "This withdrawal request conflicts with an existing request."


logger = logging.getLogger(__name__)


def _resolve_contact_relationship(request):
    source = request.query_params if request.method == "GET" else request.data
    fields = {
        key: source.get(key)
        for key in ("conversation_id", "buyer_request_id", "offer_id")
        if source.get(key) not in (None, "")
    }
    if not fields:
        return None
    if len(fields) != 1:
        raise ValidationError({
            "detail": "Provide exactly one conversation, buyer request, or offer reference."
        })

    from accounts.models import UserBlock
    from messaging.models import Conversation

    try:
        field, value = next(iter(fields.items()))
        if field == "conversation_id":
            conversation = Conversation.objects.select_related("buyer", "seller").get(
                pk=value,
            )
            if request.user.pk not in (conversation.buyer_id, conversation.seller_id):
                raise ValidationError({"detail": "You are not a participant in this conversation."})
            buyer, seller = conversation.buyer, conversation.seller
        elif field == "offer_id":
            offer = Offer.objects.select_related(
                "seller", "buyer_request__buyer",
            ).get(pk=value)
            buyer, seller = offer.buyer_request.buyer, offer.seller
            if request.user.pk not in (buyer.pk, seller.pk):
                raise ValidationError({"detail": "You are not a participant in this offer."})
        else:
            buyer_request = BuyerRequest.objects.select_related("buyer").get(pk=value)
            if request.user.pk == buyer_request.buyer_id:
                raise ValidationError({
                    "offer_id": "Choose a seller offer to check contact access for this buyer request."
                })
            if not request.user.is_seller:
                raise ValidationError({"detail": "Only the buyer or seller can use this contact relationship."})
            buyer, seller = buyer_request.buyer, request.user
    except (BuyerRequest.DoesNotExist, Conversation.DoesNotExist, Offer.DoesNotExist, TypeError, ValueError):
        raise ValidationError({"detail": "The contact relationship could not be found."})

    if buyer.account_status != buyer.AccountStatus.ACTIVE or seller.account_status != seller.AccountStatus.ACTIVE:
        raise ValidationError({"detail": "Contact access is unavailable while either account is suspended or banned."})
    if UserBlock.objects.filter(
        Q(blocker=buyer, blocked=seller) | Q(blocker=seller, blocked=buyer)
    ).exists():
        raise ValidationError({"detail": "Contact access is unavailable for this blocked relationship."})
    return buyer, seller


def _is_call_contact_access_request(request):
    source = request.query_params if request.method == "GET" else request.data
    scope = source.get("scope")
    if scope in (None, ""):
        return False
    if scope != "call":
        raise ValidationError({"scope": "Unsupported contact-access scope."})
    return True


def _pending_withdrawal_message(tx):
    if tx.withdrawal_provider_status == "otp":
        return (
            "Your withdrawal is awaiting authorization. An OTP has been sent "
            "to the business phone to complete the transaction."
        )
    return "This withdrawal is still processing."


def _dispatch_withdrawal(transaction_id):
    """Queue a reserved withdrawal; the periodic dispatcher recovers publish failures."""
    try:
        from .tasks import process_withdrawal
        process_withdrawal.delay(transaction_id)
        return True
    except Exception:
        logger.exception("Could not queue withdrawal transaction #%s", transaction_id)
        return False


def _url_origin(value):
    """Return ``scheme://host[:port]`` for an absolute http(s) URL, else None."""
    if not value:
        return None
    try:
        parts = urlsplit(str(value).strip())
    except (TypeError, ValueError):
        return None
    if parts.scheme.lower() not in ("http", "https") or not parts.netloc:
        return None
    return f"{parts.scheme.lower()}://{parts.netloc.lower()}"


def _allowed_frontend_origins():
    """Origins explicitly trusted to receive post-Paystack redirects."""
    configured = getattr(settings, "FRONTEND_ALLOWED_ORIGINS", "") or ""
    if isinstance(configured, str):
        configured = configured.split(",")
    candidates = [
        settings.FRONTEND_URL,
        getattr(settings, "PAYSTACK_CALLBACK_URL", ""),
    ]
    candidates.extend(configured)
    return {origin for origin in (_url_origin(c) for c in candidates) if origin}


# Paystack verification statuses that the charge will never recover from.
# Anything else (`ongoing`, `pending`, `queued`, `processing`, ...) is
# inconclusive: the deposit must stay PENDING so the `charge.success` webhook
# can still credit it. ``abandoned`` is deliberately *not* terminal: Paystack
# keeps the checkout URL payable, so a customer who returns to it can still pay
# the same reference. Failing the row here would make the webhook ignore that
# payment.
PAYSTACK_TERMINAL_FAILURE_STATUSES = {"failed", "reversed"}


def _paystack_status(verification):
    """Lower-cased Paystack status from a verification payload."""
    return str((verification or {}).get("status") or "").lower()


def _paystack_fee(verification):
    """Processing fee (naira) Paystack reports for a successful charge.

    Paystack returns ``fees`` in kobo. When the field is absent (older
    responses or tests) the fee is treated as zero.
    """
    raw = (verification or {}).get("fees")
    if raw in (None, ""):
        return Decimal("0.00")
    try:
        fee = Decimal(str(raw)) / Decimal("100")
    except (ArithmeticError, TypeError, ValueError):
        return Decimal("0.00")
    return max(fee, Decimal("0.00")).quantize(Decimal("0.01"))


def _transfer_fee(verification):
    raw = (verification or {}).get("fee", (verification or {}).get("fees"))
    if raw in (None, ""):
        return Decimal("0.00")
    try:
        fee = Decimal(str(raw)) / Decimal("100")
    except (ArithmeticError, TypeError, ValueError):
        return Decimal("0.00")
    return max(fee, Decimal("0.00")).quantize(Decimal("0.01"))


def _fail_deposit_if_terminal(tx, status_value):
    """Mark a deposit FAILED only when Paystack says it can never succeed.

    The update is conditional on the row still being PENDING: a webhook or a
    second verification may have completed (credited) it in the meantime, and
    that must never be overwritten back to FAILED.
    """
    if status_value in PAYSTACK_TERMINAL_FAILURE_STATUSES:
        return Transaction.objects.filter(
            pk=tx.pk, status=Transaction.Status.PENDING,
        ).update(status=Transaction.Status.FAILED) == 1
    return False


def _complete_pending_deposit(tx_id, credit_amount, fee=None):
    """Credit a PENDING deposit exactly once.

    The status flip is a conditional ``UPDATE ... WHERE status='pending'``:
    when the Paystack callback, the verify endpoint and the webhook race each
    other, only the first one changes a row and only that caller credits the
    wallet. Returns ``(credited, tx)`` where ``tx`` is freshly loaded.

    ``credit_amount`` is what reaches the wallet (the charge minus the
    provider fee); ``fee`` is stored on the row for accounting.
    """
    fee = fee or Decimal("0.00")
    with db_transaction.atomic():
        changed = Transaction.objects.filter(
            pk=tx_id, status=Transaction.Status.PENDING,
        ).update(
            status=Transaction.Status.COMPLETED,
            amount=credit_amount,
            fee=fee,
        )

        tx = Transaction.objects.select_related("wallet").get(pk=tx_id)
        if not changed:
            return False, tx

        wallet = Wallet.objects.select_for_update().get(pk=tx.wallet_id)
        wallet.balance += credit_amount
        wallet.save(update_fields=("balance", "updated_at"))
        tx.wallet = wallet
        notify_staff_about_transaction(tx)
        return True, tx


def _reload_transaction(tx_id):
    return Transaction.objects.select_related("wallet").get(pk=tx_id)


def _safe_frontend_url(value):
    """Validate a caller-supplied frontend base URL.

    Only origins configured for this deployment are accepted. Anything else
    (including attacker-supplied values) falls back to the trusted
    ``FRONTEND_URL`` setting. This closes the reflected-XSS and open-redirect
    holes in the Paystack callback while keeping multi-origin deployments
    working via ``FRONTEND_ALLOWED_ORIGINS``.
    """
    default = str(settings.FRONTEND_URL).rstrip("/")
    if not value:
        return default

    candidate = str(value).strip()
    origin = _url_origin(candidate)
    if not origin or origin not in _allowed_frontend_origins():
        return default

    parts = urlsplit(candidate)
    # Keep only scheme/host/path. Dropping query, fragment and userinfo stops
    # the value from smuggling extra redirect parameters or credentials.
    path = parts.path.rstrip("/")
    return urlunsplit((parts.scheme.lower(), parts.netloc.lower(), path, "", "")) or default


# Schemes an installed app build may use to receive the post-payment redirect
# when ``MOBILE_APP_URL_SCHEMES`` is not configured.
DEFAULT_MOBILE_URL_SCHEMES = ("mobile", "exp", "exps")


def _mobile_url_schemes():
    configured = getattr(settings, "MOBILE_APP_URL_SCHEMES", "")
    if isinstance(configured, str):
        configured = configured.split(",")
    schemes = {str(s).strip().lower() for s in configured if str(s).strip()}
    return schemes or set(DEFAULT_MOBILE_URL_SCHEMES)


def _safe_mobile_return_url(value):
    """Validate an app deep link that should receive the checkout redirect.

    Only schemes configured for the mobile app are accepted. The URL is rebuilt
    from its parsed parts, so userinfo and fragments cannot survive into the
    redirect that the callback later emits. Returns ``None`` for anything that
    is not a usable app deep link.
    """
    if not value:
        return None
    try:
        parts = urlsplit(str(value).strip())
    except (TypeError, ValueError):
        return None

    scheme = parts.scheme.lower()
    if scheme not in _mobile_url_schemes():
        return None
    if parts.username or parts.password:
        return None
    # `mobile://wallet` keeps the route in the host; `exp://host/--/wallet`
    # keeps it in the path. Both are valid app URLs.
    if not parts.netloc and not parts.path:
        return None
    return urlunsplit((scheme, parts.netloc, parts.path, parts.query, ""))


def _with_query(url, params):
    """Append ``params`` to an absolute URL, preserving any existing query."""
    parts = urlsplit(str(url))
    query = "&".join(part for part in (parts.query, urlencode(params)) if part)
    return urlunsplit((parts.scheme, parts.netloc, parts.path, query, ""))


# In-app checkout browsers on iOS (ASWebAuthenticationSession) only hand a
# custom-scheme URL back to the app when it arrives as a real HTTP redirect.
# Script- and meta-refresh navigations to the scheme are ignored, which leaves
# the user sitting on the callback page. Android's Custom Tabs follow the
# scripted navigation, so that platform keeps the HTML page (and its manual
# "Return to app" link) instead.
IOS_BROWSER_MARKERS = ("iphone", "ipad", "ipod")


def _is_ios_browser(request):
    user_agent = (request.META.get("HTTP_USER_AGENT") or "").lower()
    if any(marker in user_agent for marker in IOS_BROWSER_MARKERS):
        return True
    # iPadOS 13+ in desktop mode reports a Macintosh user agent.
    return "macintosh" in user_agent and "mobile/" in user_agent


def _paystack_api_callback_url(request):
    """Absolute URL of this API's Paystack callback.

    Paystack only accepts http(s) callback URLs, so mobile checkouts come back
    here and this view forwards the browser to the app's deep link.
    """
    configured = getattr(settings, "PAYSTACK_API_CALLBACK_URL", "") or ""
    if configured:
        return str(configured).strip()
    return request.build_absolute_uri(reverse("paystack-callback"))


class WalletDetailView(generics.RetrieveAPIView):
    serializer_class = WalletSerializer
    permission_classes = (permissions.IsAuthenticated,)

    def get_object(self):
        wallet, _ = Wallet.objects.get_or_create(user=self.request.user)
        return wallet


class WalletDepositView(generics.GenericAPIView):
    permission_classes = (permissions.IsAuthenticated,)

    def post(self, request, *args, **kwargs):
        amount = parse_wallet_amount(request.data.get("amount"))
        frontend_url = _safe_frontend_url(request.data.get("frontend_url"))
        raw_return_url = request.data.get("return_url")
        mobile_return_url = _safe_mobile_return_url(raw_return_url)
        if raw_return_url and not mobile_return_url:
            raise ValidationError({
                "return_url": "Not a supported app return URL.",
            })
        if mobile_return_url:
            # Paystack cannot redirect to a custom scheme, so the browser is
            # sent back to this API, which forwards it to the app deep link.
            callback_url = _paystack_api_callback_url(request)
        else:
            callback_url = f"{frontend_url}/wallet"
        authorization_url, reference, access_code = initialize_transaction(
            email=request.user.email,
            amount=amount,
            callback_url=callback_url,
            redirect_url=callback_url,
        )
        wallet, _ = Wallet.objects.get_or_create(user=request.user)
        Transaction.objects.create(
            wallet=wallet, type=Transaction.Type.DEPOSIT, amount=amount,
            status=Transaction.Status.PENDING, reference=reference,
            mobile_return_url=mobile_return_url or "",
        )
        return Response(
            {"authorization_url": authorization_url, "reference": reference, "access_code": access_code},
            status=status.HTTP_200_OK,
        )


class PaystackCallbackView(View):
    """Handle Paystack redirect callback after payment.
    
    Paystack redirects the browser here after payment (success or failure).
    This view verifies the transaction with Paystack API, credits the wallet,
    and then sends the browser back to where the checkout came from: the app
    deep link stored on the deposit for mobile checkouts, or the frontend wallet
    page for website checkouts.
    
    No authentication required — security is via the Paystack API verification
    and the one-time-use transaction reference.
    """

    def _redirect_html(self, url):
        """Return an HTML page that redirects via JS + meta refresh.
        More reliable than a raw 302 redirect after a Paystack redirect chain.

        The URL is HTML-escaped in the meta tag and JSON-encoded in the
        script, so no caller-supplied value can break out of either context.
        """
        safe_html_url = escape(url)
        js_url = json.dumps(url).replace("</", "<\\/")
        return HttpResponse(
            f"""<!DOCTYPE html>
<html><head>
  <meta charset="utf-8">
  <title>Redirecting...</title>
  <meta http-equiv="refresh" content="0; url={safe_html_url}">
  <script>window.location.replace({js_url});</script>
</head><body>
  <p>Redirecting to wallet...</p>
</body></html>"""
        )

    def _app_redirect(self, request, url):
        """Send the browser back to the app through its deep link.

        Each platform gets the handoff it actually supports:
        * iOS needs a real HTTP redirect — `ASWebAuthenticationSession` closes
          the checkout and returns the URL to the app only for a 3xx response.
        * Android's Custom Tabs follow a scripted navigation, so the HTML page
          (with its manual fallback link) is kept there.
        """
        if _is_ios_browser(request):
            # Http ResponseRedirect refuses non-http(s) schemes; the URL was
            # rebuilt and scheme-checked by `_safe_mobile_return_url` already.
            response = HttpResponse(status=302)
            response["Location"] = url
            response["Cache-Control"] = "no-store"
            return response
        return self._app_redirect_html(url)

    def _app_redirect_html(self, url):
        """Send the browser back to the app through its deep link.

        The browser is asked to open the custom scheme automatically (script
        and meta refresh). Browsers that refuse a redirect to an unknown scheme
        still render the manual link, so the user is never left on a dead page.
        """
        safe_html_url = escape(url)
        js_url = json.dumps(url).replace("</", "<\\/")
        return HttpResponse(
            f"""<!DOCTYPE html>
<html><head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Returning to the app...</title>
  <meta http-equiv="refresh" content="0; url={safe_html_url}">
  <script>window.location.replace({js_url});</script>
</head><body style="font-family:system-ui,sans-serif;padding:48px 24px;text-align:center;">
  <p>Returning you to the app...</p>
  <p><a href="{safe_html_url}" style="display:inline-block;padding:12px 20px;border-radius:8px;background:#208AEF;color:#fff;text-decoration:none;">Return to app</a></p>
</body></html>"""
        )

    def _result_response(self, request, tx, credited, pending=False):
        """Redirect to the app deep link or the website wallet, as appropriate.

        ``pending`` means Paystack has not settled the payment either way (for
        example ``ongoing`` or ``abandoned``). It must not be reported as a
        failure: the transaction stays payable/creditable, and the app keeps
        its "not confirmed yet" card so the user can check again.
        """
        if tx.mobile_return_url:
            params = {
                "deposit": "success" if credited else "pending" if pending else "failed",
                "reference": tx.reference,
            }
            if credited:
                params["amount"] = str(tx.amount)
                params["balance"] = str(tx.wallet.balance)
            return self._app_redirect(request, _with_query(tx.mobile_return_url, params))

        frontend_url = _safe_frontend_url(request.GET.get("frontend_url"))
        if not credited:
            suffix = "" if pending else "?deposit=failed"
            return self._redirect_html(f"{frontend_url}/wallet{suffix}")
        redirect_url = (
            f"{frontend_url}/wallet/success?"
            + urlencode({
                "amount": tx.amount,
                "balance": tx.wallet.balance,
                "reference": tx.reference,
            })
        )
        return self._redirect_html(redirect_url)

    def get(self, request, *args, **kwargs):
        reference = request.GET.get("reference") or request.GET.get("trxref")
        if not reference:
            return self._redirect_html(
                f"{_safe_frontend_url(request.GET.get('frontend_url'))}/wallet?deposit=failed"
            )

        tx = (
            Transaction.objects.filter(
                reference=reference,
                type=Transaction.Type.DEPOSIT,
            )
            .select_related("wallet")
            .first()
        )
        if tx is None:
            return self._redirect_html(
                f"{_safe_frontend_url(request.GET.get('frontend_url'))}/wallet?deposit=failed"
            )

        if tx.status == Transaction.Status.COMPLETED:
            return self._result_response(request, tx, credited=True)
        if tx.status != Transaction.Status.PENDING:
            return self._result_response(request, tx, credited=False)

        data = verify_transaction(reference)
        paystack_status = _paystack_status(data)
        if paystack_status != "success":
            failed = _fail_deposit_if_terminal(tx, paystack_status)
            if not failed:
                # A concurrent webhook may have credited this deposit while
                # Paystack was being re-checked; never report it as pending.
                tx = _reload_transaction(tx.pk)
                if tx.status == Transaction.Status.COMPLETED:
                    return self._result_response(request, tx, credited=True)
            return self._result_response(request, tx, credited=False, pending=not failed)

        paystack_amount = Decimal(str(data["amount"])) / Decimal("100")
        gross_amount = tx.amount
        if paystack_amount != tx.amount:
            gross_amount = paystack_amount
        fee = _paystack_fee(data)
        credit_amount = max(gross_amount - fee, Decimal("0.00"))

        credited, tx = _complete_pending_deposit(tx.pk, credit_amount, fee)
        if credited:
            Notification.objects.create(
                recipient=tx.wallet.user,
                type=Notification.Type.WALLET_DEPOSIT,
                title="Deposit Successful",
                message=f"Your wallet has been funded with ₦{credit_amount}.",
            )

        return self._result_response(request, tx, credited=True)


class WalletVerifyView(generics.GenericAPIView):
    permission_classes = (permissions.IsAuthenticated,)

    def _response(self, tx):
        return Response({
            "wallet": WalletSerializer(tx.wallet).data,
            "transaction": TransactionSerializer(tx).data,
        }, status=status.HTTP_200_OK)

    def _verify(self, reference):
        try:
            return verify_transaction(reference)
        except Exception:
            # Paystack errors must never surface as a 500 debug page; the user
            # only needs to know the payment could not be confirmed right now.
            raise ValidationError({
                "reference": "We could not confirm this payment with Paystack. "
                             "Please try again in a moment."
            })

    def _verify_success(self, reference):
        data = self._verify(reference)
        if _paystack_status(data) != "success":
            raise ValidationError({"reference": "Payment verification failed."})
        return data

    def post(self, request, *args, **kwargs):
        reference = request.data.get("reference")
        if not reference:
            raise ValidationError({"reference": "This field is required."})

        tx = (
            Transaction.objects.select_related("wallet")
            .filter(
                reference=reference,
                type=Transaction.Type.DEPOSIT,
                wallet__user=request.user,
            )
            .order_by("created_at")
            .first()
        )
        if tx is None:
            # A reference that is already on file for someone else must never
            # be re-verified into this user's wallet: Paystack references are
            # visible in checkout URLs.
            if Transaction.objects.filter(
                reference=reference, type=Transaction.Type.DEPOSIT,
            ).exists():
                raise ValidationError({
                    "reference": "This payment reference does not belong to your account."
                })

            data = self._verify_success(reference)
            customer_email = str(
                ((data.get("customer") or {}).get("email") or "")
            ).strip().lower()
            if not customer_email or customer_email != (request.user.email or "").strip().lower():
                raise ValidationError({
                    "reference": "This payment was not made by your account."
                })

            paystack_amount = Decimal(str(data["amount"])) / Decimal("100")
            wallet, _ = Wallet.objects.get_or_create(user=request.user)
            try:
                tx = Transaction.objects.create(
                    wallet=wallet, type=Transaction.Type.DEPOSIT, amount=paystack_amount,
                    status=Transaction.Status.PENDING, reference=reference,
                )
            except IntegrityError:
                # Another request created the same deposit row first.
                tx = (
                    Transaction.objects.select_related("wallet")
                    .filter(reference=reference, type=Transaction.Type.DEPOSIT)
                    .order_by("created_at")
                    .first()
                )
                if tx is None or tx.wallet.user_id != request.user.id:
                    raise ValidationError({
                        "reference": "This payment has already been claimed."
                    })
                if tx.status == Transaction.Status.FAILED:
                    raise ValidationError({"reference": "Payment verification failed."})

            if tx.status != Transaction.Status.COMPLETED:
                fee = _paystack_fee(data)
                credit_amount = max(paystack_amount - fee, Decimal("0.00"))
                credited, tx = _complete_pending_deposit(tx.pk, credit_amount, fee)
                if credited:
                    Notification.objects.create(
                        recipient=request.user, type=Notification.Type.WALLET_DEPOSIT,
                        title="Deposit Successful",
                        message=f"Your wallet has been funded with ₦{credit_amount}.",
                    )
            return self._response(tx)

        if tx.status == Transaction.Status.COMPLETED:
            return self._response(tx)

        data = self._verify(reference)
        status_value = _paystack_status(data)
        if status_value != "success":
            # Dropping the deposit to FAILED here would break the safety net:
            # the charge.success webhook only credits PENDING transactions. An
            # inconclusive status must therefore leave the deposit pending so a
            # late webhook can still credit the wallet.
            if _fail_deposit_if_terminal(tx, status_value):
                raise ValidationError({"reference": "Payment verification failed."})
            tx = _reload_transaction(tx.pk)
            if tx.status == Transaction.Status.COMPLETED:
                return self._response(tx)
            raise ValidationError({
                "reference": (
                    "Paystack has not confirmed this payment yet. "
                    "Try again in a moment."
                )
            })
        paystack_amount = Decimal(str(data["amount"])) / Decimal("100")
        gross_amount = tx.amount
        if paystack_amount != tx.amount:
            gross_amount = paystack_amount
        fee = _paystack_fee(data)
        credit_amount = max(gross_amount - fee, Decimal("0.00"))

        credited, tx = _complete_pending_deposit(tx.pk, credit_amount, fee)
        if credited:
            Notification.objects.create(
                recipient=request.user, type=Notification.Type.WALLET_DEPOSIT,
                title="Deposit Successful",
                message=f"Your wallet has been funded with ₦{credit_amount}.",
            )
        return self._response(tx)


class WalletWithdrawView(generics.GenericAPIView):
    permission_classes = (permissions.IsAuthenticated,)

    def post(self, request, *args, **kwargs):
        wallet, _ = Wallet.objects.get_or_create(user=request.user)

        if not wallet.can_withdraw:
            if wallet.status == Wallet.Status.LOCKED:
                raise ValidationError({"status": "Your wallet is locked. Withdrawals are not available."})
            if wallet.status == Wallet.Status.FROZEN:
                raise ValidationError({"status": "Your wallet is frozen. Withdrawals are not available."})
            if wallet.status == Wallet.Status.WITHDRAWALS_SUSPENDED:
                raise ValidationError({"status": "Withdrawals are temporarily suspended on your account."})

        amount = request.data.get("amount")
        account_number = request.data.get("account_number")
        bank_code = request.data.get("bank_code")
        account_name = request.data.get("account_name")
        raw_idempotency_key = request.data.get("idempotency_key")
        if raw_idempotency_key in (None, ""):
            raise ValidationError({
                "idempotency_key": "This field is required for withdrawals."
            })
        idempotency_key = ""
        if raw_idempotency_key not in (None, ""):
            if not isinstance(raw_idempotency_key, str):
                raise ValidationError({"idempotency_key": "A string request key is required."})
            idempotency_key = raw_idempotency_key.strip()
            if not idempotency_key or len(idempotency_key) > 64:
                raise ValidationError({"idempotency_key": "Use between 1 and 64 characters."})
        if amount is None or amount == "":
            raise ValidationError({"amount": "This field is required."})
        if not account_number:
            raise ValidationError({"account_number": "This field is required."})
        if not bank_code:
            raise ValidationError({"bank_code": "This field is required."})
        if not account_name:
            raise ValidationError({"account_name": "This field is required."})
        account_number = str(account_number).strip()
        bank_code = str(bank_code).strip()
        account_name = str(account_name).strip()
        encrypted_details = encrypt_withdrawal_details(
            account_name, account_number, bank_code
        )
        amount = parse_wallet_amount(amount)

        request_hash = ""
        if idempotency_key:
            canonical_request = json.dumps(
                {
                    "amount": format(amount.normalize(), "f"),
                    "account_number": account_number,
                    "bank_code": bank_code,
                    "account_name": account_name,
                },
                sort_keys=True,
                separators=(",", ":"),
                ensure_ascii=False,
            )
            request_hash = hashlib.sha256(canonical_request.encode("utf-8")).hexdigest()

        # Reserve the funds atomically *before* calling Paystack. The old flow
        # checked the balance, performed the transfer, then debited a stale
        # in-memory wallet, so two concurrent requests could both pass the
        # check and overdraw (or lose a deduction to last-write-wins).
        with db_transaction.atomic():
            wallet = Wallet.objects.select_for_update().get(pk=wallet.pk)
            existing_tx = None
            if idempotency_key:
                existing_tx = Transaction.objects.select_for_update().filter(
                    wallet=wallet,
                    type=Transaction.Type.WITHDRAWAL,
                    withdrawal_idempotency_key=idempotency_key,
                ).first()
                if existing_tx is not None:
                    if not hmac.compare_digest(existing_tx.withdrawal_request_hash, request_hash):
                        raise WithdrawalConflict({
                            "idempotency_key": "This request key was already used for a different withdrawal."
                        })
                    if existing_tx.status == Transaction.Status.COMPLETED:
                        return Response({
                            "wallet": WalletSerializer(wallet).data,
                            "transaction": TransactionSerializer(existing_tx).data,
                        }, status=status.HTTP_200_OK)
                    if existing_tx.status == Transaction.Status.PENDING:
                        if (
                            (
                                existing_tx.withdrawal_recipient_code
                                or existing_tx.withdrawal_encrypted_details
                            )
                            and existing_tx.withdrawal_attempted_at is None
                        ):
                            db_transaction.on_commit(
                                lambda tx_id=existing_tx.pk: _dispatch_withdrawal(tx_id)
                            )
                        return Response({
                            "wallet": WalletSerializer(wallet).data,
                            "transaction": TransactionSerializer(existing_tx).data,
                            "message": _pending_withdrawal_message(existing_tx),
                        }, status=status.HTTP_202_ACCEPTED)
            if not wallet.can_withdraw:
                raise ValidationError({"status": "Withdrawals are not available for this wallet."})
            if wallet.balance < amount:
                raise ValidationError({"amount": "Insufficient balance."})
            wallet.balance -= amount
            wallet.save(update_fields=("balance", "updated_at"))
            withdrawal_reference = f"wd_{uuid.uuid4().hex}"
            if existing_tx is None:
                tx = Transaction.objects.create(
                    wallet=wallet, type=Transaction.Type.WITHDRAWAL, amount=amount,
                    status=Transaction.Status.PENDING, reference=withdrawal_reference,
                    withdrawal_idempotency_key=idempotency_key,
                    withdrawal_request_hash=request_hash,
                    withdrawal_encrypted_details=encrypted_details,
                )
            else:
                tx = existing_tx
                tx.status = Transaction.Status.PENDING
                tx.reference = withdrawal_reference
                tx.fee = Decimal("0.00")
                tx.withdrawal_encrypted_details = encrypted_details
                tx.withdrawal_recipient_code = ""
                tx.withdrawal_processing_started_at = None
                tx.withdrawal_attempted_at = None
                tx.withdrawal_transfer_code = ""
                tx.withdrawal_provider_status = ""
                tx.withdrawal_otp_required_at = None
                tx.withdrawal_otp_last_sent_at = None
                tx.withdrawal_failure_reason = ""
                tx.save(update_fields=(
                    "status", "reference", "fee", "withdrawal_encrypted_details",
                    "withdrawal_recipient_code",
                    "withdrawal_processing_started_at", "withdrawal_attempted_at",
                    "withdrawal_transfer_code", "withdrawal_provider_status",
                    "withdrawal_otp_required_at", "withdrawal_otp_last_sent_at",
                    "withdrawal_failure_reason",
                ))

        queued = _dispatch_withdrawal(tx.pk)
        tx.refresh_from_db()
        wallet.refresh_from_db()
        payload = {
            "wallet": WalletSerializer(wallet).data,
            "transaction": TransactionSerializer(tx).data,
        }
        if tx.status == Transaction.Status.FAILED:
            payload["message"] = (
                f"{tx.withdrawal_failure_reason} The reserved funds have been "
                "returned to your wallet."
                if tx.withdrawal_failure_reason else
                "The withdrawal failed and the reserved funds have been "
                "returned to your wallet."
            )
        elif tx.status == Transaction.Status.COMPLETED:
            payload["message"] = "Withdrawal sent successfully."
        elif tx.withdrawal_provider_status == "otp":
            payload["message"] = _pending_withdrawal_message(tx)
        elif queued:
            payload["message"] = "Withdrawal submitted and is processing."
        else:
            payload["message"] = (
                "Withdrawal is recorded and funds remain reserved. "
                "Processing will retry automatically; do not submit a new request."
            )
        return Response(
            payload,
            status=(
                status.HTTP_202_ACCEPTED
                if tx.status == Transaction.Status.PENDING
                else status.HTTP_200_OK
            ),
        )


class TransactionListView(generics.ListAPIView):
    serializer_class = TransactionSerializer
    permission_classes = (permissions.IsAuthenticated,)

    def get_queryset(self):
        queryset = (
            Transaction.objects.filter(wallet__user=self.request.user)
            .select_related("wallet")
            .order_by("-created_at", "-id")
        )
        transaction_type = self.request.query_params.get("type")
        transaction_status = self.request.query_params.get("status")
        if transaction_type:
            queryset = queryset.filter(type=transaction_type)
        if transaction_status:
            queryset = queryset.filter(status=transaction_status)
        return queryset


class SellerContactAccessView(generics.GenericAPIView):
    permission_classes = (permissions.IsAuthenticated,)

    def get(self, request, *args, **kwargs):
        if not request.user.is_seller:
            raise ValidationError({"detail": "Only sellers can check seller contact access."})
        call_access = _is_call_contact_access_request(request)
        relationship = _resolve_contact_relationship(request)
        relationship_access = bool(relationship and not call_access)
        if relationship_access:
            access = get_contact_access_for_relationship(*relationship)
            expires_at = access["expires_at"]
            has_access = access["has_access"]
        else:
            access = get_seller_contact_access(request.user)
            expires_at = access.expires_at if access else None
            has_access = access is not None
        settings = get_contact_fee_settings()
        if has_access:
            return Response({
                "has_access": True,
                "expires_at": expires_at,
                "amount_paid": (
                    "0.00" if relationship_access
                    else str(access.amount_paid) if access
                    else "0.00"
                ),
                "paid_by": access.get("paid_by") if relationship_access else "seller",
                "fee": str(settings["fee"]),
                "duration_days": settings["duration_days"],
            })
        wallet = getattr(request.user, "wallet", None)
        return Response({
            "has_access": False,
            "fee": str(settings["fee"]),
            "duration_days": settings["duration_days"],
            "balance": str(wallet.balance) if wallet else "0.00",
        })


class SellerPayContactFeeView(generics.GenericAPIView):
    permission_classes = (permissions.IsAuthenticated,)

    def post(self, request, *args, **kwargs):
        if not request.user.is_seller:
            raise ValidationError({"detail": "Only sellers can pay the contact fee."})
        call_access = _is_call_contact_access_request(request)
        relationship = _resolve_contact_relationship(request)
        if call_access or not relationship:
            result = ensure_seller_contact_access(request.user)
        else:
            result = ensure_contact_access_for_relationship(
                *relationship,
                payer=request.user,
            )
        if not result["has_access"]:
            return Response(result, status=status.HTTP_402_PAYMENT_REQUIRED)
        return Response(result, status=status.HTTP_200_OK)


class BuyerContactAccessView(generics.GenericAPIView):
    permission_classes = (permissions.IsAuthenticated,)

    def get(self, request, *args, **kwargs):
        if not request.user.is_buyer:
            raise ValidationError({"detail": "Only buyers can check buyer contact access."})
        call_access = _is_call_contact_access_request(request)
        settings = get_buyer_contact_fee_settings()
        relationship = _resolve_contact_relationship(request)
        relationship_access = bool(relationship and not call_access)
        if relationship_access:
            access = get_contact_access_for_relationship(*relationship)
            expires_at = access["expires_at"]
            has_access = access["has_access"]
        else:
            expires_at = get_buyer_contact_access_expiry(request.user)
            access = None
            has_access = expires_at is not None
        if has_access:
            response = {
                "has_access": True,
                "expires_at": expires_at,
                "fee": str(settings["fee"]),
                "duration_days": settings["duration_days"],
            }
            if relationship_access:
                response.update({
                    "amount_paid": "0.00",
                    "paid_by": access["paid_by"],
                })
            elif call_access:
                response["paid_by"] = "buyer"
            return Response(response)
        wallet = getattr(request.user, "wallet", None)
        return Response({
            "has_access": False,
            "fee": str(settings["fee"]),
            "duration_days": settings["duration_days"],
            "balance": str(wallet.balance) if wallet else "0.00",
        })


class BuyerPayContactFeeView(generics.GenericAPIView):
    permission_classes = (permissions.IsAuthenticated,)

    def post(self, request, *args, **kwargs):
        if not request.user.is_buyer:
            raise ValidationError({"detail": "Only buyers can pay the buyer contact fee."})
        call_access = _is_call_contact_access_request(request)
        relationship = _resolve_contact_relationship(request)
        if call_access or not relationship:
            result = ensure_buyer_contact_access(request.user)
        else:
            result = ensure_contact_access_for_relationship(
                *relationship,
                payer=request.user,
            )
        if not result["has_access"]:
            return Response(result, status=status.HTTP_402_PAYMENT_REQUIRED)
        return Response(result, status=status.HTTP_200_OK)


class PaystackWebhookView(View):
    """Handle verified Paystack charge and transfer webhook events."""

    @method_decorator(csrf_exempt)
    def dispatch(self, *args, **kwargs):
        return super().dispatch(*args, **kwargs)

    def _restore_legacy_completed_withdrawal(self, transaction_id):
        with db_transaction.atomic():
            tx = Transaction.objects.select_for_update().get(pk=transaction_id)
            if (
                tx.status == Transaction.Status.COMPLETED
                and tx.withdrawal_provider_status != "success"
            ):
                tx.status = Transaction.Status.PENDING
                tx.save(update_fields=("status",))

    def _handle_transfer_event(self, reference):
        if not reference:
            return HttpResponse("Missing reference", status=400)
        try:
            tx = Transaction.objects.get(
                reference=reference,
                type=Transaction.Type.WITHDRAWAL,
            )
        except (Transaction.DoesNotExist, Transaction.MultipleObjectsReturned):
            return HttpResponse("Transaction not found", status=200)
        if (
            tx.status == Transaction.Status.COMPLETED
            and tx.withdrawal_provider_status == "success"
        ):
            return HttpResponse("OK")

        try:
            verification = verify_transfer(reference)
        except Exception:
            logger.exception("Could not verify transfer webhook reference %s", reference)
            return HttpResponse("Verification unavailable", status=503)

        result = TransferResult(
            reference=str(verification.get("reference") or reference),
            fee=_transfer_fee(verification),
            status=_paystack_status(verification) or "unknown",
            transfer_code=str(verification.get("transfer_code") or ""),
        )
        if result.status == "success":
            if tx.status == Transaction.Status.COMPLETED:
                Transaction.objects.filter(
                    pk=tx.pk,
                    status=Transaction.Status.COMPLETED,
                ).update(
                    withdrawal_provider_status="success",
                    withdrawal_transfer_code=result.transfer_code or tx.withdrawal_transfer_code,
                )
            else:
                _complete_withdrawal(
                    tx.pk, result.reference, result.fee, result.transfer_code
                )
        else:
            self._restore_legacy_completed_withdrawal(tx.pk)
            if result.status in PAYSTACK_TERMINAL_FAILURE_STATUSES:
                _release_reserved_withdrawal(
                    tx.pk, "Paystack reported this withdrawal as failed."
                )
            else:
                _mark_withdrawal_provider_state(tx.pk, result)
        return HttpResponse("OK")

    def post(self, request):
        # Verify HMAC-SHA256 signature
        signature = request.headers.get("X-Paystack-Signature", "")
        payload = request.body
        expected = hmac.new(
            settings.PAYSTACK_SECRET_KEY.encode("utf-8"),
            payload,
            hashlib.sha256,
        ).hexdigest()
        if not hmac.compare_digest(signature, expected):
            return HttpResponse("Invalid signature", status=400)

        try:
            event = json.loads(payload)
        except json.JSONDecodeError:
            return HttpResponse("Invalid JSON", status=400)

        event_name = event.get("event")
        if event_name in {"transfer.success", "transfer.failed", "transfer.reversed"}:
            return self._handle_transfer_event(event.get("data", {}).get("reference"))
        if event_name != "charge.success":
            return HttpResponse("OK")

        data = event.get("data", {})
        reference = data.get("reference")
        if not reference:
            return HttpResponse("Missing reference", status=400)

        try:
            tx = Transaction.objects.get(
                reference=reference,
                type=Transaction.Type.DEPOSIT,
                status=Transaction.Status.PENDING,
            )
        except (Transaction.DoesNotExist, Transaction.MultipleObjectsReturned):
            return HttpResponse("Transaction not found or already processed", status=200)

        # Verify with Paystack API
        verify_data = verify_transaction(reference)
        if _paystack_status(verify_data) != "success":
            _fail_deposit_if_terminal(tx, _paystack_status(verify_data))
            return HttpResponse("Verification failed", status=200)

        paystack_amount = Decimal(str(verify_data["amount"])) / Decimal("100")
        gross_amount = tx.amount
        if paystack_amount != tx.amount:
            gross_amount = paystack_amount
        fee = _paystack_fee(verify_data)
        credit_amount = max(gross_amount - fee, Decimal("0.00"))

        credited, tx = _complete_pending_deposit(tx.pk, credit_amount, fee)
        if credited:
            Notification.objects.create(
                recipient=tx.wallet.user,
                type=Notification.Type.WALLET_DEPOSIT,
                title="Deposit Successful",
                message=f"Your wallet has been funded with ₦{credit_amount}.",
            )

        return HttpResponse("OK")
