from django.db import migrations


def create_reel_expiry_setting(apps, schema_editor):
    PlatformSetting = apps.get_model("platform_settings", "PlatformSetting")
    PlatformSetting.objects.get_or_create(
        key="reel_expiry_hours",
        defaults={
            "value": 24,
            "value_type": "decimal",
            "label": "Reel Expiry Duration (Hours)",
        },
    )


class Migration(migrations.Migration):

    dependencies = [
        ("platform_settings", "0003_set_currency_to_ngn"),
    ]

    operations = [
        migrations.RunPython(
            create_reel_expiry_setting,
            migrations.RunPython.noop,
        ),
    ]
