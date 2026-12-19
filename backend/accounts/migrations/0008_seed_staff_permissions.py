from django.db import migrations

PERMISSIONS = [
    ("view_dashboard", "View Dashboard", "Access the admin dashboard", "general"),
    ("view_users", "View Users", "View user list and profiles", "users"),
    ("manage_users", "Manage Users", "Create, edit, suspend, ban users", "users"),
    ("view_wallets", "View Wallets", "View wallet details and balances", "wallets"),
    ("manage_wallets", "Manage Wallets", "Adjust wallet balances, lock wallets", "wallets"),
    ("view_escrows", "View Escrows", "View escrow details", "escrows"),
    ("manage_escrows", "Manage Escrows", "Release, refund, or adjust escrows", "escrows"),
    ("view_disputes", "View Disputes", "View dispute cases", "disputes"),
    ("manage_disputes", "Manage Disputes", "Resolve, escalate, or close disputes", "disputes"),
    ("view_demands", "View Demands", "View buyer requests", "demands"),
    ("manage_demands", "Manage Demands", "Approve, reject, or edit demands", "demands"),
    ("view_offers", "View Offers", "View seller offers", "offers"),
    ("manage_offers", "Manage Offers", "Approve, reject, or edit offers", "offers"),
    ("view_risk", "View Risk", "View risk profiles and alerts", "risk"),
    ("manage_risk", "Manage Risk", "Take action on risk profiles", "risk"),
    ("manage_staff", "Manage Staff", "Create, edit, disable staff accounts", "staff"),
    ("view_reports", "View Reports", "Access platform reports and analytics", "reports"),
    ("view_activity_logs", "View Activity Logs", "View admin activity audit trail", "audit"),
    ("user_actions", "User Actions", "Verify, suspend, ban, reactivate users", "users"),
    ("view_transactions", "View Transactions", "View financial transactions", "transactions"),
]


def seed_permissions(apps, schema_editor):
    StaffPermission = apps.get_model("accounts", "StaffPermission")
    for codename, label, description, group in PERMISSIONS:
        StaffPermission.objects.get_or_create(
            codename=codename,
            defaults={"label": label, "description": description, "group": group},
        )


def reverse_permissions(apps, schema_editor):
    StaffPermission = apps.get_model("accounts", "StaffPermission")
    StaffPermission.objects.filter(codename__in=[p[0] for p in PERMISSIONS]).delete()


class Migration(migrations.Migration):
    dependencies = [
        ("accounts", "0007_staff_management_models"),
    ]
    operations = [
        migrations.RunPython(seed_permissions, reverse_permissions),
    ]
