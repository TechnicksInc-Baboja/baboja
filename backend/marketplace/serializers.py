from django.contrib.auth import get_user_model
from rest_framework import serializers

from django.db.models import Avg, Count, Q

from accounts.models import BuyerProfile, Follow, SellerProfile
from .models import (
    BuyerRequest,
    BuyerRequestImage,
    Category,
    CategoryAttribute,
    DemandModerationAction,
    Escrow,
    EscrowAuditLog,
    EscrowStatus,
    Notification,
    Offer,
    OfferAttachment,
    OfferModerationAction,
    Order,
    OrderStatus,
    OrderTimelineEvent,
    ReviewReport,
    SellerReport,
    SellerReview,
    BuyerReview,
)
from .category_attributes import get_effective_category_attributes

User = get_user_model()


class DemandSuggestionSerializer(serializers.ModelSerializer):
    category_name = serializers.CharField(source="category.name", read_only=True)

    class Meta:
        model = BuyerRequest
        fields = ("id", "title", "category_name")


class UserSerializer(serializers.ModelSerializer):
    class Meta:
        model = User
        fields = ("id", "email", "username", "first_name", "last_name", "is_buyer", "is_seller")


class CategorySerializer(serializers.ModelSerializer):
    attributes = serializers.SerializerMethodField()
    parent_name = serializers.CharField(source="parent.name", read_only=True)

    class Meta:
        model = Category
        fields = (
            "id", "name", "slug", "parent", "parent_name", "description",
            "display_order", "icon", "image_url", "is_active", "attributes",
            "created_at", "updated_at",
        )
        read_only_fields = ("id", "created_at", "updated_at")

    def get_attributes(self, obj):
        attributes = get_effective_category_attributes(obj)
        return CategoryAttributeSerializer(attributes, many=True).data

    def validate_parent(self, parent):
        current = parent
        seen = set()
        while current is not None:
            if self.instance and current.pk == self.instance.pk:
                raise serializers.ValidationError("A category cannot be its own ancestor.")
            if current.pk in seen:
                raise serializers.ValidationError("The selected category already belongs to a cycle.")
            seen.add(current.pk)
            current = current.parent
        return parent


class CategoryAttributeSerializer(serializers.ModelSerializer):
    class Meta:
        model = CategoryAttribute
        fields = (
            "id", "category", "name", "key", "data_type", "options", "help_text",
            "is_required", "inherit_to_children", "display_order", "is_active",
            "created_at", "updated_at",
        )
        read_only_fields = ("id", "category", "created_at", "updated_at")

    def validate_options(self, options):
        if not isinstance(options, list) or any(not isinstance(option, str) or not option.strip() for option in options):
            raise serializers.ValidationError("Options must be a list of non-empty strings.")
        normalized = [option.strip() for option in options]
        if len(set(normalized)) != len(normalized):
            raise serializers.ValidationError("Options must be unique.")
        return normalized

    def validate(self, attrs):
        data_type = attrs.get("data_type", self.instance.data_type if self.instance else None)
        options = attrs.get("options", self.instance.options if self.instance else [])
        if data_type in (CategoryAttribute.DataType.SELECT, CategoryAttribute.DataType.MULTISELECT) and not options:
            raise serializers.ValidationError({"options": "Choice attributes must define at least one option."})
        return attrs


class BuyerRequestImageSerializer(serializers.ModelSerializer):
    class Meta:
        model = BuyerRequestImage
        fields = ("id", "buyer_request", "image", "alt_text", "created_at", "updated_at")
        read_only_fields = ("id", "buyer_request", "created_at", "updated_at")

    def to_representation(self, instance):
        data = super().to_representation(instance)
        if instance.image:
            request = self.context.get("request")
            data["image"] = (
                request.build_absolute_uri(instance.image.url)
                if request else instance.image.url
            )
        return data


