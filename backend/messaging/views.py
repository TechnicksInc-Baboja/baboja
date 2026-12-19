import mimetypes
import os

from django.core import signing
from django.db import IntegrityError, transaction as db_transaction
from django.db.models import Count, F, OuterRef, Prefetch, Q, Subquery
from django.http import FileResponse, Http404
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import generics, permissions, status
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.pagination import PageNumberPagination
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle

from accounts.presence import touch_presence
from marketplace.models import BuyerRequest, BuyerRequestImage, Notification
from transactions.utils import (
    assert_contact_relationship_available,
    ensure_contact_access_for_relationship,
    get_contact_access_for_relationship,
)

from .attachments import read_message_attachment_token
from .models import Conversation, Message
from .serializers import (
    ConversationListSerializer,
    ConversationSerializer,
    MessageCreateSerializer,
    MessageSerializer,
)


class ConversationPagination(PageNumberPagination):
    """Let the chat clients ask for more than the default 20 rows.

    The popup dock pages through the list itself, so it needs a predictable
    ``page_size`` that the API actually honours.
    """

    page_size = 20
    page_size_query_param = "page_size"
    max_page_size = 100


def _require_relationship_contact_access(buyer, seller):
    assert_contact_relationship_available(buyer, seller)
    if not get_contact_access_for_relationship(buyer, seller)["has_access"]:
        raise PermissionDenied({
            "detail": "Contact access has expired. Pay or renew the existing contact fee to continue.",
            "code": "contact_access_expired",
        })


def _unread_message_filter(user, read_field):
    """Aggregate filter for messages the viewer has not read yet."""
    return (
        ~Q(messages__sender=user)
        & (
            Q(**{f"{read_field}__isnull": True})
            | Q(messages__created_at__gt=F(read_field))
        )
    )


def _conversation_images_prefetch():
    """Prefetch just the request image needed by the conversation preview."""
    return Prefetch(
        "buyer_request__images",
        queryset=BuyerRequestImage.objects.order_by("id"),
        to_attr="prefetched_images",
    )


def _latest_message_subquery():
    return (
        Message.objects.filter(conversation=OuterRef("pk"))
        .order_by("-created_at", "-id")
        .values("id")[:1]
    )


def _preview_annotations(user):
    """Preview + unread fields resolved without per-row queries."""
    return {
        "last_message_id": Subquery(_latest_message_subquery()),
        "buyer_unread_count": Count(
            "messages",
            filter=_unread_message_filter(user, "buyer_last_read_at"),
        ),
        "seller_unread_count": Count(
            "messages",
            filter=_unread_message_filter(user, "seller_last_read_at"),
        ),
    }


def _conversation_preview_queryset(user):
    return (
        Conversation.objects.filter(Q(buyer=user) | Q(seller=user))
        .select_related("buyer", "seller", "buyer_request")
        .prefetch_related(_conversation_images_prefetch())
        .annotate(**_preview_annotations(user))
    )


