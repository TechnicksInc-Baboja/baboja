from django.db import models, transaction
from django.utils import timezone
from rest_framework import generics, permissions, status, views
from rest_framework.response import Response

from common.export_mixin import AdminExportMixin

from .audit import log_audit
from .models import StaffActivityLog, StaffPermission, StaffPermissionAssignment, StaffProfile, User
from .permissions import HasStaffPermission, STAFF_ALLOWED_PERMISSIONS
from .serializers_admin_staff import (
    AdminStaffCreateSerializer,
    AdminStaffDetailSerializer,
    AdminStaffListSerializer,
    AdminStaffToggleActiveSerializer,
    AdminStaffUpdateSerializer,
    AdminStaffStatsSerializer,
    StaffActivityLogSerializer,
    StaffPermissionSerializer,
)


def _grant_role_permissions(staff_profile):
    if staff_profile.role == StaffProfile.Role.CHIEF:
        perms = StaffPermission.objects.all()
    elif staff_profile.role == StaffProfile.Role.STAFF:
        perms = StaffPermission.objects.filter(codename__in=STAFF_ALLOWED_PERMISSIONS)
    else:
        return
    assignments = [
        StaffPermissionAssignment(staff_profile=staff_profile, permission=p, granted_by=staff_profile.assigned_by)
        for p in perms
    ]
    StaffPermissionAssignment.objects.bulk_create(assignments, ignore_conflicts=True)


def _log_staff_action(staff, action, performed_by, resource_type="", resource_id=None, description=""):
    StaffActivityLog.objects.create(
        staff=staff, action=action, resource_type=resource_type,
        resource_id=resource_id, description=description, performed_by=performed_by,
    )
    StaffProfile.objects.filter(pk=staff.pk).update(
        last_activity_at=timezone.now(),
    )


class AdminStaffStatsView(views.APIView):
    permission_classes = (permissions.IsAuthenticated, HasStaffPermission)
    required_staff_permission = "view_dashboard"

    def get(self, request):
        total = StaffProfile.objects.count()
        active = StaffProfile.objects.filter(is_active=True).count()
        inactive = total - active
        role_counts = {}
        for role_choice in StaffProfile.Role.choices:
            code = role_choice[0]
            cnt = StaffProfile.objects.filter(role=code).count()
            if cnt:
                role_counts[code] = cnt
        data = AdminStaffStatsSerializer({"total": total, "active": active, "inactive": inactive, "role_counts": role_counts}).data
        return Response(data)


