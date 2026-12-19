from django.db import migrations, models


def migrate_transaction_data(apps, schema_editor):
    Transaction = apps.get_model("transactions", "Transaction")
    for t in Transaction.objects.all().iterator():
        t.status = "completed"
        if t.reference_id:
            t.reference = str(t.reference_id)
        if t.type == "escrow_fund":
            t.type = "escrow_lock"
        elif t.type == "escrow_refund":
            t.type = "refund"
        t.save(update_fields=("status", "reference", "type"))


class Migration(migrations.Migration):

    dependencies = [
        ("transactions", "0001_initial"),
    ]

    operations = [
        migrations.AddField(
            model_name="transaction",
            name="reference",
            field=models.CharField(blank=True, max_length=50),
        ),
        migrations.AddField(
            model_name="transaction",
            name="status",
            field=models.CharField(
                choices=[("completed", "Completed"), ("pending", "Pending"), ("failed", "Failed")],
                default="completed",
                max_length=20,
            ),
        ),
        migrations.RunPython(migrate_transaction_data, migrations.RunPython.noop),
        migrations.RemoveField(
            model_name="transaction",
            name="reference_id",
        ),
        migrations.RemoveField(
            model_name="transaction",
            name="description",
        ),
        migrations.AlterField(
            model_name="transaction",
            name="type",
            field=models.CharField(
                choices=[
                    ("deposit", "Deposit"),
                    ("withdrawal", "Withdrawal"),
                    ("escrow_lock", "Escrow Lock"),
                    ("escrow_release", "Escrow Release"),
                    ("refund", "Refund"),
                ],
                max_length=20,
            ),
        ),
    ]
