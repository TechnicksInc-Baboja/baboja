from datetime import timedelta
from decimal import Decimal

from django.contrib.auth import get_user_model
from django.urls import reverse
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APITestCase

from accounts.models import StaffPermission, StaffPermissionAssignment, StaffProfile
from marketplace.models import BuyerRequest, Category
from transactions.models import SellerContactAccess, Transaction, Wallet

from .models import CallRestriction, CallSession, Conversation

User = get_user_model()


class AdminCallTests(APITestCase):
    @classmethod
    def setUpTestData(cls):
        cls.buyer = User.objects.create_user(
            email="admin-call-buyer@example.com",
            password="password123",
            username="admin_call_buyer",
            is_buyer=True,
        )
        cls.seller = User.objects.create_user(
            email="admin-call-seller@example.com",
            password="password123",
            username="admin_call_seller",
            is_seller=True,
        )
        cls.admin = User.objects.create_user(
            email="admin-call-admin@example.com",
            password="password123",
            username="admin_call_admin",
            is_staff=True,
            is_superuser=True,
        )
        cls.staff = User.objects.create_user(
            email="admin-call-staff@example.com",
            password="password123",
            username="admin_call_staff",
            is_staff=True,
        )
        cls.staff_profile = StaffProfile.objects.create(
            user=cls.staff,
            role=StaffProfile.Role.STAFF,
            assigned_by=cls.admin,
        )
        cls.view_permission, _ = StaffPermission.objects.get_or_create(
            codename="view_calls",
            defaults={"label": "View Calls", "group": "calling"},
        )
        cls.manage_permission, _ = StaffPermission.objects.get_or_create(
            codename="manage_call_restrictions",
            defaults={"label": "Manage Call Restrictions", "group": "calling"},
        )
        StaffPermissionAssignment.objects.create(
            staff_profile=cls.staff_profile,
            permission=cls.view_permission,
            granted_by=cls.admin,
        )

        category = Category.objects.create(name="Admin calls", slug="admin-calls")
        buyer_request = BuyerRequest.objects.create(
            buyer=cls.buyer,
            category=category,
            title="Admin call demand",
            budget=Decimal("1000.00"),
            quantity=1,
            location="Lagos",
            is_public=True,
        )
        cls.conversation = Conversation.objects.create(
            buyer=cls.buyer,
            seller=cls.seller,
            buyer_request=buyer_request,
            status=Conversation.Status.ACTIVE,
        )

        buyer_wallet = Wallet.objects.create(user=cls.buyer)
        Transaction.objects.create(
            wallet=buyer_wallet,
            type=Transaction.Type.CONTACT_FEE_DEBIT,
            amount=Decimal("500.00"),
            status=Transaction.Status.COMPLETED,
            reference=f"BUYER_CONTACT_FEE_{cls.buyer.pk}_ADMIN_TEST",
            buyer_contact_access_expires_at=timezone.now() + timedelta(hours=72),
        )
        seller_wallet = Wallet.objects.create(user=cls.seller)
        seller_payment = Transaction.objects.create(
            wallet=seller_wallet,
            type=Transaction.Type.CONTACT_FEE_DEBIT,
            amount=Decimal("500.00"),
            status=Transaction.Status.COMPLETED,
            reference=f"CONTACT_FEE_{cls.seller.pk}_ADMIN_TEST",
        )
        SellerContactAccess.objects.create(
            seller=cls.seller,
            expires_at=timezone.now() + timedelta(hours=72),
            amount_paid=Decimal("500.00"),
            payment_transaction=seller_payment,
        )

    def create_call(self, **overrides):
        values = {
            "conversation": self.conversation,
            "initiator": self.seller,
            "recipient": self.buyer,
            "mode": CallSession.Mode.AUDIO,
            "status": CallSession.Status.ENDED,
            "offer": {"type": "offer", "sdp": "private signalling payload"},
            "answer": {"type": "answer", "sdp": "private answer payload"},
            "answered_at": timezone.now() - timedelta(minutes=2),
            "ended_at": timezone.now() - timedelta(minutes=1),
            "duration_seconds": 60,
        }
        values.update(overrides)
        return CallSession.objects.create(**values)

    def test_admin_call_views_expose_metadata_and_verified_payment_references_only(self):
        call = self.create_call()
        self.client.force_authenticate(user=self.admin)

        listing = self.client.get(reverse("admin-call-list"))
        detail = self.client.get(reverse("admin-call-detail", args=[call.pk]))
        overview = self.client.get(reverse("admin-call-overview"))

        self.assertEqual(listing.status_code, status.HTTP_200_OK)
        self.assertEqual(listing.data["results"][0]["id"], call.pk)
        self.assertNotIn("offer", listing.data["results"][0])
        self.assertNotIn("answer", listing.data["results"][0])
        self.assertEqual(detail.status_code, status.HTTP_200_OK)
        self.assertNotIn("offer", detail.data)
        self.assertNotIn("answer", detail.data)
        self.assertEqual(len(detail.data["contact_payment_references"]), 2)
        self.assertTrue(all(
            payment["verified"] and payment["valid_at_call"]
            for payment in detail.data["contact_payment_references"]
        ))
        self.assertEqual(overview.data["summary"]["total_calls"], 1)
        self.assertEqual(overview.data["summary"]["completed_calls"], 1)
        self.assertTrue(overview.data["can_manage_restrictions"])

    def test_staff_permissions_gate_restriction_creation_and_lifting(self):
        call = self.create_call(status=CallSession.Status.RINGING)
        self.client.force_authenticate(user=self.staff)
        forbidden = self.client.post(
            reverse("admin-call-restrictions"),
            {"user_id": self.buyer.pk, "reason": "Abusive calling"},
            format="json",
        )
        self.assertEqual(forbidden.status_code, status.HTTP_403_FORBIDDEN)

        StaffPermissionAssignment.objects.create(
            staff_profile=self.staff_profile,
            permission=self.manage_permission,
            granted_by=self.admin,
        )
        still_forbidden = self.client.post(
            reverse("admin-call-restrictions"),
            {"user_id": self.buyer.pk, "reason": "Abusive calling"},
            format="json",
        )
        self.assertEqual(still_forbidden.status_code, status.HTTP_403_FORBIDDEN)

        self.client.force_authenticate(user=self.admin)
        created = self.client.post(
            reverse("admin-call-restrictions"),
            {"user_id": self.buyer.pk, "reason": "Abusive calling"},
            format="json",
        )
        self.assertEqual(created.status_code, status.HTTP_201_CREATED, created.data)
        self.assertTrue(
            CallRestriction.objects.filter(
                pk=created.data["id"],
                user=self.buyer,
                is_active=True,
            ).exists()
        )
        call.refresh_from_db()
        self.assertEqual(call.status, CallSession.Status.ENDED)
        self.assertEqual(call.end_reason, "admin_restriction")

        lifted = self.client.post(
            reverse("admin-call-restriction-lift", args=[created.data["id"]]),
        )
        self.assertEqual(lifted.status_code, status.HTTP_200_OK)
        self.assertFalse(lifted.data["is_active"])
