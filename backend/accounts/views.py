import logging
import os

import requests
from django.conf import settings
from django.contrib.auth.tokens import default_token_generator
from django.core.exceptions import ValidationError as DjangoValidationError
from django.core.mail import EmailMultiAlternatives
from django.db import transaction
from django.db.models import Q
from django.template.loader import render_to_string
from django.utils.encoding import force_bytes
from django.utils.http import urlsafe_base64_encode
from rest_framework import generics, permissions, status
from rest_framework.exceptions import PermissionDenied
from rest_framework.parsers import FormParser, MultiPartParser
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework_simplejwt.tokens import RefreshToken
from rest_framework_simplejwt.views import TokenObtainPairView, TokenRefreshView

from marketplace.models import Notification, Order, OrderStatus
from platform_settings.models import PlatformSetting

from .models import BuyerProfile, Follow, SellerProfile, User, UserBlock
from .serializers import (
    AccountStatusTokenRefreshSerializer,
    BuyerFollowerSerializer,
    BuyerProfileSerializer,
    EmailTokenObtainPairSerializer,
    FollowUserSerializer,
    PasswordResetConfirmSerializer,
    PasswordResetRequestSerializer,
    ProfileAvatarSerializer,
    RegisterSerializer,
    SellerProfileSerializer,
    UserSerializer,
    UserWriteSerializer,
    generate_unique_username,
)

logger = logging.getLogger(__name__)


class RegisterView(generics.CreateAPIView):
    permission_classes = (permissions.AllowAny,)
    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = "auth_register"
    serializer_class = RegisterSerializer

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user = serializer.save()
        refresh = RefreshToken.for_user(user)
        # The account is already created at this point. A failure while
        # writing the welcome notification must not turn a successful
        # signup into a 500 (which previously left the user unable to
        # retry because the email was now taken).
        try:
            Notification.objects.create(
                recipient=user, type=Notification.Type.SIGNUP_WELCOME,
                title="Welcome!",
                message=f"Welcome to {PlatformSetting.get_value('platform_name', 'BuyerDriven')}, {user.first_name or user.email}! Start exploring buyer requests or create your own.",
            )
        except Exception:
            logger.exception("Could not create signup welcome notification for user %s", user.pk)
        return Response(
            {
                "user": UserSerializer(user, context={"request": request}).data,
                "refresh": str(refresh),
                "access": str(refresh.access_token),
            },
            status=status.HTTP_201_CREATED,
        )


class LoginView(TokenObtainPairView):
    permission_classes = (permissions.AllowAny,)
    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = "auth_login"
    serializer_class = EmailTokenObtainPairSerializer

    def post(self, request, *args, **kwargs):
        from trust.models import LoginLog
        from trust.services import check_suspicious_login
        email = request.data.get("email", "")
        ip = request.META.get("REMOTE_ADDR") or request.META.get("HTTP_X_FORWARDED_FOR", "").split(",")[0].strip() or None
        ua = request.META.get("HTTP_USER_AGENT", "")
        try:
            response = super().post(request, *args, **kwargs)
            if response.status_code == 200:
                from django.contrib.auth import get_user_model
                try:
                    user = get_user_model().objects.get(email=email)
                    LoginLog.objects.create(user=user, email_used=email, ip_address=ip, user_agent=ua, status=LoginLog.Status.SUCCESS)
                except:
                    pass
            else:
                LoginLog.objects.create(email_used=email, ip_address=ip, user_agent=ua, status=LoginLog.Status.FAILED)
                check_suspicious_login(email, ip)
            return response
        except Exception:
            LoginLog.objects.create(email_used=email, ip_address=ip, user_agent=ua, status=LoginLog.Status.FAILED)
            check_suspicious_login(email, ip)
            raise


