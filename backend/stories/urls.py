from django.urls import path

from .views import (
    StoryDetailView,
    StoryHideView,
    StoryListCreateView,
    StoryMediaFileView,
    StoryMineView,
    StoryReactionView,
    StoryReportView,
    StoryViewCreateView,
)

urlpatterns = [
    path("", StoryListCreateView.as_view(), name="story-list"),
    path("mine/", StoryMineView.as_view(), name="story-mine"),
    path("media/<int:pk>/", StoryMediaFileView.as_view(), name="story-media"),
    path("<int:pk>/", StoryDetailView.as_view(), name="story-detail"),
    path("<int:pk>/view/", StoryViewCreateView.as_view(), name="story-view"),
    path("<int:pk>/react/", StoryReactionView.as_view(), name="story-reaction"),
    path("<int:pk>/hide/", StoryHideView.as_view(), name="story-hide"),
    path("<int:pk>/report/", StoryReportView.as_view(), name="story-report"),
]
