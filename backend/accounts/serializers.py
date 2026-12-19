import re
from decimal import Decimal

from django.contrib.auth import get_user_model
from django.contrib.auth.tokens import default_token_generator
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import IntegrityError, transaction
from django.utils.encoding import force_str
from django.utils.http import urlsafe_base64_decode
from rest_framework import serializers
from rest_framework.exceptions import AuthenticationFailed
from rest_framework_simplejwt.serializers import (
    TokenObtainPairSerializer,
    TokenRefreshSerializer,
)
from rest_framework_simplejwt.settings import api_settings as jwt_settings

from marketplace.models import BuyerRequest, Category, Offer
from transactions.models import EscrowLedger, Transaction, Wallet

from .models import BuyerProfile, Follow, SellerCategoryCapacity, SellerProfile, StaffProfile

User = get_user_model()


class BuyerProfileSerializer(serializers.ModelSerializer):
    class Meta:
        model = BuyerProfile
        fields = ("bio",)


class AccountStatusTokenRefreshSerializer(TokenRefreshSerializer):
    """Reject refreshes for accounts that are no longer allowed to sign in.

    The access-token authentication class enforces bans, but a banned user
    could otherwise keep minting fresh access tokens for 30 days with the
    refresh token they already hold.
    """

    def validate(self, attrs):
        refresh = self.token_class(attrs["refresh"])
        user = User.objects.filter(
            **{jwt_settings.USER_ID_FIELD: refresh.payload.get(jwt_settings.USER_ID_CLAIM)}
        ).first()
        if user is None:
            raise AuthenticationFailed("This account no longer exists.")
        from marketplace.nonpayment import restore_nonpayment_suspension_if_expired

        restore_nonpayment_suspension_if_expired(user)
        if user.account_status == User.AccountStatus.BANNED:
            raise AuthenticationFailed(
                "Your account has been banned. Please contact support for assistance."
            )
        if user.account_status == User.AccountStatus.SUSPENDED:
            raise AuthenticationFailed("Your account has been suspended.")
        return super().validate(attrs)


def _clean_comma_list(value):
    """Normalise a comma-separated string field: strip parts, drop empties."""
    if not value:
        return value
    return ", ".join(part.strip() for part in value.split(",") if part.strip())


class SellerCategoryCapacitySerializer(serializers.ModelSerializer):
    category_id = serializers.IntegerField(required=True, write_only=True)

    class Meta:
        model = SellerCategoryCapacity
        fields = (
            "category_id", "max_supply_qty", "min_order_qty", "available_qty",
            "supports_partial_fulfilment", "estimated_fulfilment_days",
        )

    def validate_category_id(self, value):
        if not Category.objects.filter(id=value).exists():
            raise serializers.ValidationError("Unknown category.")
        return value

    def validate(self, attrs):
        max_qty = attrs.get("max_supply_qty")
        min_qty = attrs.get("min_order_qty")
        avail_qty = attrs.get("available_qty")
        if max_qty is not None and min_qty is not None and min_qty > max_qty:
            raise serializers.ValidationError(
                {"min_order_qty": "Minimum order quantity cannot exceed maximum supply quantity."}
            )
        if avail_qty is not None and max_qty is not None and avail_qty > max_qty:
            raise serializers.ValidationError(
                {"available_qty": "Available quantity cannot exceed maximum supply quantity."}
            )
        return attrs