class ConversationListView(generics.ListAPIView):
    serializer_class = ConversationListSerializer
    permission_classes = (permissions.IsAuthenticated,)
    pagination_class = ConversationPagination

    def get_queryset(self):
        user = self.request.user
        # Presence is refreshed by the heartbeat endpoint and by message
        # sends. Doing it here as well turned every 30s list poll into a DB
        # write, which serialises on SQLite and is unnecessary.
        qs = _conversation_preview_queryset(user).order_by("-updated_at")
        # Chat-app search (optional, so the existing Messages screen is
        # unaffected when no query is supplied).
        query = (self.request.query_params.get("q") or "").strip()
        if query:
            qs = qs.filter(
                Q(buyer__email__icontains=query)
                | Q(seller__email__icontains=query)
                | Q(buyer__first_name__icontains=query)
                | Q(buyer__last_name__icontains=query)
                | Q(seller__first_name__icontains=query)
                | Q(seller__last_name__icontains=query)
                | Q(buyer_request__title__icontains=query)
            )
        # Order deep links carry the order id, not a conversation id. Filtering
        # here lets the client resolve the thread even when it is not on the
        # inbox page it currently has loaded.
        order_id = (self.request.query_params.get("order") or "").strip()
        if order_id:
            try:
                qs = qs.filter(order_id=int(order_id))
            except (TypeError, ValueError):
                qs = qs.none()
        # Negotiation looks up the thread for one demand; without this filter
        # it could only match on the first page of unrelated conversations.
        buyer_request_id = (self.request.query_params.get("buyer_request") or "").strip()
        if buyer_request_id:
            try:
                qs = qs.filter(buyer_request_id=int(buyer_request_id))
            except (TypeError, ValueError):
                qs = qs.none()
        return qs

    def list(self, request, *args, **kwargs):
        queryset = self.filter_queryset(self.get_queryset())
        page = self.paginate_queryset(queryset)
        objects = list(page) if page is not None else list(queryset)

        # One query for every preview in the page instead of N queries.
        last_ids = [
            conversation.last_message_id
            for conversation in objects
            if conversation.last_message_id
        ]
        last_messages = {
            message.conversation_id: message
            for message in (
                Message.objects.filter(id__in=last_ids)
                .select_related("sender", "conversation")
            )
        }
        context = self.get_serializer_context()
        context["last_messages"] = last_messages
        serializer = self.get_serializer(objects, many=True, context=context)

        if page is not None:
            return self.get_paginated_response(serializer.data)
        return Response(serializer.data)


class ConversationDetailView(generics.RetrieveAPIView):
    """Lightweight conversation metadata for polling.

    The full thread is served by ``/conversations/{id}/messages/``; returning
    it here too made every 5–6s poll download the entire history.
    """

    serializer_class = ConversationListSerializer
    permission_classes = (permissions.IsAuthenticated,)

    def get_queryset(self):
        user = self.request.user
        return _conversation_preview_queryset(user)


