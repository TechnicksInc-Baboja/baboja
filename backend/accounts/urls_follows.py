from django.urls import path

from .views import (BuyerFollowersListView, FollowersListView, FollowingListView,
                    FollowToggleView, SellerFollowersListView)

urlpatterns = [
    path("follows/toggle/", FollowToggleView.as_view(), name="follow-toggle"),
    path("follows/followers/", FollowersListView.as_view(), name="follow-followers"),
    path("follows/following/", FollowingListView.as_view(), name="follow-following"),
    path("buyers/<int:pk>/followers/", BuyerFollowersListView.as_view(),
         name="buyer-followers"),
    path("sellers/<int:pk>/followers/", SellerFollowersListView.as_view(),
         name="seller-followers"),
]
