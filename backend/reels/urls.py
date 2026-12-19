from django.urls import path

from .views import (
    ReelCommentAccessView,
    ReelCommentListCreateView,
    ReelDetailView,
    ReelLikeView,
    ReelListCreateView,
    ReelMediaFileView,
    ReelMineView,
    ReelReportView,
    ReelSaveView,
    ReelShareView,
    ReelThumbnailView,
    ReelViewCreateView,
)

urlpatterns = [
    path("", ReelListCreateView.as_view(), name="reel-list"),
    path("mine/", ReelMineView.as_view(), name="reel-mine"),
    path("comment-access/", ReelCommentAccessView.as_view(), name="reel-comment-access"),
    path("media/<int:pk>/<str:kind>/", ReelMediaFileView.as_view(), name="reel-media"),
    path("<int:pk>/comments/", ReelCommentListCreateView.as_view(), name="reel-comments"),
    path("<int:pk>/", ReelDetailView.as_view(), name="reel-detail"),
    path("<int:pk>/thumbnail/", ReelThumbnailView.as_view(), name="reel-thumbnail"),
    path("<int:pk>/view/", ReelViewCreateView.as_view(), name="reel-view"),
    path("<int:pk>/like/", ReelLikeView.as_view(), name="reel-like"),
    path("<int:pk>/save/", ReelSaveView.as_view(), name="reel-save"),
    path("<int:pk>/share/", ReelShareView.as_view(), name="reel-share"),
    path("<int:pk>/report/", ReelReportView.as_view(), name="reel-report"),
]
