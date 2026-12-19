from django.urls import path

from .views_admin import (
    AdminWalletAnalyticsView,
    AdminWalletCreditView,
    AdminWalletDebitView,
    AdminWalletDetailView,
    AdminWalletEnableWithdrawalsView,
    AdminWalletExportView,
    AdminWalletFreezeView,
    AdminWalletListView,
    AdminWalletLockView,
    AdminWalletSettingsView,
    AdminWalletSuspendWithdrawalsView,
    AdminWalletUnfreezeView,
    AdminWalletUnlockView,
    AdminWalletWithdrawalFinalizeOtpView,
    AdminWalletWithdrawalResendOtpView,
)

urlpatterns = [
    path("", AdminWalletListView.as_view(), name="admin-wallet-list"),
    path("export/", AdminWalletExportView.as_view(), name="admin-wallet-export"),
    path("analytics/", AdminWalletAnalyticsView.as_view(), name="admin-wallet-analytics"),
    path("settings/", AdminWalletSettingsView.as_view(), name="admin-wallet-settings"),
    path("<int:pk>/", AdminWalletDetailView.as_view(), name="admin-wallet-detail"),
    path("<int:pk>/lock/", AdminWalletLockView.as_view(), name="admin-wallet-lock"),
    path("<int:pk>/unlock/", AdminWalletUnlockView.as_view(), name="admin-wallet-unlock"),
    path("<int:pk>/freeze/", AdminWalletFreezeView.as_view(), name="admin-wallet-freeze"),
    path("<int:pk>/unfreeze/", AdminWalletUnfreezeView.as_view(), name="admin-wallet-unfreeze"),
    path("<int:pk>/suspend-withdrawals/", AdminWalletSuspendWithdrawalsView.as_view(), name="admin-wallet-suspend-withdrawals"),
    path("<int:pk>/enable-withdrawals/", AdminWalletEnableWithdrawalsView.as_view(), name="admin-wallet-enable-withdrawals"),
    path("<int:pk>/credit/", AdminWalletCreditView.as_view(), name="admin-wallet-credit"),
    path("<int:pk>/debit/", AdminWalletDebitView.as_view(), name="admin-wallet-debit"),
    path(
        "<int:wallet_id>/withdrawals/<int:transaction_id>/finalize-otp/",
        AdminWalletWithdrawalFinalizeOtpView.as_view(),
        name="admin-wallet-finalize-otp",
    ),
    path(
        "<int:wallet_id>/withdrawals/<int:transaction_id>/resend-otp/",
        AdminWalletWithdrawalResendOtpView.as_view(),
        name="admin-wallet-resend-otp",
    ),
]
