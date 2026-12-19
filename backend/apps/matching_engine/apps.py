from django.apps import AppConfig


class MatchingEngineConfig(AppConfig):
    name = "apps.matching_engine"
    verbose_name = "Matching Engine"

    def ready(self):
        from .signals import connect_signals
        connect_signals()
