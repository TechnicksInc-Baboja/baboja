from django.db import migrations, models
from django.db.models import Count


def dedupe_deposit_references(apps, schema_editor):
    """Keep one row per deposit reference before the unique constraint lands.

    Duplicate deposit rows can only come from the historic double-credit
    race. Renaming the extras keeps every row (and its amount) for audit,
    while the canonical row keeps the Paystack reference.
    """
    Transaction = apps.get_model("transactions", "Transaction")
    duplicates = (
        Transaction.objects.filter(type="deposit")
        .exclude(reference="")
        .values("reference")
        .annotate(row_count=Count("id"))
        .filter(row_count__gt=1)
    )
    for row in duplicates:
        reference = row["reference"]
        extras = Transaction.objects.filter(
            type="deposit", reference=reference
        ).order_by("created_at", "id")[1:]
        for extra in extras:
            suffix = f"-dup-{extra.pk}"
            extra.reference = reference[: 100 - len(suffix)] + suffix
            extra.save(update_fields=("reference",))


class Migration(migrations.Migration):

    dependencies = [
        ("transactions", "0009_transaction_mobile_return_url"),
    ]

    operations = [
        migrations.RunPython(dedupe_deposit_references, migrations.RunPython.noop),
        migrations.AddConstraint(
            model_name="transaction",
            constraint=models.UniqueConstraint(
                condition=models.Q(("type", "deposit")) & ~models.Q(("reference", "")),
                fields=("reference",),
                name="unique_nonblank_deposit_reference",
            ),
        ),
    ]
