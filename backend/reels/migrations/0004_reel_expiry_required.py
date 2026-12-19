from datetime import timedelta

from django.db import migrations, models
from django.db.models import F


def backfill_reel_expirations(apps, schema_editor):
    Reel = apps.get_model("reels", "Reel")
    Reel.objects.filter(expires_at__isnull=True).update(
        expires_at=F("created_at") + timedelta(hours=24),
    )


class Migration(migrations.Migration):

    dependencies = [
        ("platform_settings", "0004_reel_expiry_setting"),
        ("reels", "0003_reelcomment_reelcommentaccess_reel_expires_at_and_more"),
    ]

    operations = [
        migrations.RunPython(
            backfill_reel_expirations,
            migrations.RunPython.noop,
        ),
        migrations.AlterField(
            model_name="reel",
            name="expires_at",
            field=models.DateTimeField(),
        ),
    ]
