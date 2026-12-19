from django.db import models
from django.utils import timezone
from rest_framework import generics, permissions, status, views
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response

from rest_framework_simplejwt.token_blacklist.models import BlacklistedToken, OutstandingToken

from accounts.permissions import HasStaffPermission
from common.export_mixin import AdminExportMixin
from marketplace.models import Notification

from .audit import log_audit
from .models import User
from .serializers import (
    AdminUserActionSerializer,
    AdminUserDetailSerializer,
    AdminUserListSerializer,
    BulkActionSerializer,
)


class AdminUserListView(generics.ListAPIView):
    """List all users with search and filter. Staff only."""
    queryset = User.objects.all()
    serializer_class = AdminUserListSerializer
    permission_classes = (permissions.IsAuthenticated, HasStaffPermission)
    required_staff_permission = "view_users"

    def get_queryset(self):
        qs = super().get_queryset().select_related("wallet")
        search = self.request.query_params.get("search", "").strip()
        role = self.request.query_params.get("role", "").strip()
        status = self.request.query_params.get("status", "").strip()
        verification = self.request.query_params.get("verification", "").strip()

        if search:
            qs = qs.filter(
                models.Q(email__icontains=search)
                | models.Q(first_name__icontains=search)
                | models.Q(last_name__icontains=search)
            )
        if role == "buyer":
            qs = qs.filter(is_buyer=True)
        elif role == "seller":
            qs = qs.filter(is_seller=True)
        elif role == "staff":
            qs = qs.filter(is_staff=True)

        if status:
            qs = qs.filter(account_status=status)

        if verification == "verified":
            qs = qs.filter(is_verified=True, seller_profile__verification_status="verified")
        elif verification == "pending":
            qs = qs.filter(seller_profile__verification_status="pending")
        elif verification == "unverified":
            qs = qs.filter(is_verified=False).exclude(seller_profile__verification_status="pending")
        elif verification == "rejected":
            qs = qs.filter(is_verified=False, seller_profile__verification_status="unverified")

        return qs.order_by("-date_joined")


class AdminUserDetailView(generics.RetrieveAPIView):
    """Full user detail with wallet, demands, offers, escrows. Staff only."""
    queryset = User.objects.all()
    serializer_class = AdminUserDetailSerializer
    permission_classes = (permissions.IsAuthenticated, HasStaffPermission)
    required_staff_permission = "view_users"


class AdminUserVerifyView(generics.GenericAPIView):
    permission_classes = (permissions.IsAuthenticated, HasStaffPermission)
    required_staff_permission = "user_actions"

    def post(self, request, pk, *args, **kwargs):
        try:
            user = User.objects.get(pk=pk)
        except User.DoesNotExist:
            raise ValidationError({"id": "User not found."})
        user.is_verified = True
        user.save(update_fields=("is_verified",))
        log_audit(request.user, "verified", "user", target_user=user,
                   resource_type="user", resource_id=user.pk, description=f"User {user.email} verified",
                   request=request)
        return Response(AdminUserDetailSerializer(user, context={"request": request}).data)


class AdminUserSuspendView(generics.GenericAPIView):
    permission_classes = (permissions.IsAuthenticated, HasStaffPermission)
    required_staff_permission = "user_actions"

    def post(self, request, pk, *args, **kwargs):
        try:
            user = User.objects.get(pk=pk)
        except User.DoesNotExist:
            raise ValidationError({"id": "User not found."})
        if user.account_status == User.AccountStatus.BANNED:
            raise ValidationError({"status": "Cannot suspend a banned user."})
        user.account_status = User.AccountStatus.SUSPENDED
        user.is_active = False
        user.suspended_until = None
        user.suspension_source = ""
        user.status_changed_at = timezone.now()
        user.status_changed_by = request.user
        user.save(update_fields=("account_status", "is_active", "suspended_until", "suspension_source", "status_changed_at", "status_changed_by"))
        Notification.objects.create(
            recipient=user, type=Notification.Type.ACCOUNT_SUSPENDED,
            title="Account Suspended",
            message="Your account has been suspended. Contact customer care at care@domain.com or call 07069952176.",
            reference_id=user.pk,
        )
        for token in OutstandingToken.objects.filter(user=user):
            BlacklistedToken.objects.get_or_create(token=token)
        log_audit(request.user, "suspended", "user", target_user=user,
                   resource_type="user", resource_id=user.pk, description=f"User {user.email} suspended",
                   request=request)
        return Response(AdminUserDetailSerializer(user, context={"request": request}).data)


class AdminUserBanView(generics.GenericAPIView):
    permission_classes = (permissions.IsAuthenticated, HasStaffPermission)
    required_staff_permission = "user_actions"

    def post(self, request, pk, *args, **kwargs):
        try:
            user = User.objects.get(pk=pk)
        except User.DoesNotExist:
            raise ValidationError({"id": "User not found."})
        user.account_status = User.AccountStatus.BANNED
        user.is_active = False
        user.suspended_until = None
        user.suspension_source = ""
        user.status_changed_at = timezone.now()
        user.status_changed_by = request.user
        user.save(update_fields=("account_status", "is_active", "suspended_until", "suspension_source", "status_changed_at", "status_changed_by"))
        Notification.objects.create(
            recipient=user, type=Notification.Type.ACCOUNT_BANNED,
            title="Account Banned",
            message="Your account has been banned. Please contact support for assistance.",
            reference_id=user.pk,
        )
        for token in OutstandingToken.objects.filter(user=user):
            BlacklistedToken.objects.get_or_create(token=token)
        log_audit(request.user, "banned", "user", target_user=user,
                   resource_type="user", resource_id=user.pk, description=f"User {user.email} banned",
                   request=request)
        return Response(AdminUserDetailSerializer(user, context={"request": request}).data)