class SellerProfileSerializer(serializers.ModelSerializer):
    specializations = serializers.PrimaryKeyRelatedField(many=True, queryset=Category.objects.all(), required=False)
    secondary_categories = serializers.PrimaryKeyRelatedField(many=True, queryset=Category.objects.all(), required=False)
    category_capacities = SellerCategoryCapacitySerializer(many=True, required=False, write_only=True)
    remove_category_capacities = serializers.ListField(
        child=serializers.IntegerField(), required=False, write_only=True,
        help_text="Category IDs whose capacity rows should be deleted",
    )
    capacities = serializers.SerializerMethodField()

    class Meta:
        model = SellerProfile
        fields = (
            "business_name", "business_description", "verification_status",
            # Matching-engine capability data
            "location", "delivery_coverage", "specializations",
            "max_concurrent_orders", "is_accepting_orders",
            # Supplier intelligence (Phase 2)
            "secondary_categories", "product_specializations",
            "service_specializations", "customisation_options", "brands_supplied",
            # Geographic coverage
            "operating_state", "operating_city", "service_area",
            "states_served", "cities_served", "supports_nationwide",
            # Availability
            "availability",
            # Capacity management
            "category_capacities", "remove_category_capacities",
            "capacities",
        )
        read_only_fields = ("verification_status",)

    def get_capacities(self, obj):
        """Read representation of the seller's per-category capacity rows."""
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
            for row in obj.category_capacities.select_related("category").order_by("category__name")
        ]

    def _validate_comma_field(self, value, max_items=50):
        items = [p.strip() for p in value.split(",") if p.strip()]
        if len(items) > max_items:
            raise serializers.ValidationError(
                f"A maximum of {max_items} comma-separated items is allowed."
            )
        return ", ".join(items)

    def validate_product_specializations(self, value):
        return self._validate_comma_field(value)

    def validate_service_specializations(self, value):
        return self._validate_comma_field(value)

    def validate_customisation_options(self, value):
        return self._validate_comma_field(value)

    def validate_brands_supplied(self, value):
        return self._validate_comma_field(value)

    def validate_states_served(self, value):
        return self._validate_comma_field(value)

    def validate_cities_served(self, value):
        return self._validate_comma_field(value)

    def validate_delivery_coverage(self, value):
        return self._validate_comma_field(value)

    def validate_availability(self, value):
        if value not in SellerProfile.Availability.values:
            raise serializers.ValidationError("Invalid availability state.")
        return value

    def update(self, instance, validated_data):
        capacity_items = validated_data.pop("category_capacities", None)
        remove_ids = validated_data.pop("remove_category_capacities", None)
        m2m_data = {
            field: validated_data.pop(field)
            for field in ("specializations", "secondary_categories")
            if field in validated_data
        }
        instance = super().update(instance, validated_data)
        for field, value in m2m_data.items():
            getattr(instance, field).set(value)

        # Capacity rows: upsert each provided (profile, category) pair, and
        # delete rows explicitly removed. Only the owner's profile is ever
        # passed in (the view locks get_object to request.user), so sellers
        # cannot edit another seller's capacity this way.
        if capacity_items is not None:
            for item in capacity_items:
                category_id = item.pop("category_id")
                SellerCategoryCapacity.objects.update_or_create(
                    seller_profile=instance, category_id=category_id,
                    defaults=item,
                )
        if remove_ids:
            SellerCategoryCapacity.objects.filter(
                seller_profile=instance, category_id__in=remove_ids
            ).delete()
        return instance


USERNAME_MAX_LENGTH = 150
_INVALID_USERNAME_CHARS = re.compile(r"[^\w.@+-]")


def generate_unique_username(raw_value):
    """Return a valid username that is not already taken.

    Usernames are derived from the email local-part (or a Google display
    name). Taking that value verbatim used to make direct signup fail with
    an unhandled ``User.full_clean()`` ValidationError whenever the value
    contained characters the username field rejects (e.g.
    ``john!doe@example.com``) or when another account already used it
    (e.g. a Google user called "John" and a new ``john@example.com``
    signup). Both cases returned HTTP 500, which is why only Google
    signup appeared to work.
    """
    base = _INVALID_USERNAME_CHARS.sub("", (raw_value or "").strip()).strip("._-")
    if not base:
        base = "user"
    base = base[:USERNAME_MAX_LENGTH]

    candidate = base
    suffix = 1
    while User.objects.filter(username__iexact=candidate).exists():
        suffix_str = str(suffix)
        candidate = f"{base[:USERNAME_MAX_LENGTH - len(suffix_str)]}{suffix_str}"
        suffix += 1
    return candidate


