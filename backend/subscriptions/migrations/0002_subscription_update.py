from django.db import migrations, models


def backfill_status(apps, schema_editor):
    SellerSubscription = apps.get_model("subscriptions", "SellerSubscription")
    for sub in SellerSubscription.objects.all().iterator():
        sub.status = "active" if sub.is_active else "expired"
        sub.save(update_fields=("status",))


class Migration(migrations.Migration):

    dependencies = [
        ("subscriptions", "0001_initial"),
    ]

    operations = [
        migrations.AddField(
            model_name="subscriptionplan",
            name="description",
            field=models.TextField(blank=True),
        ),
        migrations.AddField(
            model_name="sellersubscription",
            name="status",
            field=models.CharField(
                choices=[("active", "Active"), ("expired", "Expired"), ("cancelled", "Cancelled")],
                default="active",
                max_length=20,
            ),
        ),
        migrations.RunPython(backfill_status, migrations.RunPython.noop),
        migrations.RemoveField(
            model_name="sellersubscription",
            name="is_active",
        ),
        migrations.RemoveField(
            model_name="sellersubscription",
            name="payment_status",
        ),
    ]
