from django.contrib.auth import get_user_model
from django.test import TestCase

from common.management.commands.seed_data import Command


User = get_user_model()


class SeedDataSellerVerificationTests(TestCase):
    def test_seeded_seller_account_verification_matches_profile_status(self):
        Command().create_users()

        for email in ("techsupply@example.com", "officedirect@example.com"):
            seller = User.objects.get(email=email)
            self.assertTrue(seller.is_verified)
            self.assertEqual(seller.seller_profile.verification_status, "verified")

        pending_seller = User.objects.get(email="furnituremart@example.com")
        self.assertFalse(pending_seller.is_verified)
        self.assertEqual(pending_seller.seller_profile.verification_status, "pending")
