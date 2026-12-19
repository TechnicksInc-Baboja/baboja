from django.db import migrations, models
from django.db.models import F, Q, Value, When, Case


def reconcile_wallet_restrictions(apps, schema_editor):
    Wallet = apps.get_model("transactions", "Wallet")
    database = schema_editor.connection.alias
    wallets = Wallet.objects.using(database)

    for status, marker in (
        ("locked", "locked_at"),
        ("frozen", "frozen_at"),
        ("withdrawals_suspended", "withdrawals_suspended_at"),
    ):
        wallets.filter(status=status, **{f"{marker}__isnull": True}).update(
            **{marker: F("updated_at")}
        )

    wallets.filter(
        Q(locked_at__isnull=False)
        | Q(frozen_at__isnull=False)
        | Q(withdrawals_suspended_at__isnull=False)
    ).update(
        status=Case(
            When(locked_at__isnull=False, then=Value("locked")),
            When(frozen_at__isnull=False, then=Value("frozen")),
            When(withdrawals_suspended_at__isnull=False, then=Value("withdrawals_suspended")),
            default=Value("active"),
            output_field=models.CharField(max_length=22),
        )
    )


class Migration(migrations.Migration):

    dependencies = [
        ("transactions", "0017_withdrawal_otp_state"),
    ]

    operations = [
        migrations.RunPython(reconcile_wallet_restrictions, migrations.RunPython.noop),
    ]
