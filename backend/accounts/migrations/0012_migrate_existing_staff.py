from django.db import migrations

SUPER_ADMIN_PERMISSIONS = [
    "view_dashboard", "view_users", "manage_users", "view_wallets", "manage_wallets",
    "view_escrows", "manage_escrows", "view_disputes", "manage_disputes",
    "view_demands", "manage_demands", "view_offers", "manage_offers",
    "view_risk", "manage_risk", "manage_staff", "view_reports",
    "view_activity_logs", "user_actions", "view_transactions",
]


def migrate_existing_staff(apps, schema_editor):
    User = apps.get_model("accounts", "User")
    StaffProfile = apps.get_model("accounts", "StaffProfile")
    StaffPermission = apps.get_model("accounts", "StaffPermission")
    StaffPermissionAssignment = apps.get_model("accounts", "StaffPermissionAssignment")

    for user in User.objects.filter(is_staff=True).exclude(is_superuser=True):
        if StaffProfile.objects.filter(user=user).exists():
            continue
        profile = StaffProfile.objects.create(
            user=user,
            role="super_admin",
            department="Legacy",
            is_active=True,
        )
        perms = StaffPermission.objects.filter(codename__in=SUPER_ADMIN_PERMISSIONS)
        assignments = [
            StaffPermissionAssignment(staff_profile=profile, permission=p)
            for p in perms
        ]
        StaffPermissionAssignment.objects.bulk_create(assignments, ignore_conflicts=True)


def reverse_migration(apps, schema_editor):
    StaffProfile = apps.get_model("accounts", "StaffProfile")
    StaffProfile.objects.filter(department="Legacy").delete()


class Migration(migrations.Migration):

    dependencies = [
        ("accounts", "0011_alter_auditlog_action_group"),
    ]

    operations = [
        migrations.RunPython(migrate_existing_staff, reverse_migration),
    ]