class ConversationCreateView(generics.CreateAPIView):
    serializer_class = ConversationSerializer
    permission_classes = (permissions.IsAuthenticated,)

    def perform_create(self, serializer):
        user = self.request.user
        buyer_request_id = self.request.data.get("buyer_request")
        if not buyer_request_id:
            raise ValidationError({"buyer_request": "This field is required."})
        try:
            # get_object_or_404 raises ValueError for non-numeric ids, which
            # would surface as a 500 instead of a normal validation error.
            buyer_request = get_object_or_404(BuyerRequest, pk=buyer_request_id)
        except (TypeError, ValueError) as exc:
            raise ValidationError({"buyer_request": "A valid buyer request id is required."}) from exc

        if buyer_request.buyer == user:
            self._create_as_buyer(serializer, buyer_request)
            return
        self._create_as_seller(serializer, buyer_request)

    def _create_as_seller(self, serializer, buyer_request):
        user = self.request.user
        if not getattr(user, "is_seller", False):
            raise PermissionDenied("Only buyers and sellers can start conversations.")
        if Conversation.objects.filter(seller=user, buyer_request=buyer_request).exists():
            raise ValidationError({"buyer_request": "You already have a conversation for this buyer request."})
        # Marketplace eligibility + demand visibility must be checked before
        # the contact fee is charged: a blocked/banned seller, or a private,
        # unapproved or closed demand, must never cost the seller anything.
        from apps.matching_engine.services.eligibility import (
            assert_seller_can_start_conversation,
        )
        assert_seller_can_start_conversation(user, buyer_request)
        # Charge the contact fee and create the conversation in one atomic
        # block. If the conversation cannot be saved (for example a concurrent
        # duplicate hits the unique constraint), the fee is rolled back with it.
        with db_transaction.atomic():
            access = ensure_contact_access_for_relationship(
                buyer_request.buyer, user, user,
            )
            if not access["has_access"]:
                raise ValidationError({
                    "wallet": access.get("error", "Please fund your wallet to contact buyers.")
                })
            try:
                # A savepoint keeps the connection usable so the unique-constraint
                # error can be translated into a normal 400 response.
                with db_transaction.atomic():
                    serializer.save(
                        buyer=buyer_request.buyer, seller=user,
                        buyer_request=buyer_request, status=Conversation.Status.PENDING,
                    )
            except IntegrityError as exc:
                raise ValidationError({
                    "buyer_request": "You already have a conversation for this buyer request."
                }) from exc

    def _create_as_buyer(self, serializer, buyer_request):
        """Buyer-initiated negotiation with the seller behind a chosen offer.

        Requires an active paid contact access; the fee and the conversation
        commit together. The thread starts ACTIVE because the buyer is the one
        opening it — there is no seller "accept message request" flow.
        """
        user = self.request.user
        from marketplace.models import Offer

        offer_id = self.request.data.get("offer_id")
        offer = None
        if offer_id not in (None, ""):
            try:
                offer_pk = int(offer_id)
            except (TypeError, ValueError) as exc:
                raise ValidationError({"offer_id": "A valid offer id is required."}) from exc
            offer = (
                Offer.objects.select_related("seller")
                .filter(pk=offer_pk, buyer_request=buyer_request)
                .first()
            )
        if offer is None:
            raise ValidationError({
                "offer_id": "Choose an offer for this request to negotiate with its seller."
            })
        if offer.status != Offer.Status.PENDING:
            raise ValidationError({"offer_id": "You can only negotiate on a pending offer."})
        if Conversation.objects.filter(seller=offer.seller, buyer_request=buyer_request).exists():
            raise ValidationError({
                "buyer_request": "You already have a conversation with this seller for this request."
            })

        with db_transaction.atomic():
            assert_contact_relationship_available(offer.buyer_request.buyer, offer.seller)
            access = ensure_contact_access_for_relationship(
                user, offer.seller, user,
            )
            if not access["has_access"]:
                raise ValidationError({
                    "wallet": access.get("error", "Please fund your wallet to negotiate with sellers.")
                })
            try:
                with db_transaction.atomic():
                    conversation = serializer.save(
                        buyer=user, seller=offer.seller,
                        buyer_request=buyer_request, status=Conversation.Status.ACTIVE,
                    )
            except IntegrityError as exc:
                raise ValidationError({
                    "buyer_request": "You already have a conversation with this seller for this request."
                }) from exc
        Notification.objects.create(
            recipient=offer.seller,
            type=Notification.Type.NEW_MESSAGE,
            title="Negotiation Started",
            message=(
                f"{user.email} wants to negotiate about "
                f"'{buyer_request.title}'."
            ),
            reference_id=buyer_request.id,
        )
        return conversation


class ConversationAcceptView(generics.GenericAPIView):
    permission_classes = (permissions.IsAuthenticated,)

    def post(self, request, *args, **kwargs):
        conversation = get_object_or_404(
            Conversation, pk=self.kwargs["pk"], buyer=request.user, status=Conversation.Status.PENDING,
        )
        conversation.status = Conversation.Status.ACTIVE
        conversation.save(update_fields=("status", "updated_at"))
        # The seller otherwise only discovers the decision by polling.
        Notification.objects.create(
            recipient=conversation.seller,
            type=Notification.Type.NEW_MESSAGE,
            title="Message Request Accepted",
            message=(
                f"{request.user.email} accepted your message request about "
                f"'{conversation.buyer_request.title}'. You can now chat."
            ),
            reference_id=conversation.order_id or conversation.buyer_request_id,
        )
        return Response(ConversationSerializer(conversation, context=self.get_serializer_context()).data, status=status.HTTP_200_OK)


