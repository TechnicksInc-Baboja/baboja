from django.contrib import admin

from .models import (
    BuyerRequest,
    BuyerRequestImage,
    Category,
    Escrow,
    Notification,
    NotificationPreference,
    Offer,
    OfferAttachment,
    Order,
    SellerReport,
    CategoryAttribute,
)


class BuyerRequestAdmin(admin.ModelAdmin):
    list_display = ("title", "buyer", "category", "status", "urgency", "budget", "created_at")
    list_filter = ("status", "urgency", "category")
    search_fields = ("title", "description", "buyer__email")


class OfferAdmin(admin.ModelAdmin):
    list_display = ("id", "buyer_request", "seller", "offered_price", "status", "created_at")
    list_filter = ("status",)
    search_fields = ("seller__email", "buyer_request__title")


class OrderAdmin(admin.ModelAdmin):
    list_display = ("id", "order_number", "buyer", "seller", "offer", "status", "created_at")
    list_filter = ("status",)
    search_fields = ("order_number", "buyer__email", "seller__email")


class CategoryAdmin(admin.ModelAdmin):
    list_display = ("name", "parent", "display_order", "is_active", "created_at")
    list_filter = ("is_active",)
    search_fields = ("name", "slug", "description")
    list_editable = ("display_order", "is_active")
    ordering = ("name", "id")
    autocomplete_fields = ("parent",)
    prepopulated_fields = {"slug": ("name",)}

    def has_delete_permission(self, request, obj=None):
        return False


@admin.register(CategoryAttribute)
class CategoryAttributeAdmin(admin.ModelAdmin):
    list_display = ("name", "category", "data_type", "is_required", "is_active", "display_order")
    list_filter = ("data_type", "is_required", "is_active")
    search_fields = ("name", "key", "category__name")
    list_editable = ("is_required", "is_active", "display_order")
    autocomplete_fields = ("category",)

    def has_delete_permission(self, request, obj=None):
        return False


admin.site.register(Category, CategoryAdmin)
admin.site.register(BuyerRequest, BuyerRequestAdmin)
admin.site.register(BuyerRequestImage)
admin.site.register(Offer, OfferAdmin)
admin.site.register(OfferAttachment)
admin.site.register(Order, OrderAdmin)
admin.site.register(Escrow)
admin.site.register(Notification)
admin.site.register(NotificationPreference)
admin.site.register(SellerReport)
