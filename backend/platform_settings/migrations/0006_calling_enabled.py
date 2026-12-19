from django.db import migrations


def create_calling_setting(apps, schema_editor):
    PlatformSetting = apps.get_model("platform_settings", "PlatformSetting")
    PlatformSetting.objects.get_or_create(
        key="calling_enabled",
        defaults={
            "value": True,
            "value_type": "boolean",
            "label": "In-App Voice and Video Calls",
        },
    )


class Migration(migrations.Migration):

    dependencies = [
        ("platform_settings", "0005_commission_percentage_default"),
    ]

    operations = [
        migrations.RunPython(create_calling_setting, migrations.RunPython.noop),
    ]