class BuyerRequestSerializer(serializers.ModelSerializer):
    buyer = serializers.SerializerMethodField()
    buyer_id = serializers.IntegerField(source="buyer.id", read_only=True)
    images = BuyerRequestImageSerializer(many=True, read_only=True)
    category_name = serializers.CharField(source="category.name", read_only=True)
    offer_count = serializers.IntegerField(read_only=True, default=0)
    seller_slots_remaining = serializers.SerializerMethodField()
    has_accepted_offer = serializers.SerializerMethodField()
    has_new_offers = serializers.SerializerMethodField()
    buyer_name = serializers.SerializerMethodField()
    buyer_avatar = serializers.SerializerMethodField()
    buyer_is_following = serializers.SerializerMethodField()
    buyer_can_follow = serializers.SerializerMethodField()

    class Meta:
        model = BuyerRequest
        fields = (
            "id", "buyer", "buyer_id", "buyer_name", "buyer_avatar", "buyer_is_following", "buyer_can_follow", "category", "category_name",
            "title", "description", "budget", "quantity", "location", "urgency",
            "status", "moderation_status", "tags", "images", "offer_count",
            "marketplace_round", "seller_slots_remaining", "has_accepted_offer",
            "has_new_offers", "is_public",
            "total_views", "negotiation_status", "created_at", "updated_at",
            # Structured demand requirements (Phase 3)
            "subcategory", "unit_of_measurement", "currency", "category_attribute_values",
            "delivery_destination", "delivery_deadline",
            "product_specifications", "brand_preferences",
            "customisation_requirements", "min_quality_requirements",
            "allows_partial_fulfilment",
            # AI interpretation state (Phase 3)
            "ai_interpretation", "ai_pending_fields", "ai_last_error",
            "ai_interpreted_at",
        )
        read_only_fields = ("id", "buyer", "buyer_name", "buyer_avatar", "buyer_is_following", "buyer_can_follow", "images", "offer_count", "has_new_offers", "created_at", "updated_at",
                            "moderation_status", "marketplace_round", "seller_slots_remaining", "has_accepted_offer",
                            "ai_interpretation", "ai_pending_fields", "ai_last_error", "ai_interpreted_at")

    def get_buyer(self, obj):
        # The public feed is unauthenticated: showing the buyer's email here
        # let anyone harvest addresses without visiting the profile.
        return self.get_buyer_name(obj)

    def get_buyer_name(self, obj):
        name = f"{obj.buyer.first_name} {obj.buyer.last_name}".strip()
        return name or "Anonymous buyer"

    def get_buyer_avatar(self, obj):
        if obj.buyer.avatar:
            request = self.context.get("request")
            if request:
                return request.build_absolute_uri(obj.buyer.avatar.url)
            return obj.buyer.avatar.url
        return None

    def get_buyer_is_following(self, obj):
        request = self.context.get("request")
        user = getattr(request, "user", None)
        if user is None or not user.is_authenticated:
            return False
        # One query per response: the id set is cached on the request so a
        # feed page costs a single follow lookup, not one per card.
        following_ids = getattr(request, "_following_ids", None)
        if following_ids is None:
            from accounts.models import Follow

            following_ids = set(
                Follow.objects.filter(follower=user).values_list("following_id", flat=True)
            )
            request._following_ids = following_ids
        return obj.buyer_id in following_ids

    def get_buyer_can_follow(self, obj):
        """Whether the signed-in seller may follow this demand's buyer."""
        request = self.context.get("request")
        user = getattr(request, "user", None)
        if user is None or not user.is_authenticated or not user.is_seller:
            return False
        if self.get_buyer_is_following(obj):
            return True
        # One query per response: every demand by the same buyer shares the flag.
        completed_ids = getattr(request, "_completed_buyer_ids", None)
        if completed_ids is None:
            from marketplace.models import Order, OrderStatus

            completed_ids = set(
                Order.objects.filter(
                    seller=user, status=OrderStatus.COMPLETED,
                ).values_list("buyer_id", flat=True)
            )
            request._completed_buyer_ids = completed_ids
        return obj.buyer_id in completed_ids

    def get_seller_slots_remaining(self, obj):
        from .rounds import MAX_SELLERS_PER_ROUND, has_accepted_offer, pending_offer_count

        accepted_count = getattr(obj, "accepted_offer_count", None)
        accepted = (
            obj.status == BuyerRequest.Status.ACCEPTED
            or accepted_count > 0
            if accepted_count is not None
            else has_accepted_offer(obj)
        )
        if obj.status != BuyerRequest.Status.OPEN or accepted:
            return 0
        pending_count = getattr(obj, "current_round_pending_count", None)
        if pending_count is None:
            pending_count = pending_offer_count(obj)
        return max(0, MAX_SELLERS_PER_ROUND - pending_count)

    def get_has_accepted_offer(self, obj):
        from .rounds import has_accepted_offer

        accepted_count = getattr(obj, "accepted_offer_count", None)
        if accepted_count is not None:
            return obj.status == BuyerRequest.Status.ACCEPTED or accepted_count > 0
        return has_accepted_offer(obj)

    def get_has_new_offers(self, obj):
        from django.utils import timezone
        last_viewed = obj.offers_last_viewed_at
        qs = obj.offers.all()
        if last_viewed:
            qs = qs.filter(created_at__gt=last_viewed)
        return qs.exists()

    def validate_subcategory(self, value):
        if not value:
            return value
        category = None
        try:
            category = Category.objects.get(pk=int(self.initial_data.get("category")))
        except (KeyError, TypeError, ValueError, Category.DoesNotExist):
            category = getattr(self.instance, "category", None)
        if category is not None and value.parent_id != category.id:
            raise serializers.ValidationError(
                "Subcategory must belong to the selected main category."
            )
        return value

    def validate_currency(self, value):
        if not value:
            return value or "NGN"
        import re
        if not re.fullmatch(r"[A-Za-z]{3}", value.strip()):
            raise serializers.ValidationError("Currency must be a 3-letter ISO 4217 code.")
        return value.strip().upper()

    def validate_category_attribute_values(self, values):
        if not isinstance(values, dict):
            raise serializers.ValidationError("Category attribute values must be an object.")
        subcategory = self.initial_data.get("subcategory")
        if subcategory is None and self.instance:
            subcategory = self.instance.subcategory_id
        category = subcategory or self.initial_data.get("category")
        if category is None and self.instance:
            category = self.instance.subcategory or self.instance.category
        elif category is not None and not isinstance(category, Category):
            try:
                category = Category.objects.get(pk=category)
            except (Category.DoesNotExist, TypeError, ValueError):
                raise serializers.ValidationError("Select a valid category.")
        if category is None:
            raise serializers.ValidationError("A category is required for category attributes.")

        definitions = {
            attribute.key: attribute
            for attribute in get_effective_category_attributes(category)
        }
        unknown = set(values) - set(definitions)
        if self.instance and category.pk == self.instance.category_id:
            previous_values = self.instance.category_attribute_values or {}
            unknown = {
                key for key in unknown
                if key not in previous_values or values.get(key) != previous_values[key]
            }
        if unknown:
            raise serializers.ValidationError(
                f"Unknown category attribute(s): {', '.join(sorted(unknown))}."
            )
        errors = {}
        for key, attribute in definitions.items():
            value = values.get(key)
            if value in (None, "") or value == []:
                if attribute.is_required:
                    errors[key] = "This field is required."
                continue
            if attribute.data_type == CategoryAttribute.DataType.TEXT and not isinstance(value, str):
                errors[key] = "Enter text."
            elif attribute.data_type == CategoryAttribute.DataType.NUMBER:
                if isinstance(value, bool) or not isinstance(value, (int, float)):
                    errors[key] = "Enter a number."
            elif attribute.data_type == CategoryAttribute.DataType.BOOLEAN and not isinstance(value, bool):
                errors[key] = "Choose yes or no."
            elif attribute.data_type == CategoryAttribute.DataType.SELECT:
                if not isinstance(value, str) or value not in attribute.options:
                    errors[key] = "Choose a listed option."
            elif attribute.data_type == CategoryAttribute.DataType.MULTISELECT:
                if not isinstance(value, list) or any(option not in attribute.options for option in value):
                    errors[key] = "Choose only listed options."
        if errors:
            raise serializers.ValidationError(errors)
        return values

    def validate(self, attrs):
        selected_category = attrs.get(
            "category", self.instance.category if self.instance else None
        )
        selected_subcategory = attrs.get(
            "subcategory", self.instance.subcategory if self.instance else None
        )
        if selected_subcategory and selected_subcategory.parent_id != selected_category.id:
            raise serializers.ValidationError({
                "subcategory": "Subcategory must belong to the selected main category."
            })
        category = selected_subcategory or selected_category
        previous_category = (self.instance.subcategory or self.instance.category) if self.instance else None
        category_changed = (
            self.instance is not None
            and category is not None
            and category.pk != previous_category.pk
        )
        values_were_provided = "category_attribute_values" in attrs
        if not self.instance or category_changed or values_were_provided:
            values = attrs.get("category_attribute_values", {})
            try:
                attrs["category_attribute_values"] = self.validate_category_attribute_values(values)
            except serializers.ValidationError as error:
                raise serializers.ValidationError({"category_attribute_values": error.detail})
        return attrs

    def validate_brand_preferences(self, value):
        if not value:
            return value
        return ", ".join(p.strip() for p in value.split(",") if p.strip())


MAX_OFFER_ATTACHMENT_SIZE = 2 * 1024 * 1024
ALLOWED_OFFER_ATTACHMENT_PREFIXES = (
    "image/",
    "application/pdf",
    "application/msword",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "text/plain",
)


class OfferAttachmentSerializer(serializers.ModelSerializer):
    class Meta:
        model = OfferAttachment
        fields = ("id", "offer", "file", "description", "created_at", "updated_at")
        read_only_fields = ("id", "offer", "created_at", "updated_at")

    def validate_file(self, value):
        if value.size > MAX_OFFER_ATTACHMENT_SIZE:
            raise serializers.ValidationError("Attachment size must not exceed 2MB.")
        content_type = (getattr(value, "content_type", "") or "").lower()
        if not content_type.startswith(ALLOWED_OFFER_ATTACHMENT_PREFIXES):
            raise serializers.ValidationError(
                "Attachment must be a photo, PDF, Word document or text file."
            )
        return value


class OfferSerializer(serializers.ModelSerializer):
    seller = serializers.SerializerMethodField()
    seller_profile = serializers.SerializerMethodField()
    attachments = OfferAttachmentSerializer(many=True, read_only=True)
    order_id = serializers.SerializerMethodField()
    buyer_request_title = serializers.SerializerMethodField()
    buyer_request_image = serializers.SerializerMethodField()
    class Meta:
        model = Offer
        fields = (
            "id", "buyer_request", "procurement_request", "seller", "seller_profile",
            "marketplace_round", "offered_price", "message",
            "delivery_days", "warranty_info", "status", "attachments", "order_id",
            "buyer_request_title", "buyer_request_image",
            "created_at", "updated_at",
        )
        read_only_fields = ("id", "buyer_request", "procurement_request", "seller", "seller_profile", "marketplace_round", "status", "attachments", "created_at", "updated_at")

    def get_seller(self, obj):
        name = f"{obj.seller.first_name} {obj.seller.last_name}".strip()
        return name or "Seller"

    def get_seller_profile(self, obj):
        # Never create profile rows while serializing a GET; sellers without a
        # profile fall back to the same blank defaults SellerProfile would have.
        profile = getattr(obj.seller, "seller_profile", None)
        total = getattr(obj, "seller_review_count", None)
        overall = getattr(obj, "seller_review_avg", None)
        if total is None:
            stats = SellerReview.objects.filter(seller=obj.seller).aggregate(
                total=Count("id"), avg=Avg("rating")
            )
            total, overall = stats["total"], stats["avg"]
        avatar_url = None
        if obj.seller.avatar:
            request = self.context.get("request")
            avatar_url = request.build_absolute_uri(obj.seller.avatar.url) if request else obj.seller.avatar.url
        return {
            "id": obj.seller.id,
            "business_name": profile.business_name if profile else "",
            "first_name": obj.seller.first_name,
            "last_name": obj.seller.last_name,
            "verification_status": profile.verification_status if profile else "unverified",
            "total_reviews": total,
            "overall_rating": round(overall, 2) if overall else None,
            "avatar": avatar_url,
        }

    def get_buyer_request_title(self, obj):
        return obj.buyer_request.title if obj.buyer_request else None

    def get_buyer_request_image(self, obj):
        if obj.buyer_request:
            first = obj.buyer_request.images.first()
            if first and first.image:
                request = self.context.get("request")
                if request:
                    return request.build_absolute_uri(first.image.url)
                return first.image.url
        return None

    def get_order_id(self, obj):
        try:
            return obj.order.id
        except Order.DoesNotExist:
            return None

    def to_internal_value(self, data):
        read_only_errors = {}
        if "status" in data:
            read_only_errors["status"] = "This field is read-only."
        incoming_data = data.copy()
        incoming_data.pop("status", None)
        try:
            validated_data = super().to_internal_value(incoming_data)
        except serializers.ValidationError as exc:
            errors = exc.detail
            errors.update(read_only_errors)
            raise serializers.ValidationError(errors)
        if read_only_errors:
            raise serializers.ValidationError(read_only_errors)
        return validated_data


