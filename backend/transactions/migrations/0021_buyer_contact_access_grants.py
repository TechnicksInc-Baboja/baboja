from django.conf import settings
from django.db import migrations, models
import django.db.models.deletion
import django.utils.timezone


def migrate_platform_buyer_access(apps, schema_editor):
    database = schema_editor.connection.alias
    PlatformSetting = apps.get_model("platform_settings", "PlatformSetting")
    Transaction = apps.get_model("transactions", "Transaction")
    Notification = apps.get_model("marketplace", "Notification")
    BuyerContactAccessGrant = apps.get_model(
        "transactions", "BuyerContactAccessGrant",
    )
    user_app, user_model_name = settings.AUTH_USER_MODEL.split(".")
    User = apps.get_model(user_app, user_model_name)

    raw_user_id = (
        PlatformSetting.objects.using(database)
        .filter(key="platform_wallet_user_id")
        .values_list("value", flat=True)
        .first()
    )
    if raw_user_id in (None, ""):
        raw_user_id = getattr(settings, "PLATFORM_WALLET_USER_ID", None)
    try:
        platform_user_id = int(raw_user_id) if raw_user_id not in (None, "") else None
    except (TypeError, ValueError):
        platform_user_id = None

    if not platform_user_id:
        recipient_email = (
            PlatformSetting.objects.using(database)
            .filter(key="wallet_contact_fee_recipient")
            .values_list("value", flat=True)
            .first()
        ) or getattr(settings, "CONTACT_FEE_RECIPIENT_EMAIL", None) or "aaronicks@gmail.com"
        platform_user_id = (
            User.objects.using(database)
            .filter(email__iexact=recipient_email)
            .values_list("id", flat=True)
            .first()
        )
    if not platform_user_id:
        return

    purchases = (
        Transaction.objects.using(database)
        .filter(
            wallet__user_id=platform_user_id,
            type="contact_fee_debit",
            status="completed",
            buyer_contact_access_expires_at__isnull=False,
        )
        .select_related("wallet")
        .order_by("pk")
    )
    grant_rows = []
    transaction_ids = []
    for purchase in purchases.iterator(chunk_size=1000):
        if not purchase.reference.startswith("BUYER_CONTACT_FEE_"):
            continue
        matching_credit = Transaction.objects.using(database).filter(
            type="contact_fee_credit",
            status="completed",
            reference=f"{purchase.reference}_RECIP",
        ).exists()
        if matching_credit:
            continue

        grant_rows.append(BuyerContactAccessGrant(
            buyer_id=purchase.wallet.user_id,
            expires_at=purchase.buyer_contact_access_expires_at,
            created_at=purchase.created_at,
        ))
        transaction_ids.append(purchase.pk)
        if len(grant_rows) == 1000:
            BuyerContactAccessGrant.objects.using(database).bulk_create(
                grant_rows, batch_size=1000,
            )
            Transaction.objects.using(database).filter(
                pk__in=transaction_ids,
            ).delete()
            Notification.objects.using(database).filter(
                type="transaction_activity",
                reference_id__in=transaction_ids,
            ).delete()
            grant_rows.clear()
            transaction_ids.clear()

    if grant_rows:
        BuyerContactAccessGrant.objects.using(database).bulk_create(
            grant_rows, batch_size=1000,
        )
        Transaction.objects.using(database).filter(pk__in=transaction_ids).delete()
        Notification.objects.using(database).filter(
            type="transaction_activity",
            reference_id__in=transaction_ids,
        ).delete()


class Migration(migrations.Migration):

    dependencies = [
        ("transactions", "0020_snapshot_buyer_contact_expiry"),
        ("platform_settings", "0005_commission_percentage_default"),
        ("marketplace", "0001_initial"),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.CreateModel(
            name="BuyerContactAccessGrant",
            fields=[
                (
                    "id",
                    models.BigAutoField(
                        auto_created=True,
                        primary_key=True,
                        serialize=False,
                        verbose_name="ID",
                    ),
                ),
                ("expires_at", models.DateTimeField()),
                ("created_at", models.DateTimeField(default=django.utils.timezone.now)),
                (
                    "buyer",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.CASCADE,
                        related_name="buyer_contact_access_grants",
                        to=settings.AUTH_USER_MODEL,
                    ),
                ),
            ],
            options={
                "ordering": ("-created_at", "-id"),
            },
        ),
        migrations.RunPython(
            migrate_platform_buyer_access,
            migrations.RunPython.noop,
        ),
    ]
