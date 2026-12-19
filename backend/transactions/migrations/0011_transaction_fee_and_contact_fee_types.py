from decimal import Decimal

from django.db import migrations, models


BUYER_PREFIX = "BUYER_CONTACT_FEE_"
CONTACT_PREFIX = "CONTACT_FEE_"


def forwards(apps, schema_editor):
    Transaction = apps.get_model("transactions", "Transaction")

    Transaction.objects.filter(
        type="admin_debit", reference__startswith=BUYER_PREFIX,
    ).update(type="contact_fee_debit")
    Transaction.objects.filter(
        type="admin_debit", reference__startswith=CONTACT_PREFIX,
    ).update(type="contact_fee_debit")
    Transaction.objects.filter(
        type="admin_credit", reference__startswith=BUYER_PREFIX,
    ).update(type="contact_fee_credit")
    Transaction.objects.filter(
        type="admin_credit", reference__startswith=CONTACT_PREFIX,
    ).update(type="contact_fee_credit")


def backwards(apps, schema_editor):
    Transaction = apps.get_model("transactions", "Transaction")
    Transaction.objects.filter(type="contact_fee_debit").update(type="admin_debit")
    Transaction.objects.filter(type="contact_fee_credit").update(type="admin_credit")


class Migration(migrations.Migration):

    dependencies = [
        ("transactions", "0010_unique_deposit_reference"),
    ]

    operations = [
        migrations.AddField(
            model_name="transaction",
            name="fee",
            field=models.DecimalField(
                max_digits=12, decimal_places=2, default=Decimal("0.00")
            ),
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
                    ("commission", "Commission"),
                    ("admin_credit", "Admin Credit"),
                    ("admin_debit", "Admin Debit"),
                    ("contact_fee_debit", "Contact Fee"),
                    ("contact_fee_credit", "Contact Fee Received"),
                ],
                max_length=20,
            ),
        ),
        migrations.RunPython(forwards, backwards),
    ]
