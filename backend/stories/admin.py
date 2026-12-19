from django.contrib import admin
from django.utils import timezone

from .models import Story, StoryHide, StoryMedia, StoryReaction, StoryReport, StoryView


class StoryMediaInline(admin.TabularInline):
    model = StoryMedia
    extra = 0


@admin.register(Story)
class StoryAdmin(admin.ModelAdmin):
    list_display = (
        "id", "creator", "demand", "moderation_status", "is_deleted",
        "created_at", "expires_at", "is_live",
    )
    list_filter = ("moderation_status", "is_deleted")
    search_fields = ("creator__email", "demand__title", "body")
    date_hierarchy = "created_at"
    inlines = (StoryMediaInline,)
    actions = ("suspend_stories", "restore_stories")

    @admin.display(boolean=True, description="Live")
    def is_live(self, obj):
        return (
            not obj.is_deleted
            and obj.moderation_status == Story.ModerationStatus.APPROVED
            and obj.expires_at > timezone.now()
        )

    @admin.action(description="Suspend selected Stories")
    def suspend_stories(self, request, queryset):
        updated = queryset.update(moderation_status=Story.ModerationStatus.SUSPENDED)
        self.message_user(request, f"{updated} Story(ies) suspended.")

    @admin.action(description="Restore selected Stories to approved")
    def restore_stories(self, request, queryset):
        updated = queryset.update(moderation_status=Story.ModerationStatus.APPROVED)
        self.message_user(request, f"{updated} Story(ies) restored.")


@admin.register(StoryReport)
class StoryReportAdmin(admin.ModelAdmin):
    list_display = (
        "id", "story", "reporter", "reason", "status", "reviewed_by",
        "reviewed_at", "created_at",
    )
    list_filter = ("status", "reason")
    search_fields = ("story__creator__email", "reporter__email", "details")
    actions = ("mark_reviewed", "mark_actioned")

    @admin.action(description="Mark reports reviewed")
    def mark_reviewed(self, request, queryset):
        updated = queryset.update(
            status=StoryReport.Status.REVIEWED,
            reviewed_at=timezone.now(),
            reviewed_by=request.user,
        )
        self.message_user(request, f"{updated} report(s) reviewed.")

    @admin.action(description="Mark reports actioned")
    def mark_actioned(self, request, queryset):
        updated = queryset.update(
            status=StoryReport.Status.ACTIONED,
            reviewed_at=timezone.now(),
            reviewed_by=request.user,
        )
        self.message_user(request, f"{updated} report(s) actioned.")


admin.site.register(StoryView)
admin.site.register(StoryReaction)
admin.site.register(StoryHide)
