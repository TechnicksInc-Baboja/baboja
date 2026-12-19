from django.db import migrations


def set_currency_to_ngn(apps, schema_editor):
    PlatformSetting = apps.get_model("platform_settings", "PlatformSetting")
    PlatformSetting.objects.filter(key="platform_currency").update(value="NGN")


class Migration(migrations.Migration):

    dependencies = [
        ("platform_settings", "0002_remove_messaging_access_settings"),
    ]

    operations = [
        migrations.RunPython(set_currency_to_ngn),
    ]