class RegisterSerializer(serializers.ModelSerializer):
    email = serializers.EmailField()
    password = serializers.CharField(write_only=True, min_length=8)
    password2 = serializers.CharField(write_only=True, min_length=8)
    role = serializers.ChoiceField(choices=["buyer", "seller"], write_only=True)
    username = serializers.CharField(required=False)
    first_name = serializers.CharField(required=False, default="")
    last_name = serializers.CharField(required=False, default="")

    class Meta:
        model = User
        fields = ("id", "email", "password", "password2", "role", "username", "first_name", "last_name")

    def validate(self, attrs):
        if attrs["password"] != attrs.pop("password2"):
            raise serializers.ValidationError({"password2": "Passwords do not match."})

        email = attrs.get("email")
        if email:
            email = email.strip()
            attrs["email"] = email
            existing = User.objects.filter(email__iexact=email).first()
            if existing:
                from marketplace.nonpayment import restore_nonpayment_suspension_if_expired

                restore_nonpayment_suspension_if_expired(existing)
                if existing.account_status == User.AccountStatus.BANNED:
                    raise serializers.ValidationError(
                        {"email": "This email is associated with a banned account and cannot be used for registration."}
                    )
                if existing.account_status == User.AccountStatus.SUSPENDED:
                    raise serializers.ValidationError(
                        {"email": "This account is currently suspended. Please contact customer care at care@domain.com for assistance."}
                    )
                raise serializers.ValidationError(
                    {"email": "An account with this email already exists. Please sign in instead."}
                )

        role = attrs.pop("role")
        if role == "buyer":
            attrs["is_buyer"] = True
        else:
            attrs["is_seller"] = True

        # Always produce a unique, validator-safe username. The client may
        # send one, but we still de-duplicate it instead of letting
        # full_clean() blow up the request.
        attrs["username"] = generate_unique_username(
            attrs.get("username") or attrs["email"].split("@")[0]
        )
        return attrs

    def create(self, validated_data):
        password = validated_data.pop("password")
        user = User(**validated_data)
        user.set_password(password)
        try:
            with transaction.atomic():
                user.save()
                if user.is_buyer:
                    BuyerProfile.objects.get_or_create(user=user)
                elif user.is_seller:
                    SellerProfile.objects.get_or_create(user=user)
        except DjangoValidationError as exc:
            # full_clean() raises Django's ValidationError, which DRF does
            # not translate. Surface it as a normal 400 instead of a 500.
            raise serializers.ValidationError(
                getattr(exc, "message_dict", None) or {"detail": exc.messages}
            )
        except IntegrityError:
            raise serializers.ValidationError(
                {"email": "An account with this email already exists. Please sign in instead."}
            )
        return user


class PasswordResetRequestSerializer(serializers.Serializer):
    email = serializers.EmailField()

    def validate_email(self, value):
        return value.strip()


class PasswordResetConfirmSerializer(serializers.Serializer):
    uid = serializers.CharField()
    token = serializers.CharField()
    password = serializers.CharField(write_only=True, min_length=8)
    password2 = serializers.CharField(write_only=True, min_length=8)

    def validate(self, attrs):
        if attrs["password"] != attrs["password2"]:
            raise serializers.ValidationError({"password2": "Passwords do not match."})
        try:
            user = User.objects.get(pk=force_str(urlsafe_base64_decode(attrs["uid"])))
        except (ValueError, TypeError, OverflowError, User.DoesNotExist):
            user = None
        # The generator also rejects tokens older than PASSWORD_RESET_TIMEOUT
        # and tokens already used, because those hash the old password.
        if user is None or not default_token_generator.check_token(user, attrs["token"]):
            raise serializers.ValidationError(
                {"token": "This password reset link is invalid or has expired."}
            )
        attrs["user"] = user
        return attrs

    def save(self):
        user = self.validated_data["user"]
        user.set_password(self.validated_data["password"])
        user.save(update_fields=("password",))
        return user


class FollowUserSerializer(serializers.ModelSerializer):
    """Public-card fields only: no email, no profiles, no wallet state."""

    name = serializers.SerializerMethodField()
    avatar = serializers.SerializerMethodField()
    is_following = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = ("id", "name", "avatar", "is_buyer", "is_seller", "is_verified", "is_following")

    def get_name(self, obj):
        return f"{obj.first_name} {obj.last_name}".strip() or obj.username

    def get_avatar(self, obj):
        if not obj.avatar:
            return None
        request = self.context.get("request")
        if request:
            return request.build_absolute_uri(obj.avatar.url)
        return obj.avatar.url

    def get_is_following(self, obj):
        request = self.context.get("request")
        viewer = getattr(request, "user", None)
        if not viewer or not viewer.is_authenticated:
            return False
        ids = getattr(request, "_follower_following_ids", None)
        if ids is None:
            ids = set(Follow.objects.filter(follower=viewer)
                      .values_list("following_id", flat=True))
            request._follower_following_ids = ids
        return obj.pk in ids


