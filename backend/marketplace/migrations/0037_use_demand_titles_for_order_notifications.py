from django.db import migrations
from django.db.models import OuterRef, Subquery


ORDER_NOTIFICATION_TYPES = (
    "offer_accepted",
    "escrow_funded",
    "escrow_released",
    "escrow_refunded",
    "order_shipped",
    "order_delivered",
    "dispute_opened",
    "escrow_verify_pending",
    "escrow_verified",
    "escrow_under_review",
    "escrow_settled",
    "escrow_cancelled",
    "buyer_verified",
    "seller_verified",
    "verification_expired",
)


def use_demand_titles(apps, schema_editor):
    database = schema_editor.connection.alias
    Notification = apps.get_model("marketplace", "Notification")
    Order = apps.get_model("marketplace", "Order")
    demand_title = (
        Order.objects.using(database)
        .filter(pk=OuterRef("reference_id"), buyer_request__title__gt="")
        .values("buyer_request__title")[:1]
    )

    Notification.objects.using(database).filter(
        type__in=ORDER_NOTIFICATION_TYPES,
        reference_id__isnull=False,
    ).annotate(
        resolved_demand_title=Subquery(demand_title),
    ).filter(
        resolved_demand_title__isnull=False,
    ).update(
        title=Subquery(demand_title),
    )


class Migration(migrations.Migration):

    dependencies = [
        ("marketplace", "0036_alter_notification_type"),
    ]

    operations = [
        migrations.RunPython(use_demand_titles, migrations.RunPython.noop),
    ]
