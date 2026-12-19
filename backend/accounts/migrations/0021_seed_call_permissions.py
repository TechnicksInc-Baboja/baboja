from django.db import migrations


PERMISSIONS = (
    (
        "view_calls",
        "View Calls",
        "Review call metadata, participants, call activity and access references.",
        "calling",
    ),
    (
        "manage_call_restrictions",
        "Manage Call Restrictions",
        "Restrict or restore buyer and seller calling access.",
        "calling",
    ),
)

ROLE_PERMISSIONS = {
    "super_admin": ("view_calls", "manage_call_restrictions"),
    "moderator": ("view_calls", "manage_call_restrictions"),
    "support_agent": ("view_calls",),
    "trust_safety": ("view_calls", "manage_call_restrictions"),
}


def seed_call_permissions(apps, schema_editor):
    StaffPermission = apps.get_model("accounts", "StaffPermission")
    StaffPermissionAssignment = apps.get_model(
        "accounts", "StaffPermissionAssignment",
    )
    StaffProfile = apps.get_model("accounts", "StaffProfile")

    permissions_by_code = {}
    for codename, label, description, group in PERMISSIONS:
        permission, _ = StaffPermission.objects.get_or_create(
            codename=codename,
            defaults={
                "label": label,
                "description": description,
                "group": group,
            },
        )
        permissions_by_code[codename] = permission

    for profile in StaffProfile.objects.all().iterator():
        for codename in ROLE_PERMISSIONS.get(profile.role, ()):
            StaffPermissionAssignment.objects.get_or_create(
                staff_profile=profile,
                permission=permissions_by_code[codename],
                defaults={"granted_by_id": profile.assigned_by_id},
            )


def remove_call_permissions(apps, schema_editor):
    StaffPermission = apps.get_model("accounts", "StaffPermission")
    StaffPermissionAssignment = apps.get_model(
        "accounts", "StaffPermissionAssignment",
    )
    permissions = StaffPermission.objects.filter(
        codename__in=[permission[0] for permission in PERMISSIONS],
    )
    StaffPermissionAssignment.objects.filter(
        permission__in=permissions,
    ).delete()
    permissions.delete()


class Migration(migrations.Migration):
    dependencies = [
        ("accounts", "0020_add_nonpayment_policy"),
    ]

    operations = [
        migrations.RunPython(seed_call_permissions, remove_call_permissions),
    ]
