import os

from django.apps import apps
from django.core.files.storage import default_storage
from django.core.management.base import BaseCommand

# (app label, model name, file field) for every model that stores media.
MEDIA_FIELDS = (
    ("accounts", "User", "avatar"),
    ("marketplace", "BuyerRequestImage", "image"),
    ("marketplace", "OfferAttachment", "file"),
    ("disputes", "DisputeEvidence", "file"),
    ("messaging", "Message", "attachment"),
    ("stories", "StoryMedia", "file"),
    ("reels", "Reel", "video"),
    ("reels", "Reel", "thumbnail"),
)

# Top-level media folders. Anything left directly inside them after the move
# belongs to no database row (deleted requests, replaced avatars, ...).
MEDIA_ROOTS = (
    "avatars",
    "buyer_requests",
    "offer_attachments",
    "dispute_evidence",
    "message_attachments",
    "stories",
    "reels",
)


class Command(BaseCommand):
    help = (
        "Move existing media into the per-record sub-directories used by the "
        "current upload_to callables and update the database paths. Files that "
        "no longer belong to a row are quarantined in <root>/_orphans/."
    )

    def add_arguments(self, parser):
        parser.add_argument(
            "--dry-run",
            action="store_true",
            help="Show the moves without touching files or the database.",
        )
        parser.add_argument(
            "--keep-orphans",
            action="store_true",
            help="Leave unreferenced files loose in the legacy flat folders.",
        )

    def handle(self, *args, **options):
        dry_run = options["dry_run"]
        storage = default_storage
        referenced = set()
        totals = {"moved": 0, "skipped": 0, "missing": 0, "orphaned": 0}

        for app_label, model_name, field_name in MEDIA_FIELDS:
            model = apps.get_model(app_label, model_name)
            field = model._meta.get_field(field_name)
            if not callable(field.upload_to):
                self.stderr.write(
                    f"Skipping {model_name}.{field_name}: upload_to is a fixed path."
                )
                continue

            manager = model._default_manager
            queryset = manager.exclude(**{f"{field_name}__isnull": True}).exclude(
                **{field_name: ""}
            )
            label = f"{app_label}.{model_name}"

            for obj in queryset.iterator():
                current = getattr(obj, field_name).name
                if not current:
                    continue
                referenced.add(current)

                if not storage.exists(current):
                    self.stdout.write(
                        self.style.WARNING(f"missing  {label}#{obj.pk}  {current}")
                    )
                    totals["missing"] += 1
                    continue

                target = field.upload_to(obj, os.path.basename(current))
                referenced.add(target)
                if target == current:
                    totals["skipped"] += 1
                    continue

                if storage.exists(target) and self._same_content(
                    storage, current, target
                ):
                    # The organised copy is already there; just point at it
                    # instead of letting storage save a suffixed duplicate.
                    if dry_run:
                        self.stdout.write(f"would dedupe  {current}  ->  {target}")
                    else:
                        manager.filter(pk=obj.pk).update(**{field_name: target})
                        storage.delete(current)
                        self.stdout.write(f"deduped  {current}  ->  {target}")
                    totals["moved"] += 1
                    continue

                if dry_run:
                    self.stdout.write(f"would move  {current}  ->  {target}")
                    totals["moved"] += 1
                    continue

                with storage.open(current, "rb") as source:
                    saved_name = storage.save(target, source)
                referenced.add(saved_name)

                manager.filter(pk=obj.pk).update(**{field_name: saved_name})
                if saved_name != current:
                    storage.delete(current)

                self.stdout.write(f"moved  {current}  ->  {saved_name}")
                totals["moved"] += 1

        if not options["keep_orphans"]:
            totals["orphaned"] = self.quarantine_orphans(storage, referenced, dry_run)

        verb = "would move" if dry_run else "moved"
        self.stdout.write(
            self.style.SUCCESS(
                f"{verb} {totals['moved']} file(s); "
                f"{totals['skipped']} already organised; "
                f"{totals['orphaned']} orphan(s) quarantined; "
                f"{totals['missing']} missing on disk."
            )
        )

    def quarantine_orphans(self, storage, referenced, dry_run):
        """Move files that belong to no row into ``<root>/_orphans/``."""
        moved = 0
        for root in MEDIA_ROOTS:
            if not storage.exists(root):
                continue
            try:
                _, files = storage.listdir(root)
            except NotImplementedError:
                self.stderr.write(f"Cannot list {root}/ on this storage backend.")
                continue

            for name in files:
                source = f"{root}/{name}"
                if source in referenced:
                    continue
                target = f"{root}/_orphans/{name}"
                if storage.exists(target) and self._same_content(
                    storage, source, target
                ):
                    # Already quarantined by an earlier run: don't keep a
                    # second copy of the same bytes.
                    if dry_run:
                        self.stdout.write(f"would drop duplicate  {source}")
                    else:
                        storage.delete(source)
                    moved += 1
                    continue
                if dry_run:
                    self.stdout.write(f"would quarantine  {source}  ->  {target}")
                    moved += 1
                    continue

                with storage.open(source, "rb") as orphan:
                    storage.save(target, orphan)
                storage.delete(source)
                moved += 1

        return moved

    def _same_content(self, storage, first, second, chunk_size=1 << 20):
        """Compare two stored files without loading them fully into memory."""
        with storage.open(first, "rb") as left, storage.open(second, "rb") as right:
            while True:
                left_chunk = left.read(chunk_size)
                right_chunk = right.read(chunk_size)
                if left_chunk != right_chunk:
                    return False
                if not left_chunk:
                    return True
