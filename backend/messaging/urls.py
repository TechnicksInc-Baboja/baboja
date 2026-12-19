from django.urls import path

from .views import (
    ConversationAcceptView,
    ConversationCreateView,
    ConversationDetailView,
    ConversationListView,
    ConversationRejectView,
    ConversationTypingView,
    ConversationUnreadCountView,
    MessageAttachmentView,
    MessageListCreateView,
)
from .call_views import (
    CallAnswerView,
    CallConfigurationView,
    CallDetailView,
    CallEndView,
    CallHistoryView,
    IncomingCallsView,
    CallSignalView,
    ConversationCallView,
)
from .admin_call_views import (
    AdminCallDetailView,
    AdminCallListView,
    AdminCallOverviewView,
    AdminCallRestrictionLiftView,
    AdminCallRestrictionsView,
)

urlpatterns = [
    path("admin/calls/overview/", AdminCallOverviewView.as_view(), name="admin-call-overview"),
    path("admin/calls/restrictions/", AdminCallRestrictionsView.as_view(), name="admin-call-restrictions"),
    path("admin/calls/restrictions/<int:pk>/lift/", AdminCallRestrictionLiftView.as_view(), name="admin-call-restriction-lift"),
    path("admin/calls/<int:pk>/", AdminCallDetailView.as_view(), name="admin-call-detail"),
    path("admin/calls/", AdminCallListView.as_view(), name="admin-call-list"),
    path("conversations/", ConversationListView.as_view(), name="conversation-list"),
    path("conversations/create/", ConversationCreateView.as_view(), name="conversation-create"),
    path("conversations/unread-count/", ConversationUnreadCountView.as_view(), name="conversation-unread-count"),
    path("conversations/<int:pk>/", ConversationDetailView.as_view(), name="conversation-detail"),
    path("conversations/<int:pk>/accept/", ConversationAcceptView.as_view(), name="conversation-accept"),
    path("conversations/<int:pk>/reject/", ConversationRejectView.as_view(), name="conversation-reject"),
    path("conversations/<int:pk>/typing/", ConversationTypingView.as_view(), name="conversation-typing"),
    path("conversations/<int:pk>/messages/", MessageListCreateView.as_view(), name="conversation-messages"),
    path("messages/attachments/<int:pk>/", MessageAttachmentView.as_view(), name="message-attachment"),
    path("calls/config/", CallConfigurationView.as_view(), name="call-configuration"),
    path("calls/incoming/", IncomingCallsView.as_view(), name="incoming-calls"),
    path("calls/history/", CallHistoryView.as_view(), name="call-history"),
    path("conversations/<int:conversation_id>/calls/", ConversationCallView.as_view(), name="conversation-calls"),
    path("calls/<int:call_id>/", CallDetailView.as_view(), name="call-detail"),
    path("calls/<int:call_id>/answer/", CallAnswerView.as_view(), name="call-answer"),
    path("calls/<int:call_id>/signals/", CallSignalView.as_view(), name="call-signals"),
    path("calls/<int:call_id>/end/", CallEndView.as_view(), name="call-end"),
]
