from django.urls import path

from .views import SellerSubscriptionListCreateView, SubscriptionPlanListView

urlpatterns = [
    path("plans/", SubscriptionPlanListView.as_view(), name="plan-list"),
    path("subscriptions/", SellerSubscriptionListCreateView.as_view(), name="subscription-list"),
]
