from django.db.models import Q
from django.contrib.auth import get_user_model
from rest_framework.exceptions import APIException, PermissionDenied, ValidationError
from django.utils import timezone

from accounts.audit import log_audit
from transactions.utils import (
    assert_contact_relationship_available,
    get_buyer_contact_access_expiry,
    get_buyer_contact_fee_settings,
    get_contact_access_for_relationship,
    get_contact_fee_settings,
    get_seller_contact_access,
)

from .models import CallRestriction, CallSession, Conversation

User = get_user_model()


class ContactAccessRequired(PermissionDenied):
    default_code = "contact_access_expired"

    def __init__(self, *, buyer=False):
        fee_settings = (
            get_buyer_contact_fee_settings()
            if buyer else get_contact_fee_settings()
        )
        message = (
            "Contact access is required or has expired. Pay or renew your "
            "existing contact access to continue calling."
        )
        super().__init__(message, code=self.default_code)
        self.detail = {
            "success": False,
            "code": self.default_code,
            "detail": message,
            "message": message,
            "amount": f"{fee_settings['fee']:.2f}",
            "currency": "NGN",
            "validity_hours": fee_settings["duration_days"] * 24,
            "renewal_required": True,
        }


class CallPermissionService:
    ACTIVE_STATUSES = (CallSession.Status.RINGING, CallSession.Status.CONNECTED)

    @staticmethod
    def _authenticated(user):
        return bool(
            user
            and getattr(user, "is_authenticated", False)
            and getattr(user, "pk", None)
        )

    @classmethod
    def can_initiate(cls, user, conversation):
        if not cls._authenticated(user):
            return False
        if user.pk == conversation.seller_id:
            return bool(user.is_seller)
        if user.pk != conversation.buyer_id or not user.is_buyer:
            return False
        return CallSession.objects.filter(
            conversation=conversation,
            initiator_id=conversation.seller_id,
            recipient_id=conversation.buyer_id,
        ).exists()

    @staticmethod
    def get_caller_contact_access(user, buyer, seller):
        if user.pk == buyer.pk:
            expires_at = get_buyer_contact_access_expiry(buyer)
            return {
                "has_access": expires_at is not None,
                "expires_at": expires_at,
                "paid_by": "buyer" if expires_at else None,
            }

        access = get_seller_contact_access(seller)
        return {
            "has_access": access is not None,
            "expires_at": access.expires_at if access else None,
            "paid_by": "seller" if access else None,
        }

    @classmethod
    def require_caller_contact_access(cls, user, buyer, seller):
        access = cls.get_caller_contact_access(user, buyer, seller)
        if not access["has_access"]:
            raise ContactAccessRequired(buyer=user.pk == buyer.pk)
        return access

    @classmethod
    def _validate_relationship(cls, actor, conversation):
        if not cls._authenticated(actor):
            raise PermissionDenied("Authentication is required to place a call.")
        if not conversation or actor.pk not in (
            conversation.buyer_id,
            conversation.seller_id,
        ):
            raise PermissionDenied("You are not a participant in this conversation.")

        buyer = conversation.buyer
        seller = conversation.seller
        cls.validate_users(buyer, seller)
        return buyer, seller

    @classmethod
    def validate_users(cls, buyer, seller):
        if not CallPermissionService._authenticated(buyer) or not CallPermissionService._authenticated(seller):
            raise PermissionDenied("Both accounts must be available to place a call.")
        if not buyer.is_buyer or not seller.is_seller:
            raise PermissionDenied({
                "detail": "Calls require an active buyer-seller relationship.",
                "code": "invalid_call_relationship",
            })
        if (
            not buyer.is_active
            or not seller.is_active
            or buyer.account_status != User.AccountStatus.ACTIVE
            or seller.account_status != User.AccountStatus.ACTIVE
        ):
            raise PermissionDenied({
                "detail": "Calls are unavailable while either account is inactive.",
                "code": "account_unavailable",
            })
        cls._assert_calling_allowed(buyer)
        cls._assert_calling_allowed(seller)
        assert_contact_relationship_available(buyer, seller)

    @staticmethod
    def _assert_calling_allowed(user):
        now = timezone.now()
        restricted = CallRestriction.objects.filter(
            user_id=user.pk,
            is_active=True,
        ).filter(
            Q(expires_at__isnull=True) | Q(expires_at__gt=now),
        ).exists()
        if restricted:
            raise PermissionDenied({
                "detail": "Calling is unavailable for this account.",
                "code": "call_restricted",
            })

    @classmethod
    def validate_conversation(
        cls, actor, conversation, *, require_active=True, require_contact_access=False,
    ):
        if (
            conversation
            and cls._authenticated(actor)
            and actor.pk == conversation.seller_id
            and not actor.is_seller
        ):
            raise PermissionDenied({
                "detail": "Only sellers can initiate a new call.",
                "code": "callback_not_allowed",
            })
        buyer, seller = cls._validate_relationship(actor, conversation)
        if require_active and conversation.status != Conversation.Status.ACTIVE:
            raise ValidationError({
                "detail": "Calls are only available in active conversations.",
                "code": "conversation_unavailable",
            })
        access = get_contact_access_for_relationship(buyer, seller)
        if require_contact_access and not access["has_access"]:
            raise ContactAccessRequired(buyer=actor.pk == buyer.pk)
        return access

    @classmethod
    def _log_start_result(
        cls, actor, conversation, recipient, action, *, allowed, access=None,
        error=None, request=None,
    ):
        error_detail = getattr(error, "detail", None)
        if isinstance(error_detail, dict):
            code = str(error_detail.get("code", getattr(error, "default_code", "call_denied")))
            reason = str(error_detail.get("detail", error_detail))
        else:
            code = str(getattr(error, "default_code", ""))
            reason = str(error_detail or "")

        log_audit(
            actor=actor if cls._authenticated(actor) else None,
            target_user=recipient,
            action="call_permission",
            action_group="user",
            resource_type="call_permission",
            resource_id=conversation.pk if conversation else None,
            resource_ref=str(conversation.pk) if conversation else "",
            description=(
                "Call permission granted."
                if allowed else "Call permission denied."
            ),
            details={
                "action": action,
                "allowed": allowed,
                "code": code,
                "reason": reason,
                "buyer_id": conversation.buyer_id if conversation else None,
                "seller_id": conversation.seller_id if conversation else None,
                "contact_access_paid_by": access.get("paid_by") if access else None,
                "contact_access_expires_at": (
                    access["expires_at"].isoformat()
                    if access and access.get("expires_at") else None
                ),
            },
            status="success" if allowed else "denied",
            request=request,
        )

    @classmethod
    def authorize_start(cls, actor, conversation, recipient=None, *, request=None):
        action = "call_start"
        access = None
        if conversation and actor and getattr(actor, "pk", None) == conversation.buyer_id:
            action = "buyer_callback"
        try:
            if (
                conversation
                and cls._authenticated(actor)
                and actor.pk == conversation.seller_id
                and not actor.is_seller
            ):
                raise PermissionDenied({
                    "detail": "Only sellers can initiate a new call.",
                    "code": "callback_not_allowed",
                })

            buyer, seller = cls._validate_relationship(actor, conversation)
            if conversation.status != Conversation.Status.ACTIVE:
                raise ValidationError({
                    "detail": "Calls are only available in active conversations.",
                    "code": "conversation_unavailable",
                })

            expected_recipient = (
                buyer if actor.pk == seller.pk else seller
            )
            if recipient is not None and recipient.pk != expected_recipient.pk:
                raise PermissionDenied({
                    "detail": "The intended recipient does not match this conversation.",
                    "code": "invalid_call_recipient",
                })

            if actor.pk == seller.pk:
                action = "seller_initiation"
                if not actor.is_seller:
                    raise PermissionDenied({
                        "detail": "Only sellers can initiate a new call.",
                        "code": "seller_call_required",
                    })
            elif actor.pk == buyer.pk:
                action = "buyer_callback"
                if not cls.can_initiate(actor, conversation):
                    raise PermissionDenied({
                        "detail": (
                            "A buyer may call back only after the seller initiated "
                            "contact in this conversation."
                        ),
                        "code": "callback_not_allowed",
                    })
            else:
                raise PermissionDenied("You are not a participant in this conversation.")

            access = cls.require_caller_contact_access(actor, buyer, seller)

            if CallSession.objects.filter(
                conversation=conversation,
                status__in=cls.ACTIVE_STATUSES,
            ).exists():
                raise ValidationError({
                    "detail": "There is already an active call in this conversation.",
                    "code": "call_already_active",
                })

            active_calls = CallSession.objects.filter(
                status__in=cls.ACTIVE_STATUSES,
            )
            if active_calls.filter(
                initiator_id=actor.pk,
            ).exists() or active_calls.filter(recipient_id=actor.pk).exists():
                raise PermissionDenied({
                    "detail": "You are already in another call.",
                    "code": "caller_busy",
                })
            if active_calls.filter(
                initiator_id=expected_recipient.pk,
            ).exists() or active_calls.filter(recipient_id=expected_recipient.pk).exists():
                raise PermissionDenied({
                    "detail": "The recipient is already in another call.",
                    "code": "recipient_busy",
                })
        except APIException as error:
            cls._log_start_result(
                actor,
                conversation,
                recipient or (
                    expected_recipient
                    if "expected_recipient" in locals() else None
                ),
                action,
                allowed=False,
                access=access,
                error=error,
                request=request,
            )
            raise

        cls._log_start_result(
            actor,
            conversation,
            expected_recipient,
            action,
            allowed=True,
            access=access,
            request=request,
        )
        return expected_recipient

    @classmethod
    def authorize_call_participant(
        cls, call, user, *, require_active_access=True,
    ):
        if not cls._authenticated(user):
            raise PermissionDenied("Authentication is required to access this call.")
        if user.pk not in (call.initiator_id, call.recipient_id):
            raise PermissionDenied("You are not a participant in this call.")
        if (
            not user.is_active
            or user.account_status != User.AccountStatus.ACTIVE
        ):
            raise PermissionDenied({
                "detail": "Calls are unavailable while your account is inactive.",
                "code": "account_unavailable",
            })
        cls._assert_calling_allowed(user)

        if require_active_access and call.status in cls.ACTIVE_STATUSES:
            cls.validate_conversation(
                user,
                call.conversation,
                require_active=True,
                require_contact_access=require_active_access,
            )
        return call
