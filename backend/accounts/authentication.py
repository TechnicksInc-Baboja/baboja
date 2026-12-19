from rest_framework.exceptions import AuthenticationFailed
from rest_framework_simplejwt.authentication import JWTAuthentication

from marketplace.nonpayment import restore_nonpayment_suspension_if_expired

from .models import User


class AccountStatusJWTAuthentication(JWTAuthentication):
    def authenticate(self, request):
        result = super().authenticate(request)
        if result is not None:
            user, _ = result
            restore_nonpayment_suspension_if_expired(user)
            if user.account_status == User.AccountStatus.BANNED:
                raise AuthenticationFailed(
                    "Your account has been banned. Please contact support for assistance."
                )
            if user.account_status == User.AccountStatus.SUSPENDED:
                raise AuthenticationFailed(
                    "Your account has been suspended."
                )
        return result
