from rest_framework import serializers

from .attachments import build_message_attachment_url
from .models import Conversation, Message
from .presence import is_typing


class MessageSerializer(serializers.ModelSerializer):
    sender = serializers.StringRelatedField(read_only=True)
    attachment = serializers.SerializerMethodField()
    is_read = serializers.SerializerMethodField()

    class Meta:
        model = Message
        fields = ("id", "conversation", "sender", "sender_id", "content", "attachment", "is_read", "created_at", "updated_at")
        read_only_fields = ("id", "conversation", "sender", "sender_id", "created_at", "updated_at")

    def _viewer(self):
        request = self.context.get("request")
        return getattr(request, "user", None)

    def _is_locked_for_viewer(self, obj):
        """A pending buyer must not read the seller's opening message yet."""
        user = self._viewer()
        if not getattr(user, "is_authenticated", False):
            return False
        conversation = obj.conversation
        return (
            conversation.status == Conversation.Status.PENDING
            and conversation.buyer_id == user.id
            and obj.sender_id != user.id
        )

    def get_attachment(self, obj):
        if not obj.attachment or self._is_locked_for_viewer(obj):
            return None
        user = self._viewer()
        if not user or not user.is_authenticated:
            return None
        # Attachments live outside the public media tree and are only served
        # by the signed download endpoint.
        url = build_message_attachment_url(obj.id, user.id)
        request = self.context.get("request")
        return request.build_absolute_uri(url) if request else url

    def to_representation(self, instance):
        data = super().to_representation(instance)
        if self._is_locked_for_viewer(instance):
            data["content"] = ""
            data["attachment"] = None
        return data

    def get_is_read(self, obj):
        """True only for the viewer's own messages that the other party has read.

        Read receipts use the conversation read timestamps that already back
        the unread counters, so no extra per-message rows are needed.
        Returns ``None`` for messages sent by the other party.
        """
        request = self.context.get("request")
        user = getattr(request, "user", None)
        if not user or not user.is_authenticated or obj.sender_id != user.id:
            return None
        conversation = obj.conversation
        if conversation.buyer_id == user.id:
            other_read = conversation.seller_last_read_at
        elif conversation.seller_id == user.id:
            other_read = conversation.buyer_last_read_at
        else:
            return None
        return bool(other_read and obj.created_at <= other_read)


class MessageCreateSerializer(serializers.ModelSerializer):
    ALLOWED_ATTACHMENT_PREFIXES = ("image/", "video/", "audio/")
    MAX_ATTACHMENT_SIZE = 2 * 1024 * 1024
    MAX_CONTENT_LENGTH = 1000

    class Meta:
        model = Message
        fields = ("content", "attachment")

    def validate_attachment(self, value):
        if not value:
            return value
        if value.size > self.MAX_ATTACHMENT_SIZE:
            raise serializers.ValidationError("Attachment size must not exceed 2MB.")
        content_type = (getattr(value, "content_type", "") or "").lower()
        if not content_type.startswith(self.ALLOWED_ATTACHMENT_PREFIXES):
            raise serializers.ValidationError(
                "Attachment must be an image, video, or audio file."
            )
        return value

    def validate(self, attrs):
        content = (attrs.get("content") or "").strip()
        if len(content) > self.MAX_CONTENT_LENGTH:
            raise serializers.ValidationError({
                "content": (
                    f"Message must be {self.MAX_CONTENT_LENGTH} characters or fewer."
                )
            })
        if not content and not attrs.get("attachment"):
            raise serializers.ValidationError(
                {"content": "Provide a message or attach a file."}
            )
        # Store the trimmed value so the length cap matches what is rendered.
        attrs["content"] = content
        return attrs


