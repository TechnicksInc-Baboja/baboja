from django.urls import path

from .views import LiveSessionDetailView, LiveSessionListCreateView

urlpatterns = [
    path("live-sessions/", LiveSessionListCreateView.as_view(), name="live-session-list"),
    path("live-sessions/<int:pk>/", LiveSessionDetailView.as_view(), name="live-session-detail"),
]
