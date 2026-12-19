from django.urls import path

from .views import (
    BuyerContactAccessView,
    BuyerPayContactFeeView,
    PaystackCallbackView,
    PaystackWebhookView,
    SellerContactAccessView,
    SellerPayContactFeeView,
    TransactionListView,
    WalletDepositView,
    WalletDetailView,
    WalletVerifyView,
    WalletWithdrawView,
)

urlpatterns = [
    path("wallet/", WalletDetailView.as_view(), name="wallet-detail"),
    path("wallet/deposit/", WalletDepositView.as_view(), name="wallet-deposit"),
    path("wallet/verify/", WalletVerifyView.as_view(), name="wallet-verify"),
    path("wallet/withdraw/", WalletWithdrawView.as_view(), name="wallet-withdraw"),
    path("transactions/", TransactionListView.as_view(), name="transaction-list"),
    path("seller/contact-access/", SellerContactAccessView.as_view(), name="seller-contact-access"),
    path("seller/pay-contact-fee/", SellerPayContactFeeView.as_view(), name="seller-pay-contact-fee"),
    path("buyer/contact-access/", BuyerContactAccessView.as_view(), name="buyer-contact-access"),
    path("buyer/pay-contact-fee/", BuyerPayContactFeeView.as_view(), name="buyer-pay-contact-fee"),
    path("paystack/callback/", PaystackCallbackView.as_view(), name="paystack-callback"),
    path("paystack/webhook/", PaystackWebhookView.as_view(), name="paystack-webhook"),
]
