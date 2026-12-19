from decimal import Decimal

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.urls import reverse
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APIClient

from marketplace.models import (
    BuyerRequest,
    Category,
    Escrow,
    EscrowStatus,
    Offer,
    Order,
    OrderStatus,
    OrderTimelineEvent,
)

User = get_user_model()


class OrderFulfillmentEscrowHoldTests(TestCase):
    def setUp(self):
        self.buyer = User.objects.create_user(
            email="fulfillment-buyer@test.com",
            username="fulfillment-buyer",
            password="testpass123",
            is_buyer=True,
        )
        self.seller = User.objects.create_user(
            email="fulfillment-seller@test.com",
            username="fulfillment-seller",
            password="testpass123",
            is_seller=True,
        )
        category = Category.objects.create(name="Fulfillment", slug="fulfillment")
        buyer_request = BuyerRequest.objects.create(
            buyer=self.buyer,
            category=category,
            title="Fulfillment escrow hold",
            budget=Decimal("100.00"),
        )
        offer = Offer.objects.create(
            buyer_request=buyer_request,
            seller=self.seller,
            offered_price=Decimal("90.00"),
            message="Offer",
            delivery_days=5,
        )
        self.order = Order.objects.create(
            buyer=self.buyer,
            seller=self.seller,
            offer=offer,
            buyer_request=buyer_request,
            status=OrderStatus.PROCESSING,
        )
        self.escrow = Escrow.objects.create(
            order=self.order,
            amount=Decimal("90.00"),
            status=EscrowStatus.LOCKED,
            funded_at=timezone.now(),
        )
        self.client = APIClient()

    def test_seller_cannot_ship_while_escrow_is_disputed_or_under_review(self):
        self.client.force_authenticate(user=self.seller)

        for escrow_status in (EscrowStatus.DISPUTED, EscrowStatus.UNDER_REVIEW):
            with self.subTest(escrow_status=escrow_status):
                self.escrow.status = escrow_status
                self.escrow.save(update_fields=("status", "updated_at"))

                response = self.client.post(reverse("order-ship", args=[self.order.pk]))

                self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
                self.assertIn("fulfillment is paused", str(response.data))
                self.order.refresh_from_db()
                self.assertEqual(self.order.status, OrderStatus.PROCESSING)
                self.assertFalse(
                    OrderTimelineEvent.objects.filter(
                        order=self.order,
                        event_type=OrderTimelineEvent.EventType.SHIPPED,
                    ).exists()
                )

    def test_buyer_cannot_mark_delivered_while_escrow_is_disputed_or_under_review(self):
        self.order.status = OrderStatus.SHIPPED
        self.order.save(update_fields=("status", "updated_at"))
        self.client.force_authenticate(user=self.buyer)

        for escrow_status in (EscrowStatus.DISPUTED, EscrowStatus.UNDER_REVIEW):
            with self.subTest(escrow_status=escrow_status):
                self.escrow.status = escrow_status
                self.escrow.save(update_fields=("status", "updated_at"))

                response = self.client.post(reverse("order-deliver", args=[self.order.pk]))

                self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
                self.assertIn("fulfillment is paused", str(response.data))
                self.order.refresh_from_db()
                self.assertEqual(self.order.status, OrderStatus.SHIPPED)
                self.assertFalse(
                    OrderTimelineEvent.objects.filter(
                        order=self.order,
                        event_type=OrderTimelineEvent.EventType.DELIVERED,
                    ).exists()
                )

    def test_fulfillment_continues_when_escrow_is_locked(self):
        self.client.force_authenticate(user=self.seller)
        ship_response = self.client.post(reverse("order-ship", args=[self.order.pk]))

        self.assertEqual(ship_response.status_code, status.HTTP_200_OK, ship_response.data)
        self.order.refresh_from_db()
        self.assertEqual(self.order.status, OrderStatus.SHIPPED)

        self.client.force_authenticate(user=self.buyer)
        deliver_response = self.client.post(reverse("order-deliver", args=[self.order.pk]))

        self.assertEqual(deliver_response.status_code, status.HTTP_200_OK, deliver_response.data)
        self.order.refresh_from_db()
        self.assertEqual(self.order.status, OrderStatus.DELIVERED)