class ConversationRejectView(generics.GenericAPIView):
    permission_classes = (permissions.IsAuthenticated,)

    def post(self, request, *args, **kwargs):
        from django.utils import timezone
        conversation = get_object_or_404(
            Conversation, pk=self.kwargs["pk"], buyer=request.user, status=Conversation.Status.PENDING,
        )
        conversation.status = Conversation.Status.REJECTED
        conversation.rejected_at = timezone.now()
        conversation.rejection_count += 1
        conversation.save(update_fields=("status", "rejected_at", "rejection_count", "updated_at"))
        # No fake "buyer is unavailable" message: the decision is communicated
        # through a notification instead of polluting the thread.
        blocked = conversation.rejection_count >= 3
        Notification.objects.create(
            recipient=conversation.seller,
            type=Notification.Type.NEW_MESSAGE,
            title="Message Request Declined",
            message=(
                f"{request.user.email} declined your message request about "
                f"'{conversation.buyer_request.title}'. "
                + (
                    "You have been blocked from retrying for 24 hours."
                    if blocked else "You can try again with a new message."
                )
            ),
            reference_id=conversation.order_id or conversation.buyer_request_id,
        )
        return Response(ConversationSerializer(conversation, context=self.get_serializer_context()).data, status=status.HTTP_200_OK)