class AdminUserReactivateView(generics.GenericAPIView):
    permission_classes = (permissions.IsAuthenticated, HasStaffPermission)
    required_staff_permission = "user_actions"

    def post(self, request, pk, *args, **kwargs):
        try:
            user = User.objects.get(pk=pk)
        except User.DoesNotExist:
            raise ValidationError({"id": "User not found."})
        user.account_status = User.AccountStatus.ACTIVE
        user.is_active = True
        user.suspended_until = None
        user.suspension_source = ""
        user.status_changed_at = timezone.now()
        user.status_changed_by = request.user
        user.save(update_fields=("account_status", "is_active", "suspended_until", "suspension_source", "status_changed_at", "status_changed_by"))
        log_audit(request.user, "reactivated", "user", target_user=user,
                   resource_type="user", resource_id=user.pk, description=f"User {user.email} reactivated",
                   request=request)
        return Response(AdminUserDetailSerializer(user, context={"request": request}).data)


class AdminBulkActionView(generics.GenericAPIView):
    permission_classes = (permissions.IsAuthenticated, HasStaffPermission)
    required_staff_permission = "user_actions"

    def post(self, request, *args, **kwargs):
        serializer = BulkActionSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user_ids = serializer.validated_data["user_ids"]
        action = serializer.validated_data["action"]
        reason = serializer.validated_data.get("reason", "")

        users = User.objects.filter(pk__in=user_ids)
        now = timezone.now()
        action_map = {
            "verify": {"is_verified": True},
            "suspend": {
                "account_status": User.AccountStatus.SUSPENDED,
                "is_active": False,
                "suspended_until": None,
                "suspension_source": "",
                "status_changed_at": now,
                "status_changed_by": request.user,
            },
            "ban": {
                "account_status": User.AccountStatus.BANNED,
                "is_active": False,
                "suspended_until": None,
                "suspension_source": "",
                "status_changed_at": now,
                "status_changed_by": request.user,
            },
            "reactivate": {
                "account_status": User.AccountStatus.ACTIVE,
                "is_active": True,
                "suspended_until": None,
                "suspension_source": "",
                "status_changed_at": now,
                "status_changed_by": request.user,
            },
        }
        updates = action_map[action]
        for user in users:
            for key, val in updates.items():
                setattr(user, key, val)
        User.objects.bulk_update(users, list(updates.keys()))

        for u in users:
            log_audit(request.user, f"bulk_{action}", "user", target_user=u,
                       resource_type="user", resource_id=u.pk, description=f"Bulk {action}: {u.email}",
                       request=request)
            if action in ("suspend", "ban"):
                is_suspend = action == "suspend"
                Notification.objects.create(
                    recipient=u,
                    type=Notification.Type.ACCOUNT_SUSPENDED if is_suspend else Notification.Type.ACCOUNT_BANNED,
                    title="Account Suspended" if is_suspend else "Account Banned",
                    message=(
                        "Your account has been suspended. Contact customer care at care@domain.com or call 07069952176."
                        if is_suspend else
                        "Your account has been banned. Please contact support for assistance."
                    ),
                    reference_id=u.pk,
                )
                for token in OutstandingToken.objects.filter(user=u):
                    BlacklistedToken.objects.get_or_create(token=token)

        return Response({"updated": users.count()})


class AdminUserExportView(AdminExportMixin, views.APIView):
    permission_classes = (permissions.IsAuthenticated, HasStaffPermission)
    required_staff_permission = "view_users"
    export_model = User
    export_fields = ["id", "email", "first_name", "last_name", "is_buyer", "is_seller", "is_staff", "account_status", "is_verified", "date_joined", "last_login"]
    export_headers = ["ID", "Email", "First Name", "Last Name", "Buyer", "Seller", "Staff", "Status", "Verified", "Joined", "Last Login"]
    export_filename = "users"

    def filter_export_queryset(self, qs, request):
        from django.db import models as m
        search = request.query_params.get("search", "").strip()
        if search:
            qs = qs.filter(m.Q(email__icontains=search) | m.Q(first_name__icontains=search) | m.Q(last_name__icontains=search))
        role = request.query_params.get("role", "").strip()
        if role == "buyer":
            qs = qs.filter(is_buyer=True)
        elif role == "seller":
            qs = qs.filter(is_seller=True)
        elif role == "staff":
            qs = qs.filter(is_staff=True)
        status = request.query_params.get("status", "").strip()
        if status:
            qs = qs.filter(account_status=status)
        verification = request.query_params.get("verification", "").strip()
        if verification == "verified":
            qs = qs.filter(is_verified=True)
        elif verification == "pending":
            qs = qs.filter(is_verified=False)
        return qs.order_by("-date_joined")