class PasswordResetRequestView(generics.GenericAPIView):
    """Email a one-time reset link to the account that owns the address.

    The same response is returned for unknown addresses so the endpoint
    cannot be used to discover which emails have accounts.
    """

    permission_classes = (permissions.AllowAny,)
    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = "auth_password_reset"
    serializer_class = PasswordResetRequestSerializer

    def post(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        email = serializer.validated_data["email"]
        user = User.objects.filter(email__iexact=email, is_active=True).first()
        if user is not None:
            self._send_reset_email(user)
        return Response({
            "detail": "If an account with that email exists, a password reset link has been sent.",
            "expires_in_minutes": max(1, int(settings.PASSWORD_RESET_TIMEOUT) // 60),
        })

    @staticmethod
    def _send_reset_email(user):
        uid = urlsafe_base64_encode(force_bytes(user.pk))
        token = default_token_generator.make_token(user)
        reset_url = f"{settings.FRONTEND_URL.rstrip('/')}/reset-password/{uid}/{token}"
        timeout_minutes = max(1, int(settings.PASSWORD_RESET_TIMEOUT) // 60)
        context = {
            "user": user,
            "reset_url": reset_url,
            "timeout_minutes": timeout_minutes,
        }
        try:
            text_body = render_to_string("emails/password_reset_email.txt", context)
            html_body = render_to_string("emails/password_reset_email.html", context)
            message = EmailMultiAlternatives(
                subject="Reset your password",
                body=text_body,
                from_email=settings.DEFAULT_FROM_EMAIL,
                to=[user.email],
            )
            message.attach_alternative(html_body, "text/html")
            message.send()
            if settings.DEBUG:
                # The console backend prints the raw MIME message, and
                # quoted-printable encoding splits this long URL across two
                # lines with a soft-break "=". Copying that text silently
                # breaks the token, so print an unwrapped copy until SMTP
                # is configured.
                print(f"[password-reset] {user.email}: {reset_url}")
        except Exception:
            # The requester must not learn whether delivery failed; log for ops.
            logger.exception("Could not send password reset email for user %s", user.pk)


class PasswordResetConfirmView(generics.GenericAPIView):
    permission_classes = (permissions.AllowAny,)
    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = "auth_password_reset_confirm"
    serializer_class = PasswordResetConfirmSerializer

    def post(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response({"detail": "Your password has been reset. You can now sign in."})


class LogoutView(generics.GenericAPIView):
    permission_classes = (permissions.IsAuthenticated,)

    def post(self, request, *args, **kwargs):
        refresh_token = request.data.get("refresh")
        if not refresh_token:
            return Response({"refresh": ["This field is required."]}, status=status.HTTP_400_BAD_REQUEST)
        try:
            token = RefreshToken(refresh_token)
            token.blacklist()
            return Response(status=status.HTTP_204_NO_CONTENT)
        except Exception:
            return Response({"refresh": ["Invalid or expired token."]}, status=status.HTTP_400_BAD_REQUEST)


class ThrottledTokenRefreshView(TokenRefreshView):
    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = "auth_refresh"
    serializer_class = AccountStatusTokenRefreshSerializer


class PresenceView(generics.GenericAPIView):
    """Heartbeat used by the standalone chat app.

    Calling this marks the authenticated user as online. ``GET`` returns the
    current presence state without extending it, which lets a client show
    "online" without writing on every render.
    """

    permission_classes = (permissions.IsAuthenticated,)
    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = "presence"

    def post(self, request, *args, **kwargs):
        from .presence import is_online, touch_presence

        seen_at = touch_presence(request.user, force=True)
        return Response({"last_seen_at": seen_at, "is_online": is_online(seen_at)})

    def get(self, request, *args, **kwargs):
        from .presence import is_online

        return Response({
            "last_seen_at": request.user.last_seen_at,
            "is_online": is_online(request.user.last_seen_at),
        })


class ProfileView(generics.RetrieveUpdateAPIView):

    permission_classes = (permissions.IsAuthenticated,)

    def get_serializer_class(self):
        if self.request.method in ("PATCH",):
            return UserWriteSerializer
        return UserSerializer

    def get_object(self):
        return self.request.user

    def update(self, request, *args, **kwargs):
        partial = kwargs.pop("partial", False)
        instance = self.get_object()
        serializer = self.get_serializer(instance, data=request.data, partial=partial)
        serializer.is_valid(raise_exception=True)
        self.perform_update(serializer)
        return Response(UserSerializer(instance, context={"request": request}).data)


class BuyerProfileView(generics.RetrieveUpdateAPIView):
    permission_classes = (permissions.IsAuthenticated,)
    serializer_class = BuyerProfileSerializer

    def get_object(self):
        if not self.request.user.is_buyer:
            raise PermissionDenied("User is not a buyer.")
        profile, _ = BuyerProfile.objects.get_or_create(user=self.request.user)
        return profile


class SellerProfileView(generics.RetrieveUpdateAPIView):
    permission_classes = (permissions.IsAuthenticated,)
    serializer_class = SellerProfileSerializer

    def get_object(self):
        if not self.request.user.is_seller:
            raise PermissionDenied("User is not a seller.")
        profile, _ = SellerProfile.objects.get_or_create(user=self.request.user)
        return profile


class ProfileAvatarView(generics.GenericAPIView):
    permission_classes = (permissions.IsAuthenticated,)
    parser_classes = (MultiPartParser, FormParser)
    serializer_class = ProfileAvatarSerializer

    def get_object(self):
        return self.request.user

    def post(self, request, *args, **kwargs):
        instance = self.get_object()
        serializer = self.get_serializer(instance, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(UserSerializer(instance, context={"request": request}).data)


class GoogleLoginView(generics.GenericAPIView):
    permission_classes = (permissions.AllowAny,)
    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = "auth_login"

    TOKENINFO_URL = "https://oauth2.googleapis.com/tokeninfo"
    USERINFO_URL = "https://www.googleapis.com/oauth2/v3/userinfo"

    @staticmethod
    def _audience_matches(data):
        """The token must have been issued to this application."""
        client_id = str(getattr(settings, "GOOGLE_CLIENT_ID", "") or "")
        if not client_id:
            return False
        aud = data.get("aud")
        audiences = aud if isinstance(aud, (list, tuple)) else [aud]
        if client_id not in audiences:
            return False
        authorized_party = data.get("azp")
        return not authorized_party or authorized_party == client_id

    @staticmethod
    def _email_verified(data):
        value = data.get("email_verified")
        return value is True or str(value).lower() == "true"

    def _fetch_identity(self, token):
        """Return Google claims only when they belong to this client.

        An ID token is checked by the token-info endpoint, which reports the
        signed ``aud``. An access token is checked there first too (so its
        audience is validated before use) and only then exchanged for the
        profile — the userinfo endpoint alone does not verify audience.
        """
        resp = requests.get(
            self.TOKENINFO_URL, params={"id_token": token}, timeout=10,
        )
        if resp.status_code == 200:
            data = resp.json()
            if self._audience_matches(data) and self._email_verified(data):
                return data
            return None

        info = requests.get(
            self.TOKENINFO_URL, params={"access_token": token}, timeout=10,
        )
        if info.status_code != 200 or not self._audience_matches(info.json()):
            return None

        resp = requests.get(
            self.USERINFO_URL,
            headers={"Authorization": f"Bearer {token}"},
            timeout=10,
        )
        if resp.status_code != 200:
            return None
        data = resp.json()
        if not self._email_verified(data):
            return None
        return data

    def post(self, request):
        token = request.data.get("token") or request.data.get("id_token") or request.data.get("credential") or request.data.get("access_token")
        if not token:
            return Response({"token": ["This field is required."]}, status=status.HTTP_400_BAD_REQUEST)

        # Only used when a brand-new account is created. Existing Google
        # users keep the role they already have.
        role = str(request.data.get("role") or "buyer").strip().lower()
        if role not in ("buyer", "seller"):
            return Response(
                {"role": ["Must be either 'buyer' or 'seller'."]},
                status=status.HTTP_400_BAD_REQUEST,
            )

        data = self._fetch_identity(token)
        if data is None:
            return Response(
                {"token": ["Invalid or expired token."]},
                status=status.HTTP_401_UNAUTHORIZED,
            )
        email = data.get("email")
        if not email:
            return Response({"token": ["Email not provided by Google."]}, status=status.HTTP_400_BAD_REQUEST)

        from django.contrib.auth import get_user_model
        User = get_user_model()

        email = email.strip()
        user = User.objects.filter(email__iexact=email).first()
        if user:
            from marketplace.nonpayment import restore_nonpayment_suspension_if_expired

            restore_nonpayment_suspension_if_expired(user)
            if user.account_status == User.AccountStatus.BANNED:
                return Response(
                    {"detail": "Your account has been banned. Please contact support for assistance."},
                    status=status.HTTP_401_UNAUTHORIZED,
                )
            if user.account_status == User.AccountStatus.SUSPENDED:
                return Response(
                    {"detail": "Your account has been suspended. Contact customer care at care@domain.com or call 07069952176."},
                    status=status.HTTP_401_UNAUTHORIZED,
                )
        else:
            given_name = (data.get("given_name") or "").strip()
            family_name = (data.get("family_name") or "").strip()
            is_seller = role == "seller"
            user = User(
                email=email,
                username=generate_unique_username(given_name or email.split("@")[0]),
                first_name=given_name[:30],
                last_name=family_name[:30],
                is_buyer=not is_seller,
                is_seller=is_seller,
            )
            user.set_unusable_password()
            try:
                with transaction.atomic():
                    user.save()
                    if is_seller:
                        SellerProfile.objects.get_or_create(user=user)
                    else:
                        BuyerProfile.objects.get_or_create(user=user)
            except DjangoValidationError as exc:
                return Response(
                    getattr(exc, "message_dict", None) or {"detail": exc.messages},
                    status=status.HTTP_400_BAD_REQUEST,
                )

        refresh = RefreshToken.for_user(user)
        return Response({
            "user": UserSerializer(user, context={"request": request}).data,
            "refresh": str(refresh),
            "access": str(refresh.access_token),
        })


class FollowToggleView(generics.GenericAPIView):
    permission_classes = (permissions.IsAuthenticated,)
    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = "follow_toggle"

    def post(self, request):
        raw_id = request.data.get("user_id")
        try:
            target_id = int(raw_id)
        except (TypeError, ValueError):
            return Response({"detail": "user_id is required."}, status=status.HTTP_400_BAD_REQUEST)

        if target_id == request.user.pk:
            return Response({"detail": "You cannot follow yourself."}, status=status.HTTP_400_BAD_REQUEST)

        try:
            target = User.objects.get(pk=target_id)
        except User.DoesNotExist:
            return Response({"detail": "User not found."}, status=status.HTTP_404_NOT_FOUND)

        if target.account_status != User.AccountStatus.ACTIVE:
            return Response({"detail": "You cannot follow this account."}, status=status.HTTP_400_BAD_REQUEST)

        is_blocked = UserBlock.objects.filter(
            Q(blocker=request.user, blocked=target)
            | Q(blocker=target, blocked=request.user)
        ).exists()
        if is_blocked:
            return Response({"detail": "You cannot follow this user."}, status=status.HTTP_400_BAD_REQUEST)

        follow = Follow.objects.filter(follower=request.user, following=target).first()
        if follow is not None:
            follow.delete()
            return Response({"following": False}, status=status.HTTP_200_OK)

        if request.user.is_seller:
            # Sellers may only follow buyers they have already completed an
            # order with. Matching or offer activity alone is not a
            # transaction, and active orders do not qualify yet.
            if not target.is_buyer:
                return Response(
                    {"detail": "Sellers can only follow buyers."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            has_completed_order = Order.objects.filter(
                seller=request.user,
                buyer=target,
                status=OrderStatus.COMPLETED,
            ).exists()
            if not has_completed_order:
                return Response(
                    {"detail": "You can only follow buyers you have completed an order with."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
        else:
            # Buyers only follow back: a buyer may follow a seller only after
            # that seller has followed them.
            if not target.is_seller:
                return Response(
                    {"detail": "Buyers can only follow sellers."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            follows_me = Follow.objects.filter(
                follower=target, following=request.user).exists()
            if not follows_me:
                return Response(
                    {"detail": "You can only follow back sellers who already follow you."},
                    status=status.HTTP_400_BAD_REQUEST,
                )

        with transaction.atomic():
            Follow.objects.create(follower=request.user, following=target)
        try:
            Notification.objects.create(
                recipient=target,
                type=Notification.Type.NEW_FOLLOWER,
                title="New follower",
                message=f"{request.user.full_name} started following you.",
                reference_id=request.user.pk,
            )
        except Exception:
            logger.exception("Could not create follow notification for user %s", target.pk)
        return Response({"following": True}, status=status.HTTP_201_CREATED)


class FollowersListView(generics.ListAPIView):
    permission_classes = (permissions.IsAuthenticated,)
    serializer_class = FollowUserSerializer

    def get_queryset(self):
        # Users who follow the authenticated user: their outgoing Follow rows
        # (`following`) point at the authenticated user.
        return User.objects.filter(following__following=self.request.user).order_by("-following__created_at")


class FollowingListView(generics.ListAPIView):
    permission_classes = (permissions.IsAuthenticated,)
    serializer_class = FollowUserSerializer

    def get_queryset(self):
        # Users the authenticated user follows: their incoming Follow rows
        # (`followers`) were created by the authenticated user.
        return User.objects.filter(followers__follower=self.request.user).order_by("-followers__created_at")


class BuyerFollowersListView(generics.ListAPIView):
    """Sellers following a buyer, newest first (public profile section)."""

    permission_classes = (permissions.AllowAny,)
    serializer_class = BuyerFollowerSerializer

    def get_queryset(self):
        return User.objects.filter(
            is_seller=True,
            following__following_id=self.kwargs.get("pk"),
        ).order_by("-following__created_at")


class SellerFollowersListView(generics.ListAPIView):
    """Buyers following a seller, newest first (public profile section)."""

    permission_classes = (permissions.AllowAny,)
    serializer_class = FollowUserSerializer

    def get_queryset(self):
        return User.objects.filter(
            is_buyer=True,
            following__following_id=self.kwargs.get("pk"),
        ).order_by("-following__created_at")
