import threading
from datetime import timedelta
from decimal import Decimal
from queue import Queue
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.db import connections
from django.test import TransactionTestCase
from django.utils import timezone
from rest_framework.test import APIClient

from accounts.models import SellerProfile
from apps.matching_engine.models import DemandMatchState
from marketplace.models import BuyerRequest, Category, Offer
from transactions.models import SellerContactAccess

User = get_user_model()


class OfferSubmissionConcurrencyTests(TransactionTestCase):
    def setUp(self):
        self.buyer = User.objects.create_user(
            email="race-buyer@test.com", username="race-buyer", password="x",
            is_buyer=True,
        )
        self.category = Category.objects.create(
            name="Race category", slug="race-category"
        )
        self.demand = BuyerRequest.objects.create(
            buyer=self.buyer,
            category=self.category,
            title="Concurrent offer demand",
            budget=Decimal("500.00"),
            is_public=True,
        )
        BuyerRequest.objects.filter(pk=self.demand.pk).update(
            moderation_status=BuyerRequest.ModerationStatus.APPROVED
        )
        DemandMatchState.objects.update_or_create(
            demand_id=self.demand.id,
            defaults={
                "status": DemandMatchState.Status.MATCHING,
                "is_active": True,
            },
        )
        self.sellers = []
        for index in range(6):
            seller = User.objects.create_user(
                email=f"race-seller-{index}@test.com",
                username=f"race-seller-{index}",
                password="x",
                is_seller=True,
                is_verified=True,
            )
            SellerProfile.objects.create(user=seller)
            SellerContactAccess.objects.create(
                seller=seller,
                amount_paid=Decimal("0.00"),
                expires_at=timezone.now() + timedelta(days=1),
            )
            self.sellers.append(seller)
        for seller in self.sellers[:4]:
            Offer.objects.create(
                buyer_request=self.demand,
                marketplace_round=1,
                seller=seller,
                offered_price=Decimal("450.00"),
                message="Existing offer",
                delivery_days=3,
            )

        run_patch = patch(
            "apps.matching_engine.services.matcher.Matcher.run_for_demand",
            lambda self, demand_id: [],
        )
        run_patch.start()
        self.addCleanup(run_patch.stop)
        pause_patch = patch("apps.matching_engine.tasks.pause_matching_task.delay")
        pause_patch.start()
        self.addCleanup(pause_patch.stop)

    def submit_concurrently(self, sellers):
        barrier = threading.Barrier(len(sellers) + 1)
        results = Queue()

        def worker(seller):
            client = APIClient()
            client.force_authenticate(user=seller)
            try:
                barrier.wait(timeout=30)
                response = client.post(
                    f"/api/buyer-requests/{self.demand.id}/offers/",
                    {
                        "offered_price": "475.00",
                        "message": "Concurrent offer",
                        "delivery_days": 3,
                    },
                    format="json",
                )
                results.put((seller.pk, response.status_code, response.data))
            except Exception as exc:
                results.put((seller.pk, "exception", str(exc)))
            finally:
                connections.close_all()

        threads = [threading.Thread(target=worker, args=(seller,)) for seller in sellers]
        for thread in threads:
            thread.start()
        barrier.wait(timeout=30)
        for thread in threads:
            thread.join(timeout=60)
        self.assertTrue(all(not thread.is_alive() for thread in threads))
        return [results.get_nowait() for _ in threads]

    def test_only_one_of_two_sellers_can_fill_the_fifth_slot(self):
        results = self.submit_concurrently(self.sellers[4:])

        self.assertEqual(
            sorted(status for _, status, _ in results), [201, 400], results,
        )
        self.assertEqual(
            Offer.objects.filter(
                buyer_request=self.demand,
                marketplace_round=1,
                status=Offer.Status.PENDING,
            ).count(),
            5,
        )
        self.demand.refresh_from_db()
        self.assertFalse(self.demand.is_public)

    def test_concurrent_duplicate_submissions_from_one_seller_are_rejected(self):
        results = self.submit_concurrently([self.sellers[4], self.sellers[4]])

        self.assertEqual(
            sorted(status for _, status, _ in results), [201, 400], results,
        )
        self.assertEqual(
            Offer.objects.filter(
                buyer_request=self.demand,
                seller=self.sellers[4],
            ).count(),
            1,
        )
