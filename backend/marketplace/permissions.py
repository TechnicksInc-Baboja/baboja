from rest_framework.permissions import BasePermission, IsAuthenticatedOrReadOnly, SAFE_METHODS

from accounts.permissions import IsChief, has_staff_permission


BUYER_REQUEST_CREATE_ERROR = "Only buyer accounts or authorized demand staff can create buyer requests."


def can_create_buyer_requests(user):
    return bool(
        user
        and user.is_authenticated
        and (
            user.is_buyer
            or has_staff_permission(user, "manage_demands")
        )
    )


class IsBuyerOrReadOnly(IsAuthenticatedOrReadOnly):
    """Public read access; demand creation is for buyers or authorized demand staff.

    Applied to buyer request creation so sellers are rejected at the
    permission layer (403) before any field validation runs.
    """

    message = BUYER_REQUEST_CREATE_ERROR

    def has_permission(self, request, view):
        if request.method in SAFE_METHODS:
            return True
        return can_create_buyer_requests(request.user)


class IsBuyerOfOrder(BasePermission):
    def has_object_permission(self, request, view, obj):
        order = obj if hasattr(obj, 'buyer') else getattr(obj, 'order', None)
        if not order:
            return False
        return order.buyer == request.user


class IsSellerOfOrder(BasePermission):
    def has_object_permission(self, request, view, obj):
        order = obj if hasattr(obj, 'seller') else getattr(obj, 'order', None)
        if not order:
            return False
        return order.seller == request.user


class IsPartyToOrder(BasePermission):
    def has_object_permission(self, request, view, obj):
        order = obj if hasattr(obj, 'buyer') else getattr(obj, 'order', None)
        if not order:
            return False
        return order.buyer == request.user or order.seller == request.user


class IsAdminUser(IsChief):
    """Compatibility name for admin routes that now require Chief access."""