class ConversationSerializer(serializers.ModelSerializer):
    buyer = serializers.StringRelatedField(read_only=True)
    seller = serializers.StringRelatedField(read_only=True)
    # Numeric ids let clients match a thread to a specific counterpart (the
    # negotiation panel must not reuse another seller's conversation).
    buyer_id = serializers.IntegerField(read_only=True)
    seller_id = serializers.IntegerField(read_only=True)
    last_message = serializers.SerializerMethodField()
    messages = MessageSerializer(many=True, read_only=True)
    buyer_request_title = serializers.SerializerMethodField()
    buyer_request_image = serializers.SerializerMethodField()
    buyer_name = serializers.SerializerMethodField()
    buyer_avatar = serializers.SerializerMethodField()
    seller_name = serializers.SerializerMethodField()
    seller_avatar = serializers.SerializerMethodField()
    unread_count = serializers.SerializerMethodField()
    buyer_last_seen_at = serializers.DateTimeField(source="buyer.last_seen_at", read_only=True)
    seller_last_seen_at = serializers.DateTimeField(source="seller.last_seen_at", read_only=True)
    buyer_is_online = serializers.SerializerMethodField()
    seller_is_online = serializers.SerializerMethodField()
    buyer_typing = serializers.SerializerMethodField()
    seller_typing = serializers.SerializerMethodField()
    my_last_read_at = serializers.SerializerMethodField()
    other_last_read_at = serializers.SerializerMethodField()

    class Meta:
        model = Conversation
        fields = (
            "id", "buyer", "seller", "buyer_id", "seller_id", "order", "buyer_request", "status",
            "last_message", "messages", "created_at", "updated_at",
            "rejection_count", "rejected_at", "buyer_request_title", "buyer_request_image",
            "buyer_name", "buyer_avatar", "seller_name", "seller_avatar",
            "unread_count", "buyer_last_seen_at", "seller_last_seen_at",
            "buyer_is_online", "seller_is_online", "buyer_typing", "seller_typing",
            "my_last_read_at", "other_last_read_at",
        )
        read_only_fields = (
            "id", "buyer", "seller", "buyer_id", "seller_id", "order", "buyer_request", "status",
            "last_message", "messages", "created_at", "updated_at",
            "rejection_count", "rejected_at", "buyer_request_title",
            "buyer_request_image", "buyer_name", "buyer_avatar",
            "seller_name", "seller_avatar", "unread_count",
            "buyer_last_seen_at", "seller_last_seen_at",
            "buyer_is_online", "seller_is_online", "buyer_typing",
            "seller_typing", "my_last_read_at", "other_last_read_at",
        )

    def get_last_message(self, obj):
        # List views resolve the latest message for the whole page in one
        # query and pass it as `last_messages`; detail views annotate the
        # latest id. The fallbacks keep create/accept/reject working.
        cached = self.context.get("last_messages")
        if cached is not None:
            last = cached.get(obj.id)
        else:
            prefetched = getattr(obj, "_prefetched_objects_cache", {}).get("messages")
            if prefetched is not None:
                last = max(prefetched, key=lambda m: (m.created_at, m.id)) if prefetched else None
            elif hasattr(obj, "last_message_id"):
                # The annotation is always present on list/detail querysets,
                # including conversations without messages. Do not fall back
                # to a per-row query when it is simply None.
                last = (
                    Message.objects.select_related("sender", "conversation")
                    .filter(pk=obj.last_message_id)
                    .first()
                    if obj.last_message_id
                    else None
                )
            else:
                last = obj.messages.order_by("-created_at", "-id").first()
        if last:
            return MessageSerializer(last, context=self.context).data
        return None

    def get_buyer_request_title(self, obj):
        return obj.buyer_request.title if obj.buyer_request else None

    def get_buyer_request_image(self, obj):
        if not obj.buyer_request:
            return None
        prefetched = getattr(obj.buyer_request, "prefetched_images", None)
        if prefetched is not None:
            img = prefetched[0] if prefetched else None
        else:
            img = obj.buyer_request.images.first()
        if img and img.image:
            request = self.context.get("request")
            return request.build_absolute_uri(img.image.url) if request else img.image.url
        return None

    def get_buyer_name(self, obj):
        return obj.buyer.get_full_name() or obj.buyer.email

    def get_buyer_avatar(self, obj):
        if obj.buyer.avatar:
            request = self.context.get("request")
            if request:
                return request.build_absolute_uri(obj.buyer.avatar.url)
            return obj.buyer.avatar.url
        return None

    def get_seller_name(self, obj):
        return obj.seller.get_full_name() or obj.seller.email

    def get_seller_avatar(self, obj):
        if obj.seller.avatar:
            request = self.context.get("request")
            if request:
                return request.build_absolute_uri(obj.seller.avatar.url)
            return obj.seller.avatar.url
        return None

    def get_unread_count(self, obj):
        user = self._viewer()
        if user == obj.buyer:
            if hasattr(obj, "buyer_unread_count"):
                return obj.buyer_unread_count
            last_read = obj.buyer_last_read_at
        elif user == obj.seller:
            if hasattr(obj, "seller_unread_count"):
                return obj.seller_unread_count
            last_read = obj.seller_last_read_at
        else:
            return 0

        # Detail views prefetch the full thread, so count from memory there
        # instead of issuing another query per row.
        prefetched = getattr(obj, "_prefetched_objects_cache", {}).get("messages")
        if prefetched is not None:
            return sum(
                1 for message in prefetched
                if message.sender_id != user.id
                and (last_read is None or message.created_at > last_read)
            )

        qs = obj.messages.exclude(sender=user)
        if last_read:
            qs = qs.filter(created_at__gt=last_read)
        return qs.count()

    # ── Presence / typing / read receipt helpers (chat app) ──────────

    def _viewer(self):
        request = self.context.get("request")
        return getattr(request, "user", None)

    def _is_online(self, user):
        from accounts.presence import is_online

        return is_online(getattr(user, "last_seen_at", None))

    def get_buyer_is_online(self, obj):
        return self._is_online(obj.buyer)

    def get_seller_is_online(self, obj):
        return self._is_online(obj.seller)

    def get_buyer_typing(self, obj):
        return is_typing(obj.buyer_typing_at)

    def get_seller_typing(self, obj):
        return is_typing(obj.seller_typing_at)

    def get_my_last_read_at(self, obj):
        user = self._viewer()
        if user == obj.buyer:
            return obj.buyer_last_read_at
        if user == obj.seller:
            return obj.seller_last_read_at
        return None

    def get_other_last_read_at(self, obj):
        user = self._viewer()
        if user == obj.buyer:
            return obj.seller_last_read_at
        if user == obj.seller:
            return obj.buyer_last_read_at
        return None


class ConversationListSerializer(ConversationSerializer):
    """Conversation row for list responses.

    The list endpoint must stay lightweight: it returns the preview fields but
    never the full message history. Threads fetch their messages through the
    dedicated messages endpoint (and the detail endpoint for polling).
    """

    class Meta(ConversationSerializer.Meta):
        fields = tuple(
            field for field in ConversationSerializer.Meta.fields
            if field != "messages"
        )
        read_only_fields = tuple(
            field for field in ConversationSerializer.Meta.read_only_fields
            if field != "messages"
        )
