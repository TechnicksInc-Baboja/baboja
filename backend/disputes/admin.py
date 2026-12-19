from django.contrib import admin

from .models import Dispute, DisputeEvidence


class DisputeEvidenceInline(admin.TabularInline):
    model = DisputeEvidence
    extra = 0


class DisputeAdmin(admin.ModelAdmin):
    list_display = ("id", "order", "raised_by", "reason", "status", "created_at")
    list_filter = ("status",)
    search_fields = ("reason", "description", "order__id", "raised_by__email")
    inlines = (DisputeEvidenceInline,)


admin.site.register(Dispute, DisputeAdmin)
admin.site.register(DisputeEvidence)
