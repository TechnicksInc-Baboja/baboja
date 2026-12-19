from django.core.management.base import BaseCommand

from platform_settings.models import PlatformSetting

INITIAL_SETTINGS = [
    {
        "key": "platform_commission_fee",
        "value": "1.00",
        "value_type": "decimal",
        "label": "Platform Commission Fee",
    },
    {
        "key": "platform_currency",
        "value": "NGN",
        "value_type": "string",
        "label": "Default Platform Currency",
    },
    {
        "key": "platform_name",
        "value": "BuyerDriven",
        "value_type": "string",
        "label": "Platform Name",
    },
    {
        "key": "wallet_contact_fee",
        "value": "500.00",
        "value_type": "decimal",
        "label": "Seller Contact Fee",
    },
    {
        "key": "wallet_contact_duration_days",
        "value": "3",
        "value_type": "decimal",
        "label": "Contact Access Duration (Days)",
    },
    {
        "key": "wallet_contact_fee_recipient",
        "value": "aaronicks@gmail.com",
        "value_type": "string",
        "label": "Contact Fee Recipient Email",
    },
    {
        "key": "story_expiry_hours",
        "value": "24",
        "value_type": "decimal",
        "label": "Story Expiry Duration (Hours)",
    },
]


class Command(BaseCommand):
    help = "Seed initial platform settings"

    def handle(self, *args, **options):
        created = 0
        updated = 0
        for data in INITIAL_SETTINGS:
            obj, was_created = PlatformSetting.objects.get_or_create(
                key=data["key"],
                defaults=data,
            )
            if was_created:
                created += 1
            else:
                changed = False
                for field in ("value", "value_type", "label"):
                    if getattr(obj, field) != data[field]:
                        setattr(obj, field, data[field])
                        changed = True
                if changed:
                    obj.save()
                    updated += 1

        self.stdout.write(self.style.SUCCESS(
            f"Settings seeded: {created} created, {updated} updated"
        ))