class AdminStaffListView(generics.ListCreateAPIView):
    permission_classes = (permissions.IsAuthenticated, HasStaffPermission)
    required_staff_permission = "manage_staff"
    serializer_class = AdminStaffListSerializer

    def get_queryset(self):
        qs = StaffProfile.objects.select_related("user").prefetch_related("permissions").all()
        search = self.request.query_params.get("search")
        if search:
            qs = qs.filter(
                models.Q(user__email__icontains=search) |
                models.Q(user__first_name__icontains=search) |
                models.Q(user__last_name__icontains=search)
            )
        role = self.request.query_params.get("role")
        if role:
            qs = qs.filter(role=role)
        is_active = self.request.query_params.get("is_active")
        if is_active is not None:
            qs = qs.filter(is_active=is_active.lower() == "true")
        ordering = self.request.query_params.get("ordering", "-assigned_at")
        return qs.order_by(ordering)

    @transaction.atomic
    def perform_create(self, serializer):
        user_id = serializer.validated_data["user_id"]
        role = serializer.validated_data["role"]
        department = serializer.validated_data.get("department", "")
        user = User.objects.get(id=user_id)
        user.is_staff = True
        user.save()
        staff = StaffProfile.objects.create(
            user=user, role=role, department=department,
            assigned_by=self.request.user,
        )
        _grant_role_permissions(staff)
        _log_staff_action(staff, "created", self.request.user, description=f"Staff {user.email} created with role {role}")
        log_audit(self.request.user, "created", "staff", target_user=user,
                   resource_type="staff", resource_id=staff.pk, resource_ref=user.email,
                   description=f"Staff {user.email} created with role {role}", request=self.request)
        return staff

    def create(self, request, *args, **kwargs):
        s = AdminStaffCreateSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        try:
            staff = self.perform_create(s)
        except Exception as e:
            return Response({"detail": str(e)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(AdminStaffDetailSerializer(staff, context={"request": request}).data, status=status.HTTP_201_CREATED)


class AdminStaffDetailView(generics.RetrieveUpdateAPIView):
    permission_classes = (permissions.IsAuthenticated, HasStaffPermission)
    required_staff_permission = "manage_staff"
    queryset = StaffProfile.objects.select_related("user", "assigned_by").prefetch_related("permissions__permission", "activity_logs__staff__user", "activity_logs__performed_by").all()
    lookup_url_kwarg = "pk"

    def get_serializer_class(self):
        if self.request.method in ("PUT", "PATCH"):
            return AdminStaffUpdateSerializer
        return AdminStaffDetailSerializer

    @transaction.atomic
    def perform_update(self, serializer):
        staff = self.get_object()
        data = serializer.validated_data
        changes = []
        if "role" in data and data["role"] != staff.role:
            old_role = staff.get_role_display()
            staff.role = data["role"]
            changes.append(f"role {old_role} → {staff.get_role_display()}")
            staff.permissions.all().delete()
            _grant_role_permissions(staff)
        if "department" in data:
            staff.department = data["department"]
            changes.append("department updated")
        staff.save()
        if changes:
            _log_staff_action(staff, "updated", self.request.user, description="; ".join(changes))
            log_audit(self.request.user, "updated", "staff", target_user=staff.user,
                       resource_type="staff", resource_id=staff.pk, resource_ref=staff.user.email,
                       description="; ".join(changes), request=self.request)
        return staff


class AdminStaffToggleActiveView(generics.GenericAPIView):
    permission_classes = (permissions.IsAuthenticated, HasStaffPermission)
    required_staff_permission = "manage_staff"
    queryset = StaffProfile.objects.all()
    lookup_url_kwarg = "pk"

    @transaction.atomic
    def post(self, request, *args, **kwargs):
        staff = self.get_object()
        s = AdminStaffToggleActiveSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        if not staff.is_active and staff.role not in StaffProfile.FUNCTIONAL_ROLES:
            return Response(
                {"detail": "Assign the Chief or Staff role before reactivating this account."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        staff.is_active = not staff.is_active
        staff.save(update_fields=("is_active",))
        action = "activated" if staff.is_active else "deactivated"
        _log_staff_action(staff, action, request.user, description=s.validated_data["note"])
        log_audit(request.user, action, "staff", target_user=staff.user,
                   resource_type="staff", resource_id=staff.pk, resource_ref=staff.user.email,
                   description=s.validated_data["note"], request=request)
        return Response({"detail": f"Staff {action}.", "is_active": staff.is_active})


class AdminStaffAssignPermissionsView(generics.GenericAPIView):
    permission_classes = (permissions.IsAuthenticated, HasStaffPermission)
    required_staff_permission = "manage_staff"
    queryset = StaffProfile.objects.all()
    lookup_url_kwarg = "pk"

    def post(self, request, *args, **kwargs):
        return Response(
            {"detail": "Custom permissions are disabled; access is determined by role."},
            status=status.HTTP_405_METHOD_NOT_ALLOWED,
        )


class AdminStaffActivityLogView(generics.ListAPIView):
    permission_classes = (permissions.IsAuthenticated, HasStaffPermission)
    required_staff_permission = "view_activity_logs"
    serializer_class = StaffActivityLogSerializer
    queryset = StaffActivityLog.objects.select_related("staff__user", "performed_by").all().order_by("-created_at")


class AdminStaffPermissionListView(generics.ListAPIView):
    permission_classes = (permissions.IsAuthenticated, HasStaffPermission)
    required_staff_permission = "manage_staff"
    serializer_class = StaffPermissionSerializer
    pagination_class = None
    queryset = StaffPermission.objects.all().order_by("group", "codename")


class AdminStaffExportView(AdminExportMixin, views.APIView):
    permission_classes = (permissions.IsAuthenticated, HasStaffPermission)
    required_staff_permission = "manage_staff"
    export_model = StaffProfile
    export_fields = ["id", "user__email", "user__first_name", "user__last_name", "role", "department", "is_active", "assigned_at"]
    export_headers = ["ID", "Email", "First Name", "Last Name", "Role", "Department", "Active", "Assigned At"]
    export_filename = "staff"

    def filter_export_queryset(self, qs, request):
        search = request.query_params.get("search", "").strip()
        if search:
            qs = qs.filter(
                models.Q(user__email__icontains=search) |
                models.Q(user__first_name__icontains=search) |
                models.Q(user__last_name__icontains=search)
            )
        role = request.query_params.get("role", "").strip()
        if role:
            qs = qs.filter(role=role)
        is_active = request.query_params.get("is_active", "").strip()
        if is_active:
            qs = qs.filter(is_active=is_active.lower() == "true")
        return qs.order_by("-assigned_at")
