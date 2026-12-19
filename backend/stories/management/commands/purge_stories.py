from django.core.management.base import BaseCommand

from stories.cleanup import DEFAULT_RETENTION_DAYS, purge_expired_stories


class Command(BaseCommand):
    help = (
        "Delete Stories that expired more than --days days ago. Expiry itself "
        "is enforced at read time; this is housekeeping only."
    )

    def add_arguments(self, parser):
        parser.add_argument(
            "--days", type=int, default=DEFAULT_RETENTION_DAYS,
            help="Retention window after expiry (default 30 days).",
        )

    def handle(self, *args, **options):
        count = purge_expired_stories(retention_days=options["days"])
        self.stdout.write(self.style.SUCCESS(f"Purged {count} expired Story(ies)."))
