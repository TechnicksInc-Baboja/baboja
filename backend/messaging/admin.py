from django.contrib import admin

from .models import CallRestriction, CallSession, Conversation, Message

admin.site.register(Conversation)
admin.site.register(Message)


@admin.register(CallRestriction)
class CallRestrictionAdmin(admin.ModelAdmin):
    list_display = ("id", "user", "imposed_by", "is_active", "expires_at", "created_at", "lifted_at")
    list_filter = ("is_active", "created_at", "expires_at")
    search_fields = ("user__email", "imposed_by__email", "reason")
    readonly_fields = tuple(field.name for field in CallRestriction._meta.fields)

    def has_add_permission(self, request):
        return False

    def has_delete_permission(self, request, obj=None):
        return False


@admin.register(CallSession)
class CallSessionAdmin(admin.ModelAdmin):
    list_display = ("id", "conversation", "initiator", "recipient", "mode", "status", "created_at", "ended_at")
    list_filter = ("mode", "status", "created_at")
    search_fields = ("initiator__email", "recipient__email", "conversation__id")
    exclude = ("offer", "answer")
    readonly_fields = tuple(
        field.name for field in CallSession._meta.fields
        if field.name not in ("offer", "answer")
    )

    def has_add_permission(self, request):
        return False
