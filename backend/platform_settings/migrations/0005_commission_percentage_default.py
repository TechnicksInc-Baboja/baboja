from django.db import migrations


def update_provisional_commission_default(apps, schema_editor):
    PlatformSetting = apps.get_model("platform_settings", "PlatformSetting")
    for setting in PlatformSetting.objects.filter(
        key="platform_commission_percent",
    ):
        if setting.value == "1.00":
            setting.value = "2.00"
            setting.save(update_fields=["value"])


class Migration(migrations.Migration):

    dependencies = [
        ("platform_settings", "0004_reel_expiry_setting"),
    ]

    operations = [
        migrations.RunPython(
            update_provisional_commission_default,
            migrations.RunPython.noop,
        ),
    ]