class BuyerFollowerSerializer(FollowUserSerializer):
    """A seller following the buyer, plus whether the viewer follows them back."""


class UserSerializer(serializers.ModelSerializer):
    buyer_profile = BuyerProfileSerializer(read_only=True)
    seller_profile = SellerProfileSerializer(read_only=True)
    avatar = serializers.SerializerMethodField()
    rating = serializers.SerializerMethodField()
    has_wallet = serializers.SerializerMethodField()
    is_online = serializers.SerializerMethodField()
    staff_role = serializers.SerializerMethodField()
    staff_active = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = (
            "id", "email", "username", "first_name", "last_name",
            "role",
            "avatar", "rating", "has_wallet",
            "is_buyer", "is_seller", "is_verified", "is_staff",
            "staff_role", "staff_active",
            "account_status", "suspended_until", "buyer_nonpayment_strikes",
            "date_joined", "buyer_profile", "seller_profile",
            "last_seen_at", "is_online",
        )
        read_only_fields = ("id", "email", "is_buyer", "is_seller", "is_verified", "date_joined", "last_seen_at", "is_online",
                            "account_status", "suspended_until", "buyer_nonpayment_strikes")

    def get_avatar(self, obj):
        if obj.avatar:
            request = self.context.get("request")
            if request:
                return request.build_absolute_uri(obj.avatar.url)
            return obj.avatar.url
        return None

    def get_is_online(self, obj):
        from .presence import is_online

        return is_online(obj.last_seen_at)

    def get_rating(self, obj):
        ts = getattr(obj, "trust_score", None)
        return float(ts.score) if ts else 0.0

    def get_has_wallet(self, obj):
        return Wallet.objects.filter(user=obj).exists()

    def get_staff_role(self, obj):
        if obj.is_superuser:
            return StaffProfile.Role.CHIEF
        if not obj.is_staff:
            return None
        profile = getattr(obj, "staff_profile", None)
        return profile.role if profile else None

    def get_staff_active(self, obj):
        if obj.is_superuser:
            return True
        if not obj.is_staff:
            return False
        profile = getattr(obj, "staff_profile", None)
        return profile.is_active if profile else False


class UserWriteSerializer(serializers.ModelSerializer):
    class Meta:
        model = User
        fields = ("username", "first_name", "last_name")


class EmailTokenObtainPairSerializer(TokenObtainPairSerializer):
    username_field = User.USERNAME_FIELD

    @classmethod
    def get_token(cls, user):
        token = super().get_token(user)
        token["email"] = user.email
        token["is_buyer"] = user.is_buyer
        token["is_seller"] = user.is_seller
        return token

    def validate(self, attrs):
        email = attrs.get("email")
        if email:
            try:
                user = User.objects.get(email=email)
            except User.DoesNotExist:
                pass
            else:
                from marketplace.nonpayment import restore_nonpayment_suspension_if_expired

                restore_nonpayment_suspension_if_expired(user)
                if user.account_status == User.AccountStatus.BANNED:
                    raise serializers.ValidationError(
                        "Your account has been banned. Please contact support for assistance."
                    )
                if user.account_status == User.AccountStatus.SUSPENDED:
                    raise serializers.ValidationError(
                        "Your account has been suspended. Contact customer care at care@domain.com or call 07069952176."
                    )

        data = super().validate(attrs)
        from marketplace.nonpayment import restore_nonpayment_suspension_if_expired

        restore_nonpayment_suspension_if_expired(self.user)
        if self.user.account_status == User.AccountStatus.BANNED:
            raise serializers.ValidationError(
                "Your account has been banned. Please contact support for assistance."
            )
        if self.user.account_status == User.AccountStatus.SUSPENDED:
            raise serializers.ValidationError(
                "Your account has been suspended. Contact customer care at care@domain.com or call 07069952176."
            )
        data["user"] = UserSerializer(self.user, context=self.context).data
        return data


