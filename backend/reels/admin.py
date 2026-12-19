from django.contrib import admin
from django.utils import timezone

from .models import (
    Reel,
    ReelComment,
    ReelCommentAccess,
    ReelReaction,
    ReelReport,
    ReelSave,
    ReelShare,
    ReelView,
)


@admin.register(Reel)
class ReelAdmin(admin.ModelAdmin):
    list_display = (
        "id", "creator", "demand", "moderation_status", "is_deleted",
        "duration_ms", "created_at",
    )
    list_filter = ("moderation_status", "is_deleted")
    search_fields = ("creator__email", "demand__title", "caption")
    date_hierarchy = "created_at"
    actions = ("suspend_reels", "restore_reels")

    @admin.action(description="Suspend selected Reels")
    def suspend_reels(self, request, queryset):
        updated = queryset.update(moderation_status=Reel.ModerationStatus.SUSPENDED)
        self.message_user(request, f"{updated} Reel(s) suspended.")

    @admin.action(description="Restore selected Reels to approved")
    def restore_reels(self, request, queryset):
        updated = queryset.update(moderation_status=Reel.ModerationStatus.APPROVED)
        self.message_user(request, f"{updated} Reel(s) restored.")


@admin.register(ReelReport)
class ReelReportAdmin(admin.ModelAdmin):
    list_display = (
        "id", "reel", "reporter", "reason", "status", "reviewed_by",
        "reviewed_at", "created_at",
    )
    list_filter = ("status", "reason")
    search_fields = ("reel__creator__email", "reporter__email", "details")
    actions = ("mark_reviewed", "mark_actioned")

    @admin.action(description="Mark reports reviewed")
    def mark_reviewed(self, request, queryset):
        updated = queryset.update(
            status=ReelReport.Status.REVIEWED,
            reviewed_at=timezone.now(),
            reviewed_by=request.user,
        )
        self.message_user(request, f"{updated} report(s) reviewed.")

    @admin.action(description="Mark reports actioned")
    def mark_actioned(self, request, queryset):
        updated = queryset.update(
            status=ReelReport.Status.ACTIONED,
            reviewed_at=timezone.now(),
            reviewed_by=request.user,
        )
        self.message_user(request, f"{updated} report(s) actioned.")


admin.site.register(ReelView)
admin.site.register(ReelReaction)
admin.site.register(ReelSave)
admin.site.register(ReelShare)


@admin.register(ReelComment)
class ReelCommentAdmin(admin.ModelAdmin):
    list_display = ("id", "reel", "user", "created_at")
    search_fields = ("content", "user__email", "reel__creator__email")
    date_hierarchy = "created_at"


@admin.register(ReelCommentAccess)
class ReelCommentAccessAdmin(admin.ModelAdmin):
    list_display = ("id", "user", "amount_paid", "expires_at", "created_at")
    search_fields = ("user__email",)
    date_hierarchy = "created_at"
