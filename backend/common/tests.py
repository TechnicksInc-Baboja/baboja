from io import StringIO
from types import SimpleNamespace

import shutil
import tempfile

from django.contrib.auth import get_user_model
from django.core.files.base import ContentFile
from django.core.files.storage import default_storage
from django.core.files.uploadedfile import SimpleUploadedFile
from django.core.management import call_command
from django.test import TestCase, override_settings

from common.management.commands.organize_media import MEDIA_FIELDS
from common.uploads import (
    avatar_upload_to,
    buyer_request_image_upload_to,
    dispute_evidence_upload_to,
    message_attachment_upload_to,
    offer_attachment_upload_to,
)

User = get_user_model()


class UploadPathTests(TestCase):
    def test_avatar_path_uses_user_folder(self):
        user = SimpleNamespace(pk=74)
        self.assertEqual(avatar_upload_to(user, "photo.png"), "avatars/user_74/photo.png")

    def test_avatar_without_pk_is_flagged(self):
        user = SimpleNamespace(pk=None)
        self.assertEqual(
            avatar_upload_to(user, "photo.png"), "avatars/user_unassigned/photo.png"
        )

    def test_buyer_request_image_path_uses_request_id(self):
        image = SimpleNamespace(buyer_request_id=98)
        self.assertEqual(
            buyer_request_image_upload_to(image, "photo.jpg"),
            "buyer_requests/98/photo.jpg",
        )

    def test_offer_attachment_path_uses_offer_id(self):
        attachment = SimpleNamespace(offer_id=12)
        self.assertEqual(
            offer_attachment_upload_to(attachment, "quote.pdf"),
            "offer_attachments/12/quote.pdf",
        )

    def test_dispute_evidence_path_uses_dispute_id(self):
        evidence = SimpleNamespace(dispute_id=3)
        self.assertEqual(
            dispute_evidence_upload_to(evidence, "receipt.png"),
            "dispute_evidence/3/receipt.png",
        )

    def test_message_attachment_path_uses_conversation_id(self):
        message = SimpleNamespace(conversation_id=45)
        self.assertEqual(
            message_attachment_upload_to(message, "img.jpeg"),
            "message_attachments/45/img.jpeg",
        )

    def test_caller_supplied_directories_are_stripped(self):
        image = SimpleNamespace(buyer_request_id=7)
        self.assertEqual(
            buyer_request_image_upload_to(image, "../../etc/passwd"),
            "buyer_requests/7/passwd",
        )
        self.assertEqual(
            buyer_request_image_upload_to(image, "..\\..\\windows\\system32\\x.png"),
            "buyer_requests/7/x.png",
        )

    def test_every_media_field_uses_a_subdirectory_callable(self):
        from django.apps import apps

        for app_label, model_name, field_name in MEDIA_FIELDS:
            field = apps.get_model(app_label, model_name)._meta.get_field(field_name)
            self.assertTrue(
                callable(field.upload_to),
                f"{app_label}.{model_name}.{field_name} still uses a fixed path",
            )


class AvatarSavePathTests(TestCase):
    def setUp(self):
        self.media_root = tempfile.mkdtemp(prefix="media-test-")
        self.override = override_settings(MEDIA_ROOT=self.media_root)
        self.override.enable()
        self.addCleanup(self.override.disable)
        self.addCleanup(shutil.rmtree, self.media_root, ignore_errors=True)

    def test_saving_an_avatar_creates_the_user_folder(self):
        user = User.objects.create_user(
            username="upload_paths", email="upload_paths@example.com", password="x"
        )
        user.avatar.save(
            "photo.png", SimpleUploadedFile("photo.png", b"not-a-real-image"), save=True
        )

        self.assertEqual(user.avatar.name, f"avatars/user_{user.pk}/photo.png")


class OrganizeMediaCommandTests(TestCase):
    def setUp(self):
        self.media_root = tempfile.mkdtemp(prefix="media-test-")
        self.override = override_settings(MEDIA_ROOT=self.media_root)
        self.override.enable()
        self.addCleanup(self.override.disable)
        self.addCleanup(shutil.rmtree, self.media_root, ignore_errors=True)

        self.user = User.objects.create_user(
            username="legacy_media", email="legacy_media@example.com", password="x"
        )
        default_storage.save("avatars/legacy.png", ContentFile(b"legacy"))
        User.objects.filter(pk=self.user.pk).update(avatar="avatars/legacy.png")
        default_storage.save("avatars/deleted_row.png", ContentFile(b"orphan"))

    def test_moves_flat_files_and_quarantines_orphans(self):
        call_command("organize_media", stdout=StringIO())

        self.user.refresh_from_db()
        expected = f"avatars/user_{self.user.pk}/legacy.png"
        self.assertEqual(self.user.avatar.name, expected)
        self.assertTrue(default_storage.exists(expected))
        self.assertFalse(default_storage.exists("avatars/legacy.png"))
        self.assertTrue(default_storage.exists("avatars/_orphans/deleted_row.png"))
        self.assertFalse(default_storage.exists("avatars/deleted_row.png"))

    def test_quarantining_the_same_orphan_twice_keeps_one_copy(self):
        call_command("organize_media", stdout=StringIO())
        default_storage.save("avatars/deleted_row.png", ContentFile(b"orphan"))

        call_command("organize_media", stdout=StringIO())

        _, files = default_storage.listdir("avatars/_orphans")
        self.assertEqual(files, ["deleted_row.png"])

    def test_moving_onto_an_identical_organised_file_does_not_duplicate(self):
        organised = f"avatars/user_{self.user.pk}/legacy.png"
        default_storage.save(organised, ContentFile(b"legacy"))

        call_command("organize_media", stdout=StringIO())

        self.user.refresh_from_db()
        self.assertEqual(self.user.avatar.name, organised)
        self.assertTrue(default_storage.exists(organised))
        self.assertFalse(default_storage.exists("avatars/legacy.png"))
        _, files = default_storage.listdir(f"avatars/user_{self.user.pk}")
        self.assertEqual(files, ["legacy.png"])

    def test_dry_run_changes_nothing(self):
        call_command("organize_media", "--dry-run", stdout=StringIO())

        self.user.refresh_from_db()
        self.assertEqual(self.user.avatar.name, "avatars/legacy.png")
        self.assertTrue(default_storage.exists("avatars/legacy.png"))
        self.assertTrue(default_storage.exists("avatars/deleted_row.png"))