class MessageListCreateView(generics.ListCreateAPIView):
    parser_classes = (JSONParser, MultiPartParser, FormParser)
    permission_classes = (permissions.IsAuthenticated,)
    throttle_scope = "message_send"

    def get_throttles(self):
        # The chat screen polls this endpoint for new messages; only sends
        # should count against the rate limit.
        if self.request.method == "POST":
            return [ScopedRateThrottle()]
        return super().get_throttles()

    def get_serializer_class(self):
        if self.request.method == "POST":
            return MessageCreateSerializer
        return MessageSerializer

    def get_conversation(self):
        return get_object_or_404(
            Conversation.objects.select_related("buyer", "seller", "buyer_request").filter(
                Q(buyer=self.request.user) | Q(seller=self.request.user)
            ),
            pk=self.kwargs["pk"],
        )

    def get_queryset(self):
        conversation = self.get_conversation()
        # Reading messages is never gated by contact access; only sending is.
        qs = Message.objects.filter(conversation=conversation).select_related("sender", "conversation")
        after_id = self.request.query_params.get("after_id")
        before_id = self.request.query_params.get("before_id")
        if after_id is not None and before_id is not None:
            raise ValidationError({
                "detail": "Use either after_id or before_id, not both."
            })
        if after_id is not None:
            try:
                after_id = int(after_id)
            except (TypeError, ValueError) as exc:
                raise ValidationError({"after_id": "A valid message id is required."}) from exc
            if after_id < 1:
                raise ValidationError({"after_id": "Message id must be positive."})
            qs = qs.filter(id__gt=after_id)
        if before_id is not None:
            try:
                before_id = int(before_id)
            except (TypeError, ValueError) as exc:
                raise ValidationError({"before_id": "A valid message id is required."}) from exc
            if before_id < 1:
                raise ValidationError({"before_id": "Message id must be positive."})
            qs = qs.filter(id__lt=before_id)
        # Page 1 must be the *latest* page; the list() override reverses each
        # page back to chronological order for display.
        return qs.order_by("-created_at", "-id")

    def create(self, request, *args, **kwargs):
        # The write serializer accepts the uploaded file, but its default
        # representation would expose the raw public ``/media/`` URL. Return
        # the saved message through the read serializer so the response carries
        # the same signed, private attachment URL as GET /messages/.
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        self.perform_create(serializer)
        output = MessageSerializer(
            serializer.instance, context=self.get_serializer_context()
        )
        return Response(
            output.data,
            status=status.HTTP_201_CREATED,
            headers=self.get_success_headers(output.data),
        )

    def list(self, request, *args, **kwargs):
        conversation = self.get_conversation()
        user = request.user
        # A pending request is still locked for the buyer: opening it must not
        # mark the seller's opening message as read before it is accepted.
        if user == conversation.buyer:
            if conversation.status != Conversation.Status.PENDING:
                Conversation.objects.filter(pk=conversation.pk).update(
                    buyer_last_read_at=timezone.now()
                )
        elif user == conversation.seller:
            Conversation.objects.filter(pk=conversation.pk).update(seller_last_read_at=timezone.now())
        response = super().list(request, *args, **kwargs)
        # Pagination walks newest-first so the first page is the live tail of
        # the thread. Clients render oldest-to-newest, so flip each page back.
        data = response.data
        if isinstance(data, dict) and isinstance(data.get("results"), list):
            data["results"] = list(reversed(data["results"]))
        elif isinstance(data, list):
            response.data = list(reversed(data))
        return response

    @staticmethod
    def _assert_retry_allowed(conversation):
        """Raise if the seller is still serving the 24h block after 3 rejections.

        Pure check: it never mutates the conversation, so a rejected retry
        cannot change the stored status.
        """
        if conversation.rejection_count < 3 or not conversation.rejected_at:
            return
        elapsed = (timezone.now() - conversation.rejected_at).total_seconds()
        if elapsed < 86400:
            remaining = int(86400 - elapsed)
            raise ValidationError({
                "detail": (
                    "You have been blocked for 24h after 3 rejections. "
                    f"Try again in {remaining // 3600}h {(remaining % 3600) // 60}m."
                )
            })

    @staticmethod
    def _has_sent_current_attempt(conversation, user):
        """Has the seller already sent the opening message for this attempt?

        Messages sent before the last rejection belong to a previous attempt
        and must not block a legitimate retry.
        """
        messages = conversation.messages.filter(sender=user)
        if conversation.rejected_at:
            messages = messages.filter(created_at__gt=conversation.rejected_at)
        return messages.exists()

    def perform_create(self, serializer):
        conversation = self.get_conversation()
        user = self.request.user
        touch_presence(user)
        if user != conversation.buyer and user != conversation.seller:
            raise PermissionDenied("You are not a participant in this conversation.")
        _require_relationship_contact_access(
            conversation.buyer, conversation.seller,
        )

        # Serialize sends per conversation so two rapid requests cannot both
        # pass the opening-message rule or reopen a rejected conversation twice.
        with db_transaction.atomic():
            conversation = (
                Conversation.objects.select_for_update()
                .select_related("buyer", "seller", "buyer_request")
                .get(pk=conversation.pk)
            )

            is_retry = conversation.status == Conversation.Status.REJECTED
            if is_retry:
                if user != conversation.seller:
                    raise ValidationError({
                        "detail": "This conversation was rejected by the buyer."
                    })
                self._assert_retry_allowed(conversation)

            if conversation.status == Conversation.Status.PENDING:
                if user == conversation.buyer:
                    raise ValidationError({"detail": "Accept the conversation before sending messages."})
                if (
                    user == conversation.seller
                    and not is_retry
                    and self._has_sent_current_attempt(conversation, user)
                ):
                    raise ValidationError({"detail": "Your message request is pending. Wait for the buyer to accept."})

            if is_retry:
                # A retry starts a fresh pending attempt: the previous opening
                # message is ignored by `_has_sent_current_attempt`, and the
                # block counter resets once the 24h penalty has elapsed.
                conversation.status = Conversation.Status.PENDING
                if conversation.rejection_count >= 3:
                    conversation.rejection_count = 0
                conversation.save(update_fields=("status", "rejection_count", "updated_at"))

            if conversation.status == Conversation.Status.PENDING:
                serializer.save(conversation=conversation, sender=user)
                conversation.save(update_fields=("updated_at",))
                Notification.objects.create(
                    recipient=conversation.buyer, type=Notification.Type.NEW_MESSAGE,
                    title="New Message Request",
                    message=f"New message from {user.email} about '{conversation.buyer_request.title}'",
                    reference_id=conversation.buyer_request_id,
                )
                return

            if conversation.status != Conversation.Status.ACTIVE:
                raise ValidationError({"detail": "Conversation is not active."})

            serializer.save(conversation=conversation, sender=user)
            conversation.save(update_fields=("updated_at",))
            other = conversation.seller if user == conversation.buyer else conversation.buyer
            Notification.objects.create(
                recipient=other, type=Notification.Type.NEW_MESSAGE,
                title="New Message",
                message=f"New message in conversation about '{conversation.buyer_request.title}'",
                reference_id=conversation.order_id or conversation.buyer_request_id,
            )