class ProfileAvatarSerializer(serializers.ModelSerializer):
    class Meta:
        model = User
        fields = ("avatar",)


class AdminUserListSerializer(serializers.ModelSerializer):
    verification_status = serializers.SerializerMethodField()
    wallet_balance = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = (
            "id", "email", "first_name", "last_name", "role",
            "is_staff", "account_status", "verification_status",
            "wallet_balance",
            "date_joined", "last_login",
        )

    def get_verification_status(self, obj):
        profile = getattr(obj, "seller_profile", None)
        return profile.verification_status if profile else None

    def get_wallet_balance(self, obj):
        wallet = getattr(obj, "wallet", None)
        return str(wallet.balance) if wallet else "0.00"


class AdminUserDetailSerializer(serializers.ModelSerializer):
    verification_status = serializers.SerializerMethodField()
    wallet = serializers.SerializerMethodField()
    active_demands = serializers.SerializerMethodField()
    active_offers = serializers.SerializerMethodField()
    escrow_activity = serializers.SerializerMethodField()
    transaction_history = serializers.SerializerMethodField()
    status_changed_by_email = serializers.EmailField(source="status_changed_by.email", read_only=True, allow_null=True)

    class Meta:
        model = User
        fields = (
            "id", "email", "first_name", "last_name", "role",
            "is_staff", "account_status", "verification_status",
            "wallet", "active_demands", "active_offers",
            "escrow_activity", "transaction_history",
            "date_joined", "last_login",
            "status_changed_at", "status_changed_by", "status_changed_by_email",
        )

    def get_verification_status(self, obj):
        profile = getattr(obj, "seller_profile", None)
        return profile.verification_status if profile else None

    def get_wallet(self, obj):
        wallet = getattr(obj, "wallet", None)
        if not wallet:
            return {"balance": "0.00", "transactions": []}
        txs = wallet.transactions.all()[:20]
        return {
            "balance": str(wallet.balance),
            "transactions": [
                {"id": t.id, "type": t.type, "amount": str(t.amount), "status": t.status, "created_at": t.created_at}
                for t in txs
            ],
        }

    def get_active_demands(self, obj):
        qs = BuyerRequest.objects.filter(buyer=obj).exclude(status__in=("completed", "cancelled"))[:10]
        return [
            {"id": d.id, "title": d.title, "budget": str(d.budget), "status": d.status, "created_at": d.created_at}
            for d in qs
        ]

    def get_active_offers(self, obj):
        qs = (
            Offer.objects.filter(seller=obj)
            .exclude(status__in=("completed", "cancelled", "withdrawn"))
            .select_related("buyer_request", "procurement_request")[:10]
        )
        return [
            {
                "id": o.id,
                "buyer_request_title": (
                    o.buyer_request.title if o.buyer_request_id
                    else (o.procurement_request.title if o.procurement_request_id else "")
                ),
                "offered_price": str(o.offered_price),
                "status": o.status,
                "created_at": o.created_at,
            }
            for o in qs
        ]

    def get_escrow_activity(self, obj):
        ledger = EscrowLedger.objects.filter(
            escrow__order__buyer=obj
        ) | EscrowLedger.objects.filter(escrow__order__seller=obj)
        return [
            {
                "id": e.id,
                "order_id": e.escrow.order_id,
                "amount": str(e.amount),
                "status": e.escrow.status,
                "created_at": e.created_at,
            }
            for e in ledger.select_related("escrow").order_by("-created_at")[:10]
        ]

    def get_transaction_history(self, obj):
        wallet = getattr(obj, "wallet", None)
        if not wallet:
            return []
        txs = wallet.transactions.all()[:20]
        return [
            {"id": t.id, "type": t.type, "amount": str(t.amount), "status": t.status, "created_at": t.created_at}
            for t in txs
        ]


class AdminUserActionSerializer(serializers.Serializer):
    reason = serializers.CharField(required=True, min_length=10)


class BulkActionSerializer(serializers.Serializer):
    user_ids = serializers.ListField(child=serializers.IntegerField(), required=True)
    action = serializers.ChoiceField(choices=["verify", "suspend", "ban", "reactivate"], required=True)
    reason = serializers.CharField(required=False, default="")
