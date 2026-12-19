from django.contrib import admin

from .models import SellerSubscription, SubscriptionPlan

admin.site.register(SubscriptionPlan)
admin.site.register(SellerSubscription)
