from datetime import timedelta

from django.core.management.base import BaseCommand
from django.utils import timezone

from marketplace.models import Notification
from transactions.models import SellerContactAccess


class Command(BaseCommand):
    help = "Notify sellers whose contact access expires within the next 24 hours"

    def handle(self, *args, **options):
        now = timezone.now()
        window_end = now + timedelta(hours=24)
        expiring = SellerContactAccess.objects.filter(
            expires_at__gt=now,
            expires_at__lte=window_end,
        ).select_related("seller").order_by("seller", "-expires_at")

        notified = 0
        seen_sellers = set()
        for access in expiring:
            if access.seller_id in seen_sellers:
                continue
            seen_sellers.add(access.seller_id)

            has_renewed = SellerContactAccess.objects.filter(
                seller=access.seller, expires_at__gt=window_end
            ).exists()
            if has_renewed:
                continue

            Notification.objects.create(
                recipient=access.seller,
                type=Notification.Type.CONTACT_FEE_EXPIRING,
                title="Contact Access Expiring Soon",
                message=(
                    f"Your buyer contact access expires in less than 24 hours. "
                    f"Renew now to continue contacting buyers without interruption."
                ),
                reference_id=access.id,
            )
            notified += 1

        self.stdout.write(self.style.SUCCESS(f"Sent {notified} expiry notification(s)"))
