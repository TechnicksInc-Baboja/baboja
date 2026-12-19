from django.contrib import admin

from .models import SellerContactAccess, Transaction, Wallet, WalletAuditLog


class WalletAdmin(admin.ModelAdmin):
    list_display = ("id", "user", "balance", "status", "created_at")
    list_filter = ("status",)
    search_fields = ("user__email", "user__username")
    readonly_fields = ("balance", "created_at", "updated_at")


class TransactionAdmin(admin.ModelAdmin):
    list_display = ("id", "wallet", "type", "amount", "status", "created_at")
    list_filter = ("type", "status")
    search_fields = ("reference", "wallet__user__email")


class WalletAuditLogAdmin(admin.ModelAdmin):
    list_display = ("id", "wallet", "action", "performed_by", "created_at")
    list_filter = ("action",)
    search_fields = ("wallet__user__email", "reason")
    readonly_fields = ("wallet", "action", "reason", "previous_balance", "new_balance", "performed_by", "created_at")

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False


admin.site.register(Wallet, WalletAdmin)
admin.site.register(Transaction, TransactionAdmin)
admin.site.register(WalletAuditLog, WalletAuditLogAdmin)


class SellerContactAccessAdmin(admin.ModelAdmin):
    list_display = ("id", "seller", "amount_paid", "expires_at", "is_active")
    list_filter = ("expires_at",)
    search_fields = ("seller__email", "seller__username")
    readonly_fields = ("seller", "paid_at", "expires_at", "amount_paid")

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False


admin.site.register(SellerContactAccess, SellerContactAccessAdmin)
