import re

from django.conf import settings
from django.contrib import admin
from django.http import Http404, JsonResponse
from django.urls import path, include, re_path
from django.views.static import serve as static_serve


def health_check(request):
    return JsonResponse({"status": "ok"})


def serve_public_media(request, path):
    """Never expose private files through the public media tree.

    Message attachments, dispute evidence, Story media and Reel video/posters
    are served exclusively by signed API endpoints. Other media (avatars,
    demand photos) keeps working as before. These prefixes must also be kept
    off the CDN/nginx media route in production.
    """
    private_prefixes = (
        "message_attachments/", "dispute_evidence/", "stories/", "reels/",
    )
    if path.startswith(private_prefixes):
        raise Http404()
    return static_serve(request, path, document_root=settings.MEDIA_ROOT)


urlpatterns = [
    re_path(r"^health/?$", health_check, name="health"),
    path("admin/", admin.site.urls),
    path("api/matching/", include("apps.matching_engine.urls_consumer")),
    path("api/admin/", include("apps.matching_engine.urls_admin")),
    path("api/", include("marketplace.urls")),
    path("api/auth/", include("accounts.urls")),
    path("api/", include("accounts.urls_follows")),
    path("api/", include("transactions.urls")),
    path("api/", include("messaging.urls")),
    path("api/", include("disputes.urls")),
    path("api/", include("trust.urls")),
    path("api/", include("subscriptions.urls")),
    path("api/", include("procurement.urls")),
    path("api/", include("live.urls")),
    path("api/discovery/", include("discovery.urls")),
    path("api/stories/", include("stories.urls")),
    path("api/reels/", include("reels.urls")),
    path("api/admin/", include("platform_settings.urls")),
    path("api/admin/", include("discovery.urls_admin")),

    # Admin REST endpoints
    path("api/admin/users/", include("accounts.urls_admin")),
    path("api/admin/analytics/", include("accounts.urls_admin_analytics")),
    path("api/admin/audit-log/", include("accounts.urls_admin_audit")),
    path("api/admin/staff/", include("accounts.urls_admin_staff")),
    path("api/admin/wallets/", include("transactions.urls_admin")),
    path("api/admin/risk/", include("trust.urls_admin_risk")),
    path("api/admin/demands/", include("marketplace.urls_admin_demands")),
    path("api/admin/offers/", include("marketplace.urls_admin_offers")),
    path("api/admin/escrows/", include("marketplace.urls_admin_escrow")),
    path("api/admin/orders/", include("marketplace.urls_admin_orders")),
    path("api/admin/disputes/", include("disputes.urls_admin_disputes")),
]

if settings.DEBUG:
    media_prefix = settings.MEDIA_URL.lstrip("/")
    urlpatterns += [
        re_path(
            rf"^{re.escape(media_prefix)}(?P<path>.*)$",
            serve_public_media,
            name="public-media",
        )
    ]