class EscrowSerializer(serializers.ModelSerializer):
    class Meta:
        model = Escrow
        fields = (
            "id", "order", "amount", "status",
            "buyer_verified_at", "seller_verified_at",
            "verification_pending_at", "funded_at", "locked_at",
            "disputed_at", "under_review_at",
            "released_at", "refunded_at", "settled_at", "cancelled_at",
            "settled_amount_buyer", "settled_amount_seller",
            "created_at", "updated_at",
        )
        read_only_fields = (
            "id", "order", "amount", "status",
            "buyer_verified_at", "seller_verified_at",
            "verification_pending_at", "funded_at", "locked_at",
            "disputed_at", "under_review_at",
            "released_at", "refunded_at", "settled_at", "cancelled_at",
            "settled_amount_buyer", "settled_amount_seller",
            "created_at", "updated_at",
        )


class OrderSerializer(serializers.ModelSerializer):
    buyer = UserSerializer(read_only=True)
    seller = UserSerializer(read_only=True)
    escrow = EscrowSerializer(read_only=True)
    offer = serializers.PrimaryKeyRelatedField(read_only=True)
    buyer_request = serializers.PrimaryKeyRelatedField(read_only=True)
    buyer_request_title = serializers.CharField(
        source="buyer_request.title", read_only=True, allow_null=True,
    )
    delivery_days = serializers.IntegerField(source="offer.delivery_days", read_only=True)
    wallet_balance = serializers.SerializerMethodField()
    has_review = serializers.SerializerMethodField()
    has_buyer_review = serializers.SerializerMethodField()

    class Meta:
        model = Order
        fields = (
            "id", "order_number", "buyer", "seller", "offer", "buyer_request",
            "buyer_request_title", "delivery_days", "status",
            "shipping_address", "notes", "escrow", "wallet_balance",
            "has_review", "has_buyer_review", "created_at", "updated_at",
        )
        read_only_fields = ("id", "order_number", "buyer", "seller", "offer", "buyer_request", "buyer_request_title", "delivery_days", "status", "escrow", "wallet_balance", "has_review", "has_buyer_review", "created_at", "updated_at")

    def get_wallet_balance(self, obj):
        request = self.context.get("request")
        if request and request.user.is_authenticated:
            try:
                from transactions.models import Wallet
                return str(request.user.wallet.balance)
            except Wallet.DoesNotExist:
                return "0.00"
        return None

    # Reverse OneToOne relations: `hasattr` is False when the row is missing,
    # so callers can hide "write a review" once a review already exists.
    def get_has_review(self, obj):
        return hasattr(obj, "review")

    def get_has_buyer_review(self, obj):
        return hasattr(obj, "buyer_review")


class OrderWriteSerializer(serializers.ModelSerializer):
    class Meta:
        model = Order
        fields = ("shipping_address", "notes")


class SellerReportSerializer(serializers.ModelSerializer):
    class Meta:
        model = SellerReport
        fields = ("id", "reporter", "seller", "offer", "reason", "description", "resolved", "created_at")
        read_only_fields = ("id", "reporter", "seller", "offer", "resolved", "created_at")


class NotificationSerializer(serializers.ModelSerializer):
    class Meta:
        model = Notification
        fields = ("id", "recipient", "type", "title", "message", "reference_id", "is_read", "created_at")
        read_only_fields = ("id", "recipient", "type", "title", "message", "reference_id", "created_at")


class PushSubscriptionSerializer(serializers.Serializer):
    endpoint = serializers.URLField(max_length=500)
    p256dh_key = serializers.CharField()
    auth_key = serializers.CharField()


