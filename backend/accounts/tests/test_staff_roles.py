from django.contrib.auth import get_user_model
from rest_framework import permissions
from rest_framework.response import Response
from rest_framework.test import APIRequestFactory, APITestCase, force_authenticate
from rest_framework.views import APIView

from accounts.models import StaffPermission, StaffPermissionAssignment, StaffProfile
from accounts.permissions import HasStaffPermission, IsSuperuser

User = get_user_model()


class StaffRoleAccessTests(APITestCase):
    def setUp(self):
        self.admin = User.objects.create_user(
            email="chief@example.com",
            username="chief",
            password="testpass123",
            is_staff=True,
        )
        self.chief_profile = StaffProfile.objects.create(
            user=self.admin,
            role=StaffProfile.Role.CHIEF,
        )
        self.factory = APIRequestFactory()

    def make_staff(self, role, is_active=True):
        user = User.objects.create_user(
            email=f"{role}-{StaffProfile.objects.count()}@example.com",
            username=f"{role}-{StaffProfile.objects.count()}",
            password="testpass123",
            is_staff=True,
        )
        return StaffProfile.objects.create(user=user, role=role, is_active=is_active)

    def check_permission(self, profile, codename, role_permission=HasStaffPermission):
        class PermissionProbe(APIView):
            permission_classes = (permissions.IsAuthenticated, role_permission)
            required_staff_permission = codename

            def get(self, request):
                return Response({})

        request = self.factory.get("/")
        force_authenticate(request, user=profile.user)
        return PermissionProbe.as_view()(request).status_code

    def test_chief_has_full_access_and_inactive_chief_does_not(self):
        self.assertEqual(self.check_permission(self.chief_profile, "manage_wallets"), 200)
        self.assertEqual(
            self.check_permission(self.chief_profile, "finalize_withdrawals", IsSuperuser),
            200,
        )

        self.chief_profile.is_active = False
        self.chief_profile.save(update_fields=("is_active",))
        self.admin.refresh_from_db()
        self.assertEqual(self.check_permission(self.chief_profile, "manage_wallets"), 403)

    def test_staff_is_limited_to_client_operations_even_with_extra_assignments(self):
        profile = self.make_staff(StaffProfile.Role.STAFF)
        wallet_permission, _ = StaffPermission.objects.get_or_create(
            codename="manage_wallets",
            defaults={"label": "Manage Wallets"},
        )
        StaffPermissionAssignment.objects.create(
            staff_profile=profile,
            permission=wallet_permission,
            granted_by=self.admin,
        )

        self.assertEqual(self.check_permission(profile, "manage_disputes"), 200)
        self.assertEqual(self.check_permission(profile, "manage_wallets"), 403)
        self.assertEqual(
            self.check_permission(profile, "manage_wallets", IsSuperuser),
            403,
        )
        self.assertEqual(self.check_permission(profile, None), 403)

    def test_legacy_roles_cannot_use_assigned_permissions(self):
        profile = self.make_staff(StaffProfile.Role.MODERATOR)
        permission, _ = StaffPermission.objects.get_or_create(
            codename="manage_disputes",
            defaults={"label": "Manage Disputes"},
        )
        StaffPermissionAssignment.objects.create(
            staff_profile=profile,
            permission=permission,
            granted_by=self.admin,
        )

        self.assertEqual(self.check_permission(profile, "manage_disputes"), 403)

    def test_staff_creation_accepts_only_functional_roles_and_role_defaults(self):
        candidate = User.objects.create_user(
            email="new-staff@example.com",
            username="new-staff",
            password="testpass123",
        )
        self.client.force_authenticate(user=self.admin)

        legacy_response = self.client.post(
            "/api/admin/staff/",
            {"user_id": candidate.id, "role": "moderator"},
            format="json",
        )
        self.assertEqual(legacy_response.status_code, 400)

        custom_permissions_response = self.client.post(
            "/api/admin/staff/",
            {"user_id": candidate.id, "role": "staff", "permission_ids": [1]},
            format="json",
        )
        self.assertEqual(custom_permissions_response.status_code, 400)

        response = self.client.post(
            "/api/admin/staff/",
            {"user_id": candidate.id, "role": "staff"},
            format="json",
        )
        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual(response.data["role"], StaffProfile.Role.STAFF)

    def test_staff_cannot_manage_staff_and_custom_permissions_endpoint_is_disabled(self):
        profile = self.make_staff(StaffProfile.Role.STAFF)
        candidate = User.objects.create_user(
            email="another-user@example.com",
            username="another-user",
            password="testpass123",
        )
        self.client.force_authenticate(user=profile.user)

        create_response = self.client.post(
            "/api/admin/staff/",
            {"user_id": candidate.id, "role": "staff"},
            format="json",
        )
        self.assertEqual(create_response.status_code, 403)

        self.client.force_authenticate(user=self.admin)
        permissions_response = self.client.post(
            f"/api/admin/staff/{profile.id}/permissions/",
            {"permission_ids": []},
            format="json",
        )
        self.assertEqual(permissions_response.status_code, 405)

    def test_legacy_staff_must_be_reassigned_before_reactivation(self):
        profile = self.make_staff(StaffProfile.Role.FINANCE_OFFICER, is_active=False)
        self.client.force_authenticate(user=self.admin)

        response = self.client.post(
            f"/api/admin/staff/{profile.id}/toggle-active/",
            {"note": "Reactivating legacy account"},
            format="json",
        )
        self.assertEqual(response.status_code, 400)
        profile.refresh_from_db()
        self.assertFalse(profile.is_active)
