from channels.db import database_sync_to_async
from django.contrib.auth.models import AnonymousUser
from rest_framework.exceptions import AuthenticationFailed

from accounts.authentication import AccountStatusJWTAuthentication
from accounts.models import User
from marketplace.nonpayment import restore_nonpayment_suspension_if_expired


@database_sync_to_async
def _authenticate_access_token(token):
    authentication = AccountStatusJWTAuthentication()
    validated_token = authentication.get_validated_token(token)
    user = authentication.get_user(validated_token)
    restore_nonpayment_suspension_if_expired(user)
    if user.account_status != User.AccountStatus.ACTIVE:
        raise AuthenticationFailed("This account cannot use calling.")
    return user, int(validated_token["exp"])


class JWTAuthMiddleware:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        protocols = scope.get("subprotocols", ())
        token = protocols[1] if len(protocols) == 2 and protocols[0] == "jwt" else None
        authenticated_scope = dict(scope)
        authenticated_scope["user"] = AnonymousUser()

        if token:
            try:
                user, expires_at = await _authenticate_access_token(token)
            except AuthenticationFailed:
                pass
            else:
                authenticated_scope["user"] = user
                authenticated_scope["jwt_expires_at"] = expires_at

        return await self.app(authenticated_scope, receive, send)
