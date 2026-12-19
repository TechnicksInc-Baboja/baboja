from rest_framework.permissions import BasePermission


STAFF_ALLOWED_PERMISSIONS = frozenset({
    "view_dashboard",
    "view_users",
    "manage_users",
    "view_disputes",
    "manage_disputes",
    "view_demands",
    "manage_demands",
    "view_offers",
    "manage_offers",
    "view_reports",
    "view_activity_logs",
    "user_actions",
    "view_transactions",
    "moderate_content",
    "view_calls",
})


def is_chief(user):
    if not (user and user.is_authenticated):
        return False
    if user.is_superuser:
        return True
    try:
        profile = user.staff_profile
    except user.__class__.staff_profile.RelatedObjectDoesNotExist:
        return False
    return profile.is_active and profile.role == profile.Role.CHIEF


def has_staff_permission(user, codename):
    if is_chief(user):
        return True
    if not (user and user.is_authenticated):
        return False
    try:
        profile = user.staff_profile
    except user.__class__.staff_profile.RelatedObjectDoesNotExist:
        return False
    if not profile.is_active:
        return False
    return (
        profile.role == profile.Role.STAFF
        and codename in STAFF_ALLOWED_PERMISSIONS
    )


class IsChief(BasePermission):
    def has_permission(self, request, view):
        return is_chief(request.user)


class IsSuperuser(IsChief):
    """Keep the legacy permission name while granting Chief-equivalent access."""


class HasStaffPermission(BasePermission):
    def has_permission(self, request, view):
        return has_staff_permission(
            request.user,
            getattr(view, "required_staff_permission", None),
        )
