from django.db import migrations

DISCOVERY_PERMISSIONS = [
    (
        "manage_discovery",
        "Manage Discovery",
        "Configure discovery ranking, availability and visibility rules.",
        "discovery",
    ),
    (
        "moderate_content",
        "Moderate Content",
        "Review reported Stories and Reels and suspend inappropriate media.",
        "moderation",
    ),
]


def seed_permissions(apps, schema_editor):
    StaffPermission = apps.get_model("accounts", "StaffPermission")
    for codename, label, description, group in DISCOVERY_PERMISSIONS:
        StaffPermission.objects.get_or_create(
            codename=codename,
            defaults={"label": label, "description": description, "group": group},
        )


def reverse_permissions(apps, schema_editor):
    StaffPermission = apps.get_model("accounts", "StaffPermission")
    StaffPermission.objects.filter(
        codename__in=[codename for codename, _, _, _ in DISCOVERY_PERMISSIONS],
    ).delete()


class Migration(migrations.Migration):

    dependencies = [
        ("accounts", "0018_follow"),
    ]

    operations = [
        migrations.RunPython(seed_permissions, reverse_permissions),
    ]
