from django.db import migrations, models


def backfill_order_numbers(apps, schema_editor):
    Order = apps.get_model("marketplace", "Order")
    for order in Order.objects.all().iterator():
        order.order_number = f"ORD-{100000 + order.id}"
        order.save(update_fields=("order_number",))


class Migration(migrations.Migration):

    dependencies = [
        ("marketplace", "0002_alter_buyerrequest_status_alter_buyerrequest_urgency"),
    ]

    operations = [
        migrations.AddField(
            model_name="order",
            name="order_number",
            field=models.CharField(max_length=20, unique=True, null=True, blank=True),
        ),
        migrations.RunPython(backfill_order_numbers, migrations.RunPython.noop),
        migrations.AlterField(
            model_name="order",
            name="order_number",
            field=models.CharField(max_length=20, unique=True, editable=False),
        ),
        migrations.AlterField(
            model_name="order",
            name="status",
            field=models.CharField(
                choices=[
                    ("pending", "Pending"),
                    ("processing", "Processing"),
                    ("shipped", "Shipped"),
                    ("delivered", "Delivered"),
                    ("completed", "Completed"),
                    ("cancelled", "Cancelled"),
                ],
                default="pending",
                max_length=20,
            ),
        ),
    ]
