"""
ASGI config for _reverse_ecommerce project.

It exposes the ASGI callable as a module-level variable named ``application``.

For more information on this file, see
https://docs.djangoproject.com/en/6.0/howto/deployment/asgi/
"""

import os

from channels.routing import ProtocolTypeRouter, URLRouter
from channels.security.websocket import AllowedHostsOriginValidator, OriginValidator
from django.conf import settings
from django.core.asgi import get_asgi_application

os.environ.setdefault("DJANGO_SETTINGS_MODULE", "_reverse_ecommerce.settings")

django_asgi_app = get_asgi_application()

from messaging.routing import websocket_urlpatterns
from messaging.websocket_auth import JWTAuthMiddleware

websocket_application = JWTAuthMiddleware(URLRouter(websocket_urlpatterns))
if settings.DEBUG:
    websocket_application = AllowedHostsOriginValidator(websocket_application)
else:
    websocket_application = OriginValidator(
        websocket_application,
        settings.CORS_ALLOWED_ORIGINS or [settings.FRONTEND_URL],
    )

application = ProtocolTypeRouter({
    "http": django_asgi_app,
    "websocket": websocket_application,
})
