from django.contrib import admin

from .models import (BuyerProfile, Follow, SellerCategoryCapacity, SellerProfile,
                     User, UserBlock)

from marketplace.models import Category


class SellerCategoryCapacityInline(admin.TabularInline):
    model = SellerCategoryCapacity
    extra = 0
    autocomplete_fields = ("category",)


class UserAdmin(admin.ModelAdmin):
    list_display = ("email", "is_buyer", "is_seller", "is_verified", "is_active", "date_joined")
    search_fields = ("email", "username")
    list_filter = ("is_buyer", "is_seller", "is_verified", "is_active")


class SellerProfileAdmin(admin.ModelAdmin):
    list_display = ("user", "business_name", "verification_status", "availability")
    list_filter = ("verification_status", "availability", "supports_nationwide")
    search_fields = ("user__email", "business_name")
    autocomplete_fields = ("specializations", "secondary_categories")
    inlines = (SellerCategoryCapacityInline,)


class SellerCategoryCapacityAdmin(admin.ModelAdmin):
    list_display = ("seller_profile", "category", "max_supply_qty",
                    "min_order_qty", "available_qty")
    autocomplete_fields = ("seller_profile", "category")


admin.site.register(User, UserAdmin)
admin.site.register(BuyerProfile)
admin.site.register(SellerProfile, SellerProfileAdmin)
admin.site.register(SellerCategoryCapacity, SellerCategoryCapacityAdmin)


class UserBlockAdmin(admin.ModelAdmin):
    list_display = ("blocker", "blocked", "created_at")
    search_fields = ("blocker__email", "blocked__email")


admin.site.register(UserBlock, UserBlockAdmin)


class FollowAdmin(admin.ModelAdmin):
    list_display = ("follower", "following", "created_at")
    search_fields = ("follower__email", "following__email")


admin.site.register(Follow, FollowAdmin)
