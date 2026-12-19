"""Phase 10 (J): permission separation for the admin matching control centre.

- Read-only analytics: `plain-perm:matching_engine.view_matching_analytics`
- Configuration changes: `matching_engine.configure_matching`
- Sensitive overrides:    `matching_engine.override_matching`

Superusers always pass. Non-superuser staff must have the permission
granted (Django group or user permissions) — regular staff access to
read-only data stays available via any of the three permissions.
"""
from rest_framework.permissions import BasePermission

from accounts.permissions import is_chief


PERM_CONFIGURE = "matching_engine.configure_matching"
PERM_OVERRIDE = "matching_engine.override_matching"
PERM_ANALYTICS = "matching_engine.view_matching_analytics"


def _has_any_perm(user, perms):
    if not (user and user.is_authenticated):
        return False
    if is_chief(user):
        return True
    if not user.is_staff:
        return False
    return any(user.has_perm(p) for p in perms)


class CanReadMatchingAnalytics(BasePermission):
    """Any admin authorised for matching data: analytics permission, or
    any configuration permission (they can naturally see what they can
    change)."""

    def has_permission(self, request, view):
        return _has_any_perm(
            request.user,
            (PERM_ANALYTICS, PERM_CONFIGURE, PERM_OVERRIDE),
        )


class CanConfigureMatching(BasePermission):
    """Can change matching configuration (weights, wave settings, toggles)."""

    def has_permission(self, request, view):
        return _has_any_perm(request.user, (PERM_CONFIGURE, PERM_OVERRIDE))


class CanOverrideMatching(BasePermission):
    """Elevated permission for sensitive overrides (threshold override,
    force restart, seller exclusion, manual trust edits, embedding
    regeneration, demand interventions)."""

    def has_permission(self, request, view):
        return _has_any_perm(request.user, (PERM_OVERRIDE,))
