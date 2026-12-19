from django.db import migrations


def remove_messaging_access_settings(apps, schema_editor):
    PlatformSetting = apps.get_model("platform_settings", "PlatformSetting")
    PlatformSetting.objects.filter(
        key__in=["messaging_access_fee", "messaging_access_duration_days", "messaging_access_enabled"]
    ).delete()


class Migration(migrations.Migration):

    dependencies = [
        ("platform_settings", "0001_initial"),
    ]

    operations = [
        migrations.RunPython(remove_messaging_access_settings),
    ]
