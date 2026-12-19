from rest_framework import serializers

from marketplace.models import Offer
from marketplace.serializers import OfferAttachmentSerializer

from .models import ProcurementRequest


class ProcurementRequestSerializer(serializers.ModelSerializer):
    buyer = serializers.StringRelatedField(read_only=True)

    class Meta:
        model = ProcurementRequest
        fields = (
            "id", "buyer", "title", "description", "budget",
            "quantity", "deadline", "status", "created_at", "updated_at",
        )
        read_only_fields = ("id", "buyer", "status", "created_at", "updated_at")


class ProcurementOfferSerializer(serializers.ModelSerializer):
    seller = serializers.StringRelatedField(read_only=True)
    attachments = OfferAttachmentSerializer(many=True, read_only=True)

    class Meta:
        model = Offer
        fields = (
            "id", "procurement_request", "seller", "offered_price", "message",
            "delivery_days", "warranty_info", "status", "attachments",
            "created_at", "updated_at",
        )
        read_only_fields = (
            "id", "procurement_request", "seller", "status", "attachments",
            "created_at", "updated_at",
        )