class ConversationTypingView(generics.GenericAPIView):
    """Record that the caller is typing in the chat app.

    The signal expires automatically after ``messaging.presence.TYPING_WINDOW``;
    clients send it at most every couple of seconds while composing.
    """

    permission_classes = (permissions.IsAuthenticated,)

    def post(self, request, *args, **kwargs):
        conversation = get_object_or_404(
            Conversation.objects.filter(Q(buyer=request.user) | Q(seller=request.user)),
            pk=self.kwargs["pk"],
        )
        _require_relationship_contact_access(
            conversation.buyer, conversation.seller,
        )
        field = "buyer_typing_at" if request.user == conversation.buyer else "seller_typing_at"
        Conversation.objects.filter(pk=conversation.pk).update(**{field: timezone.now()})
        touch_presence(request.user)
        return Response({"detail": "ok"}, status=status.HTTP_200_OK)


class ConversationUnreadCountView(generics.GenericAPIView):
    permission_classes = (permissions.IsAuthenticated,)

    def get(self, request, *args, **kwargs):
        user = request.user
        # One aggregate query across every conversation the viewer belongs to.
        # Each message belongs to exactly one conversation and the viewer is
        # either its buyer or seller, so the OR branches never double-count.
        unread = (
            Message.objects.filter(
                Q(conversation__buyer=user) | Q(conversation__seller=user)
            )
            .exclude(sender=user)
            .filter(
                Q(
                    conversation__buyer=user,
                    conversation__buyer_last_read_at__isnull=True,
                )
                | Q(
                    conversation__buyer=user,
                    created_at__gt=F("conversation__buyer_last_read_at"),
                )
                | Q(
                    conversation__seller=user,
                    conversation__seller_last_read_at__isnull=True,
                )
                | Q(
                    conversation__seller=user,
                    created_at__gt=F("conversation__seller_last_read_at"),
                )
            )
            .count()
        )
        return Response({"count": unread})


class MessageAttachmentView(generics.GenericAPIView):
    """Serve a private message attachment from a signed, expiring URL.

    ``<img>``/``<video>``/``<audio>`` cannot attach a bearer token, so the
    serializer embeds a short-lived signature instead. The token is bound to
    the message and to the viewer it was issued for.
    """

    permission_classes = (permissions.AllowAny,)
    authentication_classes = ()

    def get(self, request, pk, *args, **kwargs):
        token = request.query_params.get("token", "")
        try:
            payload = read_message_attachment_token(token)
        except signing.BadSignature as exc:
            raise PermissionDenied(
                "This attachment link is invalid or has expired."
            ) from exc

        if payload.get("message_id") != pk:
            raise PermissionDenied("This attachment link is invalid or has expired.")

        message = get_object_or_404(
            Message.objects.select_related("conversation"), pk=pk
        )
        conversation = message.conversation
        viewer_id = payload.get("user_id")
        if viewer_id not in (conversation.buyer_id, conversation.seller_id):
            raise PermissionDenied("You do not have access to this attachment.")
        # The buyer cannot preview an attachment while the request is locked.
        if (
            viewer_id == conversation.buyer_id
            and conversation.status == Conversation.Status.PENDING
        ):
            raise PermissionDenied("Accept the message request to view this attachment.")
        if not message.attachment:
            raise Http404("Attachment not found.")

        content_type, _ = mimetypes.guess_type(message.attachment.name)
        return FileResponse(
            message.attachment.open("rb"),
            content_type=content_type or "application/octet-stream",
            filename=os.path.basename(message.attachment.name),
        )