class SellerPublicProfileSerializer(serializers.ModelSerializer):
    first_name = serializers.CharField(source="user.first_name", read_only=True)
    last_name = serializers.CharField(source="user.last_name", read_only=True)
    avatar = serializers.SerializerMethodField()
    date_joined = serializers.DateTimeField(source="user.date_joined", read_only=True)
    is_verified = serializers.BooleanField(source="user.is_verified", read_only=True)
    total_reviews = serializers.SerializerMethodField()
    overall_rating = serializers.SerializerMethodField()
    honesty_score = serializers.SerializerMethodField()
    transparency_score = serializers.SerializerMethodField()
    reliability_score = serializers.SerializerMethodField()
    total_completed_orders = serializers.SerializerMethodField()
    total_successful_escrows = serializers.SerializerMethodField()
    total_disputes = serializers.SerializerMethodField()
    total_disputes_lost = serializers.SerializerMethodField()
    positive_review_pct = serializers.SerializerMethodField()
    escrow_success_rate = serializers.SerializerMethodField()
    dispute_rate = serializers.SerializerMethodField()
    response_rate = serializers.SerializerMethodField()
    avg_response_time = serializers.SerializerMethodField()
    trust_score = serializers.SerializerMethodField()
    follower_count = serializers.SerializerMethodField()

    # Supplier intelligence (Phase 2) — additive public read fields.
    specialization_names = serializers.SerializerMethodField()
    secondary_category_names = serializers.SerializerMethodField()
    availability = serializers.CharField(read_only=True)
    category_capacities = serializers.SerializerMethodField()

    class Meta:
        model = SellerProfile
        fields = (
            "id", "first_name", "last_name", "avatar",
            "business_name", "business_description", "verification_status",
            "is_verified", "date_joined",
            "total_reviews", "overall_rating",
            "honesty_score", "transparency_score", "reliability_score",
            "trust_score",
            "total_completed_orders", "total_successful_escrows",
            "total_disputes", "total_disputes_lost",
            "positive_review_pct", "escrow_success_rate", "dispute_rate",
            "response_rate", "avg_response_time", "follower_count",
            # Supplier intelligence (Phase 2)
            "specialization_names", "secondary_category_names",
            "product_specializations", "service_specializations",
            "customisation_options", "brands_supplied",
            "location", "delivery_coverage", "operating_state", "operating_city",
            "service_area", "states_served", "cities_served",
            "supports_nationwide", "max_concurrent_orders",
            "availability", "category_capacities",
        )

    def _split_csv(self, value):
        return [p.strip() for p in (value or "").split(",") if p.strip()]

    def get_specialization_names(self, obj):
        return [
            {"id": c.id, "name": c.name}
            for c in obj.specializations.all().only("id", "name")
            .order_by("name")
        ]

    def get_secondary_category_names(self, obj):
        return [
            {"id": c.id, "name": c.name}
            for c in obj.secondary_categories.all().only("id", "name")
            .order_by("name")
        ]

    def get_category_capacities(self, obj):
        return [
            {
                "category_id": row.category_id,
                "category_name": row.category.name if row.category else None,
                "max_supply_qty": row.max_supply_qty,
                "min_order_qty": row.min_order_qty,
                "available_qty": row.available_qty,
                "supports_partial_fulfilment": row.supports_partial_fulfilment,
                "estimated_fulfilment_days": row.estimated_fulfilment_days,
            }
            for row in obj.category_capacities.select_related("category")
            .only("category_id", "max_supply_qty", "min_order_qty",
                  "available_qty", "supports_partial_fulfilment",
                  "estimated_fulfilment_days")
            .order_by("category__name")
        ]

    def get_avatar(self, obj):
        request = self.context.get("request")
        if obj.user.avatar:
            if request:
                return request.build_absolute_uri(obj.user.avatar.url)
            return obj.user.avatar.url
        return None

    def get_total_reviews(self, obj):
        return SellerReview.objects.filter(seller=obj.user).count()

    def get_follower_count(self, obj):
        # Buyers follow a seller only after the seller follows them, so this is
        # the count of buyers following back.
        return obj.user.followers.filter(follower__is_buyer=True).count()

    def get_overall_rating(self, obj):
        agg = SellerReview.objects.filter(seller=obj.user).aggregate(avg=Avg("rating"))
        return round(agg["avg"], 2) if agg["avg"] else None

    def get_honesty_score(self, obj):
        agg = SellerReview.objects.filter(seller=obj.user).aggregate(avg=Avg("honesty_rating"))
        return round(agg["avg"], 2) if agg["avg"] else None

    def get_transparency_score(self, obj):
        agg = SellerReview.objects.filter(seller=obj.user).aggregate(avg=Avg("transparency_rating"))
        return round(agg["avg"], 2) if agg["avg"] else None

    def get_reliability_score(self, obj):
        completed = Order.objects.filter(seller=obj.user, status=OrderStatus.COMPLETED).count()
        released = Escrow.objects.filter(
            order__seller=obj.user,
            status__in=(EscrowStatus.RELEASED, EscrowStatus.SETTLED),
        ).count()
        disputed = Escrow.objects.filter(order__seller=obj.user, status=EscrowStatus.DISPUTED).count()
        total = completed or 1
        score = ((released / total) * 5) * (1 - (disputed / max(total, 1)) * 0.5)
        return round(min(score, 5.0), 2)

    def get_total_completed_orders(self, obj):
        return Order.objects.filter(seller=obj.user, status=OrderStatus.COMPLETED).count()

    def get_total_successful_escrows(self, obj):
        return Escrow.objects.filter(
            order__seller=obj.user,
            status__in=(EscrowStatus.RELEASED, EscrowStatus.SETTLED),
        ).count()

    def get_total_disputes(self, obj):
        return Escrow.objects.filter(order__seller=obj.user, status=EscrowStatus.DISPUTED).count()

    def get_total_disputes_lost(self, obj):
        return Escrow.objects.filter(
            order__seller=obj.user,
            status=EscrowStatus.REFUNDED,
        ).count()

    def get_positive_review_pct(self, obj):
        total = SellerReview.objects.filter(seller=obj.user).count()
        if total == 0:
            return None
        positive = SellerReview.objects.filter(seller=obj.user, rating__gte=4).count()
        return round((positive / total) * 100, 1)

    def get_escrow_success_rate(self, obj):
        total = Escrow.objects.filter(order__seller=obj.user).count()
        if total == 0:
            return None
        released = Escrow.objects.filter(
            order__seller=obj.user,
            status__in=(EscrowStatus.RELEASED, EscrowStatus.SETTLED),
        ).count()
        return round((released / total) * 100, 1)

    def get_dispute_rate(self, obj):
        total = Escrow.objects.filter(order__seller=obj.user).count()
        if total == 0:
            return None
        disputed = Escrow.objects.filter(order__seller=obj.user, status=EscrowStatus.DISPUTED).count()
        return round((disputed / total) * 100, 1)

    def get_response_rate(self, obj):
        from messaging.models import Conversation
        total = Conversation.objects.filter(seller=obj.user).count()
        if total == 0:
            return None
        responded = Conversation.objects.filter(seller=obj.user, messages__isnull=False).distinct().count()
        return round((responded / total) * 100, 1)

    def get_avg_response_time(self, obj):
        from django.db.models import Min
        from messaging.models import Conversation, Message
        conversations = Conversation.objects.filter(seller=obj.user)
        total_time = 0
        count = 0
        for conv in conversations:
            first_buyer_msg = Message.objects.filter(
                conversation=conv,
                sender=conv.buyer,
            ).order_by("created_at").first()
            if not first_buyer_msg:
                continue
            first_seller_msg = Message.objects.filter(
                conversation=conv,
                sender=conv.seller,
                created_at__gt=first_buyer_msg.created_at,
            ).order_by("created_at").first()
            if first_seller_msg:
                diff = (first_seller_msg.created_at - first_buyer_msg.created_at).total_seconds()
                total_time += diff
                count += 1
        if count == 0:
            return None
        avg_seconds = total_time / count
        hours = int(avg_seconds // 3600)
        minutes = int((avg_seconds % 3600) // 60)
        if hours > 48:
            return f"{hours // 24}d {hours % 24}h"
        if hours > 0:
            return f"{hours}h {minutes}m"
        return f"{minutes}m"

    def get_trust_score(self, obj):
        try:
            from apps.matching_engine.models import SellerTrustScore
            score = SellerTrustScore.objects.get(seller_id=obj.user.id)
            return float(score.trust_score)
        except Exception:
            pass
        try:
            from trust.models import TrustScore
            score = TrustScore.objects.get(user=obj.user)
            return float(score.score)
        except Exception:
            return None


class SellerReviewSerializer(serializers.ModelSerializer):
    buyer_name = serializers.SerializerMethodField()
    order_number = serializers.CharField(source="order.order_number", read_only=True)
    created_at = serializers.DateTimeField(read_only=True)

    class Meta:
        model = SellerReview
        fields = (
            "id", "buyer_name", "order", "order_number",
            "rating", "honesty_rating", "transparency_rating",
            "communication_rating", "delivery_rating", "value_rating",
            "title", "comment", "created_at",
        )
        read_only_fields = ("id", "buyer_name", "order_number", "created_at")

    def get_buyer_name(self, obj):
        # Reviews are public: never expose the buyer's email address.
        name = f"{obj.buyer.first_name} {obj.buyer.last_name}".strip()
        return name or "Anonymous buyer"

    def validate(self, attrs):
        request = self.context.get("request")
        order = attrs.get("order")

        if request and order:
            if order.buyer != request.user:
                raise serializers.ValidationError("You can only review your own orders.")
            if order.status != OrderStatus.COMPLETED:
                raise serializers.ValidationError("Can only review completed orders.")
            try:
                escrow = order.escrow
                # An order only reaches COMPLETED when the seller confirms the
                # release, which moves the escrow to SETTLED. Accept RELEASED
                # as well so completed orders created before that confirmation
                # step can still be reviewed.
                if escrow.status not in (EscrowStatus.RELEASED, EscrowStatus.SETTLED):
                    raise serializers.ValidationError("Escrow must be released or settled before reviewing.")
            except Escrow.DoesNotExist:
                raise serializers.ValidationError("No escrow found for this order.")

        return attrs


class SellerReviewListSerializer(serializers.ModelSerializer):
    """Lightweight serializer for listing reviews (no order detail)."""
    buyer_name = serializers.SerializerMethodField()
    created_at = serializers.DateTimeField(read_only=True)

    class Meta:
        model = SellerReview
        fields = (
            "id", "buyer_name",
            "rating", "honesty_rating", "transparency_rating",
            "communication_rating", "delivery_rating", "value_rating",
            "title", "comment", "created_at",
        )
        read_only_fields = fields

    def get_buyer_name(self, obj):
        # Public endpoint: fall back to a label instead of the buyer's email.
        name = f"{obj.buyer.first_name} {obj.buyer.last_name}".strip()
        return name or "Anonymous buyer"


class BuyerReviewSerializer(serializers.ModelSerializer):
    seller_name = serializers.SerializerMethodField()
    order_number = serializers.CharField(source="order.order_number", read_only=True)
    created_at = serializers.DateTimeField(read_only=True)

    class Meta:
        model = BuyerReview
        fields = (
            "id", "seller_name", "order", "order_number",
            "rating", "honesty_rating", "transparency_rating",
            "communication_rating", "delivery_rating", "value_rating",
            "title", "comment", "created_at",
        )
        read_only_fields = ("id", "seller_name", "order_number", "created_at")

    def get_seller_name(self, obj):
        name = f"{obj.seller.first_name} {obj.seller.last_name}".strip()
        return name or "Verified seller"

    def validate(self, attrs):
        request = self.context.get("request")
        order = attrs.get("order")
        if request and order:
            if order.seller != request.user:
                raise serializers.ValidationError("You can only review your own orders.")
            if order.status != OrderStatus.COMPLETED:
                raise serializers.ValidationError("Can only review completed orders.")
            try:
                escrow = order.escrow
                if escrow.status != EscrowStatus.SETTLED:
                    raise serializers.ValidationError("Escrow must be settled before reviewing.")
            except Escrow.DoesNotExist:
                raise serializers.ValidationError("No escrow found for this order.")
        return attrs


class BuyerReviewListSerializer(serializers.ModelSerializer):
    seller_name = serializers.SerializerMethodField()
    created_at = serializers.DateTimeField(read_only=True)

    class Meta:
        model = BuyerReview
        fields = (
            "id", "seller_name",
            "rating", "honesty_rating", "transparency_rating",
            "communication_rating", "delivery_rating", "value_rating",
            "title", "comment", "created_at",
        )
        read_only_fields = fields

    def get_seller_name(self, obj):
        name = f"{obj.seller.first_name} {obj.seller.last_name}".strip()
        return name or "Verified seller"


class BuyerPublicProfileSerializer(serializers.ModelSerializer):
    first_name = serializers.CharField(source="user.first_name", read_only=True)
    last_name = serializers.CharField(source="user.last_name", read_only=True)
    avatar = serializers.SerializerMethodField()
    date_joined = serializers.DateTimeField(source="user.date_joined", read_only=True)
    is_verified = serializers.BooleanField(source="user.is_verified", read_only=True)
    total_reviews = serializers.SerializerMethodField()
    overall_rating = serializers.SerializerMethodField()
    honesty_score = serializers.SerializerMethodField()
    transparency_score = serializers.SerializerMethodField()
    reliability_score = serializers.SerializerMethodField()
    total_orders_placed = serializers.SerializerMethodField()
    total_completed_orders = serializers.SerializerMethodField()
    positive_review_pct = serializers.SerializerMethodField()
    follower_count = serializers.SerializerMethodField()
    seller_is_following = serializers.SerializerMethodField()
    seller_can_follow = serializers.SerializerMethodField()

    class Meta:
        model = BuyerProfile
        fields = (
            "id", "first_name", "last_name", "avatar",
            "bio", "is_verified", "date_joined",
            "total_reviews", "overall_rating",
            "honesty_score", "transparency_score", "reliability_score",
            "total_orders_placed", "total_completed_orders",
            "positive_review_pct", "follower_count",
            "seller_is_following", "seller_can_follow",
        )

    def get_avatar(self, obj):
        request = self.context.get("request")
        if obj.user.avatar:
            if request:
                return request.build_absolute_uri(obj.user.avatar.url)
            return obj.user.avatar.url
        return None

    def get_total_reviews(self, obj):
        return BuyerReview.objects.filter(buyer=obj.user).count()

    def get_overall_rating(self, obj):
        agg = BuyerReview.objects.filter(buyer=obj.user).aggregate(avg=Avg("rating"))
        return round(agg["avg"], 2) if agg["avg"] else None

    def get_honesty_score(self, obj):
        agg = BuyerReview.objects.filter(buyer=obj.user).aggregate(avg=Avg("honesty_rating"))
        return round(agg["avg"], 2) if agg["avg"] else None

    def get_transparency_score(self, obj):
        agg = BuyerReview.objects.filter(buyer=obj.user).aggregate(avg=Avg("transparency_rating"))
        return round(agg["avg"], 2) if agg["avg"] else None

    def get_reliability_score(self, obj):
        completed = Order.objects.filter(buyer=obj.user, status=OrderStatus.COMPLETED).count()
        disputed = Escrow.objects.filter(order__buyer=obj.user, status=EscrowStatus.DISPUTED).count()
        total = completed or 1
        score = ((completed / total) * 5) * (1 - (disputed / max(total, 1)) * 0.5)
        return round(min(score, 5.0), 2)

    def get_total_orders_placed(self, obj):
        return Order.objects.filter(buyer=obj.user).count()

    def get_total_completed_orders(self, obj):
        return Order.objects.filter(buyer=obj.user, status=OrderStatus.COMPLETED).count()

    def get_positive_review_pct(self, obj):
        total = BuyerReview.objects.filter(buyer=obj.user).count()
        if total == 0:
            return None
        positive = BuyerReview.objects.filter(buyer=obj.user, rating__gte=4).count()
        return round((positive / total) * 100, 1)

    def get_follower_count(self, obj):
        # Only sellers can follow buyers, so this is the seller-follower count.
        return obj.user.followers.filter(follower__is_seller=True).count()

    def get_seller_is_following(self, obj):
        request = self.context.get("request")
        seller = getattr(request, "user", None)
        return bool(
            seller
            and seller.is_authenticated
            and seller.is_seller
            and Follow.objects.filter(follower=seller, following=obj.user).exists()
        )

    def get_seller_can_follow(self, obj):
        request = self.context.get("request")
        seller = getattr(request, "user", None)
        if not seller or not seller.is_authenticated or not seller.is_seller:
            return False
        return Order.objects.filter(
            seller=seller,
            buyer=obj.user,
            status=OrderStatus.COMPLETED,
        ).exists()


class ReviewReportSerializer(serializers.ModelSerializer):
    class Meta:
        model = ReviewReport
        fields = ("id", "review", "reason", "description", "resolved", "created_at")
        read_only_fields = ("id", "review", "reporter", "resolved", "created_at")


class EscrowAuditLogSerializer(serializers.ModelSerializer):
    performed_by_email = serializers.EmailField(source="performed_by.email", read_only=True, allow_null=True)

    class Meta:
        model = EscrowAuditLog
        fields = ("id", "escrow", "action", "from_status", "to_status", "performed_by", "performed_by_email", "details", "created_at")
        read_only_fields = fields


class AdminEscrowListSerializer(serializers.ModelSerializer):
    order_number = serializers.CharField(source="order.order_number", read_only=True)
    buyer_id = serializers.IntegerField(source="order.buyer.id", read_only=True)
    buyer_email = serializers.EmailField(source="order.buyer.email", read_only=True)
    buyer_name = serializers.SerializerMethodField()
    seller_id = serializers.IntegerField(source="order.seller.id", read_only=True)
    seller_email = serializers.EmailField(source="order.seller.email", read_only=True)
    seller_name = serializers.SerializerMethodField()
    last_activity = serializers.SerializerMethodField()

    class Meta:
        model = Escrow
        fields = (
            "id", "order", "order_number", "amount", "status",
            "buyer_id", "buyer_email", "buyer_name",
            "seller_id", "seller_email", "seller_name",
            "last_activity", "created_at", "updated_at",
        )
        read_only_fields = fields

    def get_buyer_name(self, obj):
        name = f"{obj.order.buyer.first_name} {obj.order.buyer.last_name}".strip()
        return name or obj.order.buyer.email

    def get_seller_name(self, obj):
        name = f"{obj.order.seller.first_name} {obj.order.seller.last_name}".strip()
        return name or obj.order.seller.email

    def get_last_activity(self, obj):
        return obj.updated_at or obj.created_at


class AdminEscrowDetailSerializer(serializers.ModelSerializer):
    order_number = serializers.CharField(source="order.order_number", read_only=True)
    order_status = serializers.CharField(source="order.status", read_only=True)

    buyer_id = serializers.IntegerField(source="order.buyer.id", read_only=True)
    buyer_email = serializers.EmailField(source="order.buyer.email", read_only=True)
    buyer_name = serializers.SerializerMethodField()
    buyer_avatar = serializers.SerializerMethodField()
    buyer_joined = serializers.DateTimeField(source="order.buyer.date_joined", read_only=True)
    buyer_wallet_balance = serializers.SerializerMethodField()

    seller_id = serializers.IntegerField(source="order.seller.id", read_only=True)
    seller_email = serializers.EmailField(source="order.seller.email", read_only=True)
    seller_name = serializers.SerializerMethodField()
    seller_avatar = serializers.SerializerMethodField()
    seller_joined = serializers.DateTimeField(source="order.seller.date_joined", read_only=True)
    seller_business_name = serializers.SerializerMethodField()
    seller_verification_status = serializers.SerializerMethodField()
    seller_wallet_balance = serializers.SerializerMethodField()

    offer_id = serializers.IntegerField(source="order.offer.id", read_only=True)
    offer_price = serializers.DecimalField(source="order.offer.offered_price", max_digits=12, decimal_places=2, read_only=True)
    offer_status = serializers.CharField(source="order.offer.status", read_only=True)
    offer_created = serializers.DateTimeField(source="order.offer.created_at", read_only=True)

    buyer_request_id = serializers.IntegerField(source="order.buyer_request.id", read_only=True)
    buyer_request_title = serializers.CharField(source="order.buyer_request.title", read_only=True)
    buyer_request_budget = serializers.DecimalField(source="order.buyer_request.budget", max_digits=12, decimal_places=2, read_only=True)
    buyer_request_status = serializers.CharField(source="order.buyer_request.status", read_only=True)

    audit_logs = EscrowAuditLogSerializer(many=True, read_only=True)
    ledger = serializers.SerializerMethodField()
    transactions = serializers.SerializerMethodField()

    class Meta:
        model = Escrow
        fields = (
            "id", "order", "order_number", "order_status", "amount", "status",
            "buyer_id", "buyer_email", "buyer_name", "buyer_avatar", "buyer_joined", "buyer_wallet_balance",
            "seller_id", "seller_email", "seller_name", "seller_avatar", "seller_joined",
            "seller_business_name", "seller_verification_status", "seller_wallet_balance",
            "offer_id", "offer_price", "offer_status", "offer_created",
            "buyer_request_id", "buyer_request_title", "buyer_request_budget", "buyer_request_status",
            "buyer_verified_at", "seller_verified_at",
            "verification_pending_at", "funded_at", "locked_at",
            "disputed_at", "under_review_at",
            "released_at", "refunded_at", "settled_at", "cancelled_at",
            "settled_amount_buyer", "settled_amount_seller",
            "audit_logs", "ledger", "transactions",
            "created_at", "updated_at",
        )
        read_only_fields = fields

    def get_buyer_name(self, obj):
        name = f"{obj.order.buyer.first_name} {obj.order.buyer.last_name}".strip()
        return name or obj.order.buyer.email

    def get_buyer_avatar(self, obj):
        request = self.context.get("request")
        if obj.order.buyer.avatar:
            if request:
                return request.build_absolute_uri(obj.order.buyer.avatar.url)
            return obj.order.buyer.avatar.url
        return None

    def get_buyer_wallet_balance(self, obj):
        try:
            wallet = obj.order.buyer.wallet
            return str(wallet.balance)
        except:
            return "0.00"

    def get_seller_name(self, obj):
        name = f"{obj.order.seller.first_name} {obj.order.seller.last_name}".strip()
        return name or obj.order.seller.email

    def get_seller_avatar(self, obj):
        request = self.context.get("request")
        if obj.order.seller.avatar:
            if request:
                return request.build_absolute_uri(obj.order.seller.avatar.url)
            return obj.order.seller.avatar.url
        return None

    def get_seller_business_name(self, obj):
        try:
            return obj.order.seller.seller_profile.business_name
        except:
            return None

    def get_seller_verification_status(self, obj):
        try:
            return obj.order.seller.seller_profile.verification_status
        except:
            return None

    def get_seller_wallet_balance(self, obj):
        try:
            wallet = obj.order.seller.wallet
            return str(wallet.balance)
        except:
            return "0.00"

    def get_ledger(self, obj):
        from transactions.serializers import EscrowLedgerSerializer
        ledger_qs = obj.ledger.all().order_by("-created_at")[:50]
        return EscrowLedgerSerializer(ledger_qs, many=True).data

    def get_transactions(self, obj):
        from transactions.models import Transaction

        from .escrow import get_platform_wallet

        wallets = [
            getattr(obj.order.buyer, "wallet", None),
            getattr(obj.order.seller, "wallet", None),
            get_platform_wallet(),
        ]
        txns = Transaction.objects.none()
        for wallet in wallets:
            if wallet:
                txns = txns | wallet.transactions.filter(reference=obj.order.order_number)
        txns = txns.order_by("-created_at")[:50]
        from transactions.serializers import TransactionSerializer
        return TransactionSerializer(txns, many=True).data


class AdminEscrowActionSerializer(serializers.Serializer):
    reason = serializers.CharField(min_length=10)
    note = serializers.CharField(required=False, allow_blank=True)


class AdminDemandListSerializer(serializers.ModelSerializer):
    buyer_id = serializers.IntegerField(source="buyer.id", read_only=True)
    buyer_email = serializers.EmailField(source="buyer.email", read_only=True)
    buyer_name = serializers.SerializerMethodField()
    buyer_avatar = serializers.SerializerMethodField()
    category_name = serializers.CharField(source="category.name", read_only=True)

    class Meta:
        model = BuyerRequest
        fields = (
            "id", "title", "budget", "quantity", "status", "moderation_status",
            "buyer_id", "buyer_email", "buyer_name", "buyer_avatar",
            "category", "category_name", "is_public", "total_views",
            "created_at", "updated_at",
        )
        read_only_fields = fields

    def get_buyer_name(self, obj):
        name = f"{obj.buyer.first_name} {obj.buyer.last_name}".strip()
        return name or obj.buyer.email

    def get_buyer_avatar(self, obj):
        request = self.context.get("request")
        if obj.buyer.avatar:
            if request:
                return request.build_absolute_uri(obj.buyer.avatar.url)
            return obj.buyer.avatar.url
        return None


class DemandModerationActionSerializer(serializers.ModelSerializer):
    performed_by_email = serializers.EmailField(source="performed_by.email", read_only=True, allow_null=True)

    class Meta:
        model = DemandModerationAction
        fields = ("id", "action", "from_status", "to_status", "note", "performed_by", "performed_by_email", "created_at")
        read_only_fields = fields


class AdminDemandDetailSerializer(serializers.ModelSerializer):
    buyer_id = serializers.IntegerField(source="buyer.id", read_only=True)
    buyer_email = serializers.EmailField(source="buyer.email", read_only=True)
    buyer_name = serializers.SerializerMethodField()
    buyer_avatar = serializers.SerializerMethodField()
    buyer_joined = serializers.DateTimeField(source="buyer.date_joined", read_only=True)
    category_name = serializers.CharField(source="category.name", read_only=True)
    moderation_actions = DemandModerationActionSerializer(many=True, read_only=True)
    reviewed_by_email = serializers.EmailField(source="reviewed_by.email", read_only=True, allow_null=True)
    images = serializers.SerializerMethodField()
    offers_count = serializers.SerializerMethodField()

    class Meta:
        model = BuyerRequest
        fields = (
            "id", "title", "description", "budget", "quantity", "location", "urgency",
            "status", "moderation_status", "is_public", "total_views",
            "negotiation_status", "tags",
            "buyer_id", "buyer_email", "buyer_name", "buyer_avatar", "buyer_joined",
            "category", "category_name",
            "reviewed_by", "reviewed_by_email", "reviewed_at", "moderation_note",
            "moderation_actions", "images", "offers_count",
            "created_at", "updated_at",
        )
        read_only_fields = fields

    def get_buyer_name(self, obj):
        name = f"{obj.buyer.first_name} {obj.buyer.last_name}".strip()
        return name or obj.buyer.email

    def get_buyer_avatar(self, obj):
        request = self.context.get("request")
        if obj.buyer.avatar:
            if request:
                return request.build_absolute_uri(obj.buyer.avatar.url)
            return obj.buyer.avatar.url
        return None

    def get_images(self, obj):
        from .serializers import BuyerRequestImageSerializer
        return BuyerRequestImageSerializer(obj.images.all(), many=True, context=self.context).data

    def get_offers_count(self, obj):
        return obj.offers.count()


class AdminDemandActionSerializer(serializers.Serializer):
    note = serializers.CharField(min_length=10)


class BulkModerationSerializer(serializers.Serializer):
    demand_ids = serializers.ListField(child=serializers.IntegerField())
    action = serializers.ChoiceField(choices=[
        "approve", "reject", "request_revision", "flag", "hide",
    ])
    note = serializers.CharField(required=False, default="")


class AdminOfferListSerializer(serializers.ModelSerializer):
    seller_id = serializers.IntegerField(source="seller.id", read_only=True)
    seller_email = serializers.EmailField(source="seller.email", read_only=True)
    seller_name = serializers.SerializerMethodField()
    seller_avatar = serializers.SerializerMethodField()
    buyer_request_id = serializers.IntegerField(source="buyer_request.id", read_only=True, allow_null=True)
    buyer_request_title = serializers.CharField(source="buyer_request.title", read_only=True, allow_null=True)

    class Meta:
        model = Offer
        fields = (
            "id", "offered_price", "delivery_days", "status", "moderation_status",
            "seller_id", "seller_email", "seller_name", "seller_avatar",
            "buyer_request_id", "buyer_request_title",
            "created_at", "updated_at",
        )
        read_only_fields = fields

    def get_seller_name(self, obj):
        name = f"{obj.seller.first_name} {obj.seller.last_name}".strip()
        return name or obj.seller.email

    def get_seller_avatar(self, obj):
        request = self.context.get("request")
        if obj.seller.avatar:
            if request:
                return request.build_absolute_uri(obj.seller.avatar.url)
            return obj.seller.avatar.url
        return None


class OfferModerationActionSerializer(serializers.ModelSerializer):
    performed_by_email = serializers.EmailField(source="performed_by.email", read_only=True, allow_null=True)

    class Meta:
        model = OfferModerationAction
        fields = ("id", "action", "from_status", "to_status", "note", "performed_by", "performed_by_email", "created_at")
        read_only_fields = fields


class AdminOfferDetailSerializer(serializers.ModelSerializer):
    seller_id = serializers.IntegerField(source="seller.id", read_only=True)
    seller_email = serializers.EmailField(source="seller.email", read_only=True)
    seller_name = serializers.SerializerMethodField()
    seller_avatar = serializers.SerializerMethodField()
    seller_joined = serializers.DateTimeField(source="seller.date_joined", read_only=True)
    seller_business_name = serializers.SerializerMethodField()
    seller_verification_status = serializers.SerializerMethodField()
    seller_overall_rating = serializers.SerializerMethodField()
    seller_total_reviews = serializers.SerializerMethodField()

    buyer_request_id = serializers.IntegerField(source="buyer_request.id", read_only=True, allow_null=True)
    buyer_request_title = serializers.CharField(source="buyer_request.title", read_only=True, allow_null=True)
    buyer_request_description = serializers.CharField(source="buyer_request.description", read_only=True, allow_null=True)
    buyer_request_budget = serializers.DecimalField(source="buyer_request.budget", max_digits=12, decimal_places=2, read_only=True, allow_null=True)
    buyer_request_status = serializers.CharField(source="buyer_request.status", read_only=True, allow_null=True)

    moderation_actions = OfferModerationActionSerializer(many=True, read_only=True)
    reviewed_by_email = serializers.EmailField(source="reviewed_by.email", read_only=True, allow_null=True)

    class Meta:
        model = Offer
        fields = (
            "id", "offered_price", "message", "delivery_days", "warranty_info", "status",
            "moderation_status", "moderation_note",
            "seller_id", "seller_email", "seller_name", "seller_avatar", "seller_joined",
            "seller_business_name", "seller_verification_status",
            "seller_overall_rating", "seller_total_reviews",
            "buyer_request_id", "buyer_request_title", "buyer_request_description",
            "buyer_request_budget", "buyer_request_status",
            "reviewed_by", "reviewed_by_email", "reviewed_at",
            "moderation_actions",
            "created_at", "updated_at",
        )
        read_only_fields = fields

    def get_seller_name(self, obj):
        name = f"{obj.seller.first_name} {obj.seller.last_name}".strip()
        return name or obj.seller.email

    def get_seller_avatar(self, obj):
        request = self.context.get("request")
        if obj.seller.avatar:
            if request:
                return request.build_absolute_uri(obj.seller.avatar.url)
            return obj.seller.avatar.url
        return None

    def get_seller_business_name(self, obj):
        try:
            return obj.seller.seller_profile.business_name
        except:
            return None

    def get_seller_verification_status(self, obj):
        try:
            return obj.seller.seller_profile.verification_status
        except:
            return None

    def get_seller_overall_rating(self, obj):
        reviews = SellerReview.objects.filter(seller=obj.seller)
        agg = reviews.aggregate(avg=Avg("rating"))
        return round(agg["avg"], 2) if agg["avg"] else None

    def get_seller_total_reviews(self, obj):
        return SellerReview.objects.filter(seller=obj.seller).count()


class AdminOfferActionSerializer(serializers.Serializer):
    note = serializers.CharField(min_length=10)


class BulkOfferModerationSerializer(serializers.Serializer):
    offer_ids = serializers.ListField(child=serializers.IntegerField())
    action = serializers.ChoiceField(choices=[
        "approve", "reject", "flag", "escalate",
    ])
    note = serializers.CharField(required=False, default="")


class OrderTimelineEventSerializer(serializers.ModelSerializer):
    event_label = serializers.CharField(source="get_event_type_display", read_only=True)
    triggered_by_name = serializers.SerializerMethodField()

    class Meta:
        model = OrderTimelineEvent
        fields = ("id", "event_type", "event_label", "description", "triggered_by", "triggered_by_name", "metadata", "created_at")
        read_only_fields = fields

    def get_triggered_by_name(self, obj):
        if not obj.triggered_by:
            return None
        name = f"{obj.triggered_by.first_name} {obj.triggered_by.last_name}".strip()
        return name or obj.triggered_by.email


class AdminOrderListSerializer(serializers.ModelSerializer):
    buyer_id = serializers.IntegerField(source="buyer.id", read_only=True)
    buyer_email = serializers.EmailField(source="buyer.email", read_only=True)
    buyer_name = serializers.SerializerMethodField()
    seller_id = serializers.IntegerField(source="seller.id", read_only=True)
    seller_email = serializers.EmailField(source="seller.email", read_only=True)
    seller_name = serializers.SerializerMethodField()
    demand_title = serializers.CharField(source="buyer_request.title", read_only=True)
    offer_price = serializers.DecimalField(source="offer.offered_price", max_digits=12, decimal_places=2, read_only=True)
    escrow_status = serializers.SerializerMethodField()
    payment_status = serializers.SerializerMethodField()

    class Meta:
        model = Order
        fields = (
            "id", "order_number", "status",
            "buyer_id", "buyer_email", "buyer_name",
            "seller_id", "seller_email", "seller_name",
            "demand_title", "offer_price",
            "total_amount", "escrow_status", "payment_status",
            "tracking_number", "carrier",
            "shipping_address",
            "created_at", "updated_at",
        )
        read_only_fields = fields

    def get_buyer_name(self, obj):
        name = f"{obj.buyer.first_name} {obj.buyer.last_name}".strip()
        return name or obj.buyer.email

    def get_seller_name(self, obj):
        name = f"{obj.seller.first_name} {obj.seller.last_name}".strip()
        return name or obj.seller.email

    def get_escrow_status(self, obj):
        try:
            return obj.escrow.status
        except:
            return None

    def get_payment_status(self, obj):
        try:
            escrow = obj.escrow
            if escrow.status in ("released", "settled"):
                return "paid"
            if escrow.status in ("funded", "locked"):
                return "funded"
            if escrow.status == "refunded":
                return "refunded"
            return "pending"
        except:
            return "pending"


class AdminOrderDetailSerializer(serializers.ModelSerializer):
    # Buyer
    buyer_id = serializers.IntegerField(source="buyer.id", read_only=True)
    buyer_email = serializers.EmailField(source="buyer.email", read_only=True)
    buyer_name = serializers.SerializerMethodField()
    buyer_avatar = serializers.SerializerMethodField()
    buyer_joined = serializers.DateTimeField(source="buyer.date_joined", read_only=True)
    buyer_orders_count = serializers.SerializerMethodField()
    buyer_wallet_balance = serializers.SerializerMethodField()

    # Seller
    seller_id = serializers.IntegerField(source="seller.id", read_only=True)
    seller_email = serializers.EmailField(source="seller.email", read_only=True)
    seller_name = serializers.SerializerMethodField()
    seller_avatar = serializers.SerializerMethodField()
    seller_joined = serializers.DateTimeField(source="seller.date_joined", read_only=True)
    seller_business_name = serializers.SerializerMethodField()
    seller_verification_status = serializers.SerializerMethodField()
    seller_orders_count = serializers.SerializerMethodField()

    # Demand
    demand_id = serializers.IntegerField(source="buyer_request.id", read_only=True)
    demand_title = serializers.CharField(source="buyer_request.title", read_only=True)
    demand_description = serializers.CharField(source="buyer_request.description", read_only=True)
    demand_budget = serializers.DecimalField(source="buyer_request.budget", max_digits=12, decimal_places=2, read_only=True)
    demand_status = serializers.CharField(source="buyer_request.status", read_only=True)
    demand_created = serializers.DateTimeField(source="buyer_request.created_at", read_only=True)

    # Offer
    offer_id = serializers.IntegerField(source="offer.id", read_only=True)
    offer_price = serializers.DecimalField(source="offer.offered_price", max_digits=12, decimal_places=2, read_only=True)
    offer_message = serializers.CharField(source="offer.message", read_only=True)
    offer_delivery_days = serializers.IntegerField(source="offer.delivery_days", read_only=True)
    offer_warranty = serializers.CharField(source="offer.warranty_info", read_only=True)
    offer_status = serializers.CharField(source="offer.status", read_only=True)
    offer_created = serializers.DateTimeField(source="offer.created_at", read_only=True)

    # Escrow
    escrow_id = serializers.SerializerMethodField()
    escrow_amount = serializers.SerializerMethodField()
    escrow_status = serializers.SerializerMethodField()
    escrow_funded_at = serializers.SerializerMethodField()
    escrow_locked_at = serializers.SerializerMethodField()
    escrow_released_at = serializers.SerializerMethodField()
    escrow_refunded_at = serializers.SerializerMethodField()
    escrow_ledger = serializers.SerializerMethodField()

    # Financial summary
    financial_summary = serializers.SerializerMethodField()

    # Timeline
    timeline = OrderTimelineEventSerializer(many=True, read_only=True, source="timeline_events")

    # Transactions
    transactions = serializers.SerializerMethodField()

    # Audit log
    audit_logs = serializers.SerializerMethodField()

    # Conversation
    conversation_id = serializers.SerializerMethodField()

    class Meta:
        model = Order
        fields = (
            "id", "order_number", "status",
            "buyer_id", "buyer_email", "buyer_name", "buyer_avatar", "buyer_joined", "buyer_orders_count", "buyer_wallet_balance",
            "seller_id", "seller_email", "seller_name", "seller_avatar", "seller_joined",
            "seller_business_name", "seller_verification_status", "seller_orders_count",
            "demand_id", "demand_title", "demand_description", "demand_budget", "demand_status", "demand_created",
            "offer_id", "offer_price", "offer_message", "offer_delivery_days", "offer_warranty", "offer_status", "offer_created",
            "escrow_id", "escrow_amount", "escrow_status", "escrow_funded_at", "escrow_locked_at", "escrow_released_at", "escrow_refunded_at",
            "escrow_ledger",
            "total_amount", "platform_commission", "seller_payout", "refund_amount",
            "financial_summary",
            "shipping_address", "tracking_number", "carrier",
            "notes",
            "escrow_funded_at", "processing_started_at", "ready_for_delivery_at",
            "shipped_at", "delivered_at", "buyer_confirmed_at",
            "completed_at", "cancelled_at", "refunded_at", "disputed_at", "frozen_at", "paused_at",
            "timeline", "transactions", "audit_logs", "conversation_id",
            "created_at", "updated_at",
        )
        read_only_fields = fields

    def get_buyer_name(self, obj):
        name = f"{obj.buyer.first_name} {obj.buyer.last_name}".strip()
        return name or obj.buyer.email

    def get_buyer_avatar(self, obj):
        request = self.context.get("request")
        if obj.buyer.avatar:
            if request:
                return request.build_absolute_uri(obj.buyer.avatar.url)
            return obj.buyer.avatar.url
        return None

    def get_buyer_orders_count(self, obj):
        return obj.buyer.orders_as_buyer.count()

    def get_buyer_wallet_balance(self, obj):
        try:
            return str(obj.buyer.wallet.balance)
        except:
            return "0.00"

    def get_seller_name(self, obj):
        name = f"{obj.seller.first_name} {obj.seller.last_name}".strip()
        return name or obj.seller.email

    def get_seller_avatar(self, obj):
        request = self.context.get("request")
        if obj.seller.avatar:
            if request:
                return request.build_absolute_uri(obj.seller.avatar.url)
            return obj.seller.avatar.url
        return None

    def get_seller_business_name(self, obj):
        try:
            return obj.seller.seller_profile.business_name
        except:
            return None

    def get_seller_verification_status(self, obj):
        try:
            return obj.seller.seller_profile.verification_status
        except:
            return None

    def get_seller_orders_count(self, obj):
        return obj.seller.orders_as_seller.count()

    def get_escrow_id(self, obj):
        try:
            return obj.escrow.id
        except:
            return None

    def get_escrow_amount(self, obj):
        try:
            return str(obj.escrow.amount)
        except:
            return None

    def get_escrow_status(self, obj):
        try:
            return obj.escrow.status
        except:
            return None

    def get_escrow_funded_at(self, obj):
        try:
            return obj.escrow.funded_at
        except:
            return None

    def get_escrow_locked_at(self, obj):
        try:
            return obj.escrow.locked_at
        except:
            return None

    def get_escrow_released_at(self, obj):
        try:
            return obj.escrow.released_at
        except:
            return None

    def get_escrow_refunded_at(self, obj):
        try:
            return obj.escrow.refunded_at
        except:
            return None

    def get_escrow_ledger(self, obj):
        try:
            from transactions.serializers import EscrowLedgerSerializer
            ledger_qs = obj.escrow.ledger.all().order_by("-created_at")[:50]
            return EscrowLedgerSerializer(ledger_qs, many=True).data
        except:
            return []

    def get_financial_summary(self, obj):
        try:
            escrow = obj.escrow
        except:
            escrow = None
        return {
            "total_amount": str(obj.total_amount) if obj.total_amount else (str(escrow.amount) if escrow else "0.00"),
            "escrow_amount": str(escrow.amount) if escrow else "0.00",
            "platform_commission": str(obj.platform_commission) if obj.platform_commission else "0.00",
            "seller_payout": str(obj.seller_payout) if obj.seller_payout else "0.00",
            "refund_amount": str(obj.refund_amount) if obj.refund_amount else "0.00",
        }

    def get_transactions(self, obj):
        from transactions.models import Transaction
        from transactions.serializers import TransactionSerializer
        buyer_wallet = getattr(obj.buyer, "wallet", None)
        seller_wallet = getattr(obj.seller, "wallet", None)
        txns = Transaction.objects.none()
        if buyer_wallet:
            txns = txns | buyer_wallet.transactions.filter(reference=obj.order_number)
        if seller_wallet:
            txns = txns | seller_wallet.transactions.filter(reference=obj.order_number)
        txns = txns.order_by("-created_at")[:50]
        return TransactionSerializer(txns, many=True).data

    def get_audit_logs(self, obj):
        from accounts.models import AuditLog
        from accounts.views_admin_audit import AuditLogSerializer
        audit_qs = AuditLog.objects.filter(
            resource_type="order", resource_id=obj.pk
        ).order_by("-created_at")[:100]
        return AuditLogSerializer(audit_qs, many=True).data

    def get_conversation_id(self, obj):
        try:
            return obj.conversation.id
        except:
            return None


class AdminOrderActionSerializer(serializers.Serializer):
    reason = serializers.CharField(min_length=10)
    note = serializers.CharField(required=False, allow_blank=True)
