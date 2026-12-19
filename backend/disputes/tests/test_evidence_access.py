"""Dispute evidence files are private.

Evidence used to be served straight from ``/media/dispute_evidence/...``,
which meant anyone holding (or guessing) a URL could read a stranger's
dispute files. The API now only emits signed, expiring download links and
the public media tree refuses that directory.
"""
import os
import shutil
import tempfile
import time
from decimal import Decimal
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.core import signing
from django.core.files.uploadedfile import SimpleUploadedFile
from django.http import FileResponse, Http404
from django.test import RequestFactory, override_settings
from django.urls import reverse
from rest_framework import status
from rest_framework.test import APITestCase

from marketplace.models import BuyerRequest, Category, Offer, Order, OrderStatus

from ..attachments import DISPUTE_EVIDENCE_SALT, DISPUTE_EVIDENCE_URL_TTL
from ..models import Dispute, DisputeEvidence

User = get_user_model()


def make_user(email, **extra):
    return User.objects.create_user(
        email=email, password="testpass123", username=email.split("@")[0], **extra
    )


class DisputeEvidencePrivacyTests(APITestCase):
    @classmethod
    def setUpClass(cls):
        cls._media_root = tempfile.mkdtemp(prefix="evidence-media-")
        cls._media_override = override_settings(MEDIA_ROOT=cls._media_root)
        cls._media_override.enable()
        super().setUpClass()

    @classmethod
    def tearDownClass(cls):
        super().tearDownClass()
        cls._media_override.disable()
        shutil.rmtree(cls._media_root, ignore_errors=True)

    def setUp(self):
        self.buyer = make_user("buyer@test.com", is_buyer=True)
        self.seller = make_user("seller@test.com", is_seller=True)
        self.outsider = make_user("outsider@test.com", is_buyer=True)
        self.admin = User.objects.create_superuser(
            email="admin@test.com", username="admin", password="testpass123"
        )

        category = Category.objects.create(name="Phones", slug="phones")
        demand = BuyerRequest.objects.create(
            buyer=self.buyer,
            category=category,
            title="Disputed demand",
            budget=Decimal("100.00"),
        )
        offer = Offer.objects.create(
            buyer_request=demand,
            seller=self.seller,
            offered_price=Decimal("100.00"),
            message="Offer",
            delivery_days=5,
        )
        self.order = Order.objects.create(
            buyer=self.buyer,
            seller=self.seller,
            offer=offer,
            buyer_request=demand,
            status=OrderStatus.DISPUTED,
        )
        self.dispute = Dispute.objects.create(
            order=self.order,
            raised_by=self.buyer,
            reason="Not as described",
            description="The item differs from the listing.",
        )

    # ── helpers ──────────────────────────────────────────────────────

    def _upload(self, user=None, filename="receipt.png", content=b"fake-image-bytes"):
        self.client.force_authenticate(user=user or self.buyer)
        response = self.client.post(
            reverse("dispute-evidence-create", args=[self.dispute.pk]),
            {
                "file": SimpleUploadedFile(
                    filename, content, content_type="image/png"
                ),
                "description": "Proof",
            },
            format="multipart",
        )
        self.client.force_authenticate(user=None)
        return response

    def _download(self, url, user=None):
        self.client.force_authenticate(user=user)
        try:
            return self.client.get(url)
        finally:
            self.client.force_authenticate(user=None)

    # ── signed links ─────────────────────────────────────────────────

    def test_upload_response_returns_signed_url_not_public_media(self):
        response = self._upload()

        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        file_url = response.data["file"]
        self.assertTrue(
            file_url.startswith(
                f"/api/dispute-evidence/{response.data['id']}/download/?token="
            ),
            file_url,
        )
        self.assertNotIn("/media/", file_url)
        self.assertRegex(response.data["filename"], r"^receipt.*\.png$")

    def test_dispute_detail_hides_public_media_path(self):
        self._upload()
        self.client.force_authenticate(user=self.buyer)

        response = self.client.get(reverse("dispute-detail", args=[self.dispute.pk]))

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        evidence = response.data["evidence"][0]
        self.assertNotIn("/media/", evidence["file"])
        self.assertIn("/download/?token=", evidence["file"])
        self.assertRegex(evidence["filename"], r"^receipt.*\.png$")

    def test_download_requires_login(self):
        upload = self._upload()

        response = self._download(upload.data["file"])

        self.assertIn(
            response.status_code,
            (status.HTTP_401_UNAUTHORIZED, status.HTTP_403_FORBIDDEN),
        )

    def test_parties_and_staff_can_download(self):
        upload = self._upload()

        for user in (self.buyer, self.seller, self.admin):
            response = self._download(upload.data["file"], user=user)
            self.assertEqual(response.status_code, status.HTTP_200_OK)
            self.assertEqual(
                b"".join(response.streaming_content), b"fake-image-bytes"
            )

    def test_staff_without_view_disputes_cannot_use_evidence_download_link(self):
        upload = self._upload()
        staff_without_permission = make_user(
            "staff-without-dispute-view@test.com", is_staff=True,
        )

        response = self._download(upload.data["file"], user=staff_without_permission)

        self.assertEqual(response.status_code, 403)

    def test_outsider_with_valid_link_is_rejected(self):
        upload = self._upload()

        response = self._download(upload.data["file"], user=self.outsider)

        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_invalid_token_is_rejected(self):
        upload = self._upload()

        response = self._download(
            reverse("dispute-evidence-download", args=[upload.data["id"]])
            + "?token=not-a-real-token",
            user=self.buyer,
        )

        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_expired_token_is_rejected(self):
        upload = self._upload()
        future = time.time() + DISPUTE_EVIDENCE_URL_TTL + 60

        with patch("django.core.signing.time.time", return_value=future):
            response = self._download(upload.data["file"], user=self.buyer)

        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_token_for_one_file_cannot_open_another(self):
        first = self._upload()
        second = DisputeEvidence.objects.create(
            dispute=self.dispute,
            submitted_by=self.seller,
            file=SimpleUploadedFile("other.png", b"other"),
        )

        response = self._download(
            reverse("dispute-evidence-download", args=[second.pk])
            + f"?token={first.data['file'].split('token=')[1]}",
            user=self.buyer,
        )

        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_missing_token_is_rejected(self):
        upload = self._upload()

        response = self._download(
            reverse("dispute-evidence-download", args=[upload.data["id"]]),
            user=self.buyer,
        )

        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    # ── public media tree ────────────────────────────────────────────

    def test_public_media_tree_blocks_evidence_directory(self):
        from _reverse_ecommerce.urls import serve_public_media

        request = RequestFactory().get("/media/dispute_evidence/receipt.png")

        with self.assertRaises(Http404):
            serve_public_media(request, "dispute_evidence/receipt.png")
        with self.assertRaises(Http404):
            serve_public_media(request, "message_attachments/receipt.png")

    def test_public_media_tree_still_serves_regular_media(self):
        from _reverse_ecommerce.urls import serve_public_media

        os.makedirs(os.path.join(self._media_root, "avatars"), exist_ok=True)
        with open(os.path.join(self._media_root, "avatars", "me.txt"), "w") as handle:
            handle.write("avatar")

        request = RequestFactory().get("/media/avatars/me.txt")
        response = serve_public_media(request, "avatars/me.txt")

        self.assertIsInstance(response, FileResponse)

    # ── normal flows keep working ────────────────────────────────────

    def test_both_parties_still_see_evidence_in_the_dispute(self):
        self._upload(user=self.buyer)

        self.client.force_authenticate(user=self.seller)
        seller_view = self.client.get(reverse("dispute-detail", args=[self.dispute.pk]))
        self.client.force_authenticate(user=self.admin)
        admin_view = self.client.get(reverse("dispute-detail", args=[self.dispute.pk]))

        self.assertEqual(seller_view.status_code, status.HTTP_200_OK)
        self.assertEqual(admin_view.status_code, status.HTTP_200_OK)
        self.assertEqual(len(seller_view.data["evidence"]), 1)
        self.assertEqual(len(admin_view.data["evidence"]), 1)

    def test_submitter_can_still_delete_evidence(self):
        upload = self._upload()
        self.client.force_authenticate(user=self.buyer)

        response = self.client.delete(
            reverse("dispute-evidence-delete", args=[upload.data["id"]])
        )

        self.assertEqual(response.status_code, status.HTTP_204_NO_CONTENT)
        self.assertFalse(DisputeEvidence.objects.exists())

    # ── upload validation ────────────────────────────────────────────

    def test_submitter_cannot_upload_more_than_five_evidence_files(self):
        for index in range(5):
            response = self._upload(filename=f"receipt-{index}.png")
            self.assertEqual(response.status_code, status.HTTP_201_CREATED)

        response = self._upload(filename="receipt-six.png")

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("Maximum 5 evidence files per dispute.", str(response.data))
        self.assertEqual(
            DisputeEvidence.objects.filter(
                dispute=self.dispute,
                submitted_by=self.buyer,
            ).count(),
            5,
        )

    def test_oversized_evidence_is_rejected(self):
        response = self._upload(content=b"x" * (2 * 1024 * 1024 + 1))

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("2 MB", str(response.data))
        self.assertFalse(DisputeEvidence.objects.exists())

    def test_disallowed_evidence_type_is_rejected(self):
        response = self._upload(filename="payload.svg", content=b"<svg/>")

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("Unsupported file type", str(response.data))
        self.assertFalse(DisputeEvidence.objects.exists())

    def test_pdf_evidence_is_accepted(self):
        response = self._upload(filename="invoice.pdf", content=b"%PDF-1.4 test")

        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertRegex(response.data["filename"], r"^invoice.*\.pdf$")
