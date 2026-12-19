from django.db import migrations
from django.db.models import F


def backfill_split_settlement_reporting(apps, schema_editor):
    database = schema_editor.connection.alias
    Dispute = apps.get_model("disputes", "Dispute")
    Order = apps.get_model("marketplace", "Order")
    Escrow = apps.get_model("marketplace", "Escrow")

    split_disputes = (
        Dispute.objects.using(database)
        .filter(
            status="resolved",
            resolution_type="split",
            settled_amount_buyer__isnull=False,
        )
        .values_list("order_id", "settled_amount_buyer")
    )
    for order_id, buyer_amount in split_disputes.iterator(chunk_size=1000):
        Order.objects.using(database).filter(
            pk=order_id,
            refund_amount__isnull=True,
        ).update(refund_amount=buyer_amount)

    Escrow.objects.using(database).filter(
        status="settled",
        settled_amount_buyer__isnull=False,
        released_at__isnull=True,
        settled_at__isnull=False,
    ).update(released_at=F("settled_at"))


class Migration(migrations.Migration):

    dependencies = [
        ("marketplace", "0039_add_nonpayment_policy"),
        ("disputes", "0004_alter_disputeevidence_file"),
    ]

    operations = [
        migrations.RunPython(
            backfill_split_settlement_reporting,
            migrations.RunPython.noop,
        ),
    ]
