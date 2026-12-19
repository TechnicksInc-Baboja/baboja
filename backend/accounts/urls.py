from django.urls import path

from .views import (
    BuyerProfileView,
    GoogleLoginView,
    LoginView,
    LogoutView,
    PasswordResetConfirmView,
    PasswordResetRequestView,
    PresenceView,
    ProfileAvatarView,
    ProfileView,
    RegisterView,
    SellerProfileView,
    ThrottledTokenRefreshView,
)

urlpatterns = [
    path("google/", GoogleLoginView.as_view(), name="auth-google"),
    path("register/", RegisterView.as_view(), name="auth-register"),
    path("login/", LoginView.as_view(), name="auth-login"),
    path("token/refresh/", ThrottledTokenRefreshView.as_view(), name="token-refresh"),
    path("forgot-password/", PasswordResetRequestView.as_view(), name="auth-forgot-password"),
    path("reset-password/", PasswordResetConfirmView.as_view(), name="auth-reset-password"),
    path("logout/", LogoutView.as_view(), name="auth-logout"),
    path("presence/", PresenceView.as_view(), name="auth-presence"),
    path("profile/", ProfileView.as_view(), name="auth-profile"),
    path("profile/avatar/", ProfileAvatarView.as_view(), name="auth-profile-avatar"),
    path("profile/buyer/", BuyerProfileView.as_view(), name="auth-profile-buyer"),
    path("profile/seller/", SellerProfileView.as_view(), name="auth-profile-seller"),
]
