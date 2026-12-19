from django.core.management.base import BaseCommand

from reels.cleanup import purge_expired_reels


class Command(BaseCommand):
    help = "Permanently delete expired Reels and their uploaded media."

    def handle(self, *args, **options):
        count = purge_expired_reels()
        self.stdout.write(self.style.SUCCESS(f"Purged {count} expired Reel(s)."))
