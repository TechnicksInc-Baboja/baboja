from django.apps import AppConfig


class DiscoveryAppConfig(AppConfig):
    default_auto_field = "django.db.models.BigAutoField"
    name = "discovery"
    verbose_name = "Discovery"

    def ready(self):
        from . import signals  # noqa: F401
