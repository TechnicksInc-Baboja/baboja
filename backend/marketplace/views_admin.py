from datetime import timedelta
from decimal import Decimal

from django.contrib.auth import get_user_model
from django.db.models import Count, Q, Sum
from django.db.models.functions import TruncMonth, TruncDate
from django.utils import timezone
from rest_framework import generics, permissions, status
from rest_framework.response import Response

from disputes.models import Dispute
from transactions.models import Transaction

from .models import BuyerRequest, Escrow, EscrowStatus, Offer, Order, OrderStatus
from accounts.permissions import HasStaffPermission

User = get_user_model()


class AdminDashboardStatsView(generics.GenericAPIView):
    permission_classes = (permissions.IsAuthenticated, HasStaffPermission)
    required_staff_permission = "view_dashboard"

    def get(self, request, *args, **kwargs):
        now = timezone.now()
        today = now.date()
        twelve_months_ago = now - timedelta(days=365)

        # -- KPIs
        active_buyers = User.objects.filter(is_buyer=True, is_active=True).count()
        active_sellers = User.objects.filter(is_seller=True, is_active=True).count()
        active_demands = BuyerRequest.objects.filter(status=BuyerRequest.Status.OPEN, is_public=True).count()
        active_offers = Offer.objects.filter(status=Offer.Status.PENDING).count()

        escrow_funds_held = (
            Escrow.objects.filter(status__in=[EscrowStatus.FUNDED, EscrowStatus.LOCKED])
            .aggregate(total=Sum("amount"))["total"] or Decimal("0.00")
        )

        wallet_transactions_today = Transaction.objects.filter(
            created_at__date=today, status=Transaction.Status.COMPLETED
        ).count()

        open_disputes = Dispute.objects.filter(
            status__in=(Dispute.Status.OPEN, Dispute.Status.REVIEWING)
        ).count()

        listings_awaiting_review = BuyerRequest.objects.filter(
            status=BuyerRequest.Status.OPEN, is_public=False
        ).count()

        # -- Charts (monthly, last 12 months)
        demand_growth = list(
            BuyerRequest.objects.filter(created_at__gte=twelve_months_ago)
            .annotate(month=TruncMonth("created_at"))
            .values("month")
            .annotate(count=Count("id"))
            .order_by("month")
        )

        offer_submitted = (
            Offer.objects.filter(created_at__gte=twelve_months_ago)
            .annotate(month=TruncMonth("created_at"))
            .values("month")
            .annotate(count=Count("id"))
            .order_by("month")
        )
        offer_accepted = (
            Offer.objects.filter(created_at__gte=twelve_months_ago, status=Offer.Status.ACCEPTED)
            .annotate(month=TruncMonth("created_at"))
            .values("month")
            .annotate(count=Count("id"))
            .order_by("month")
        )
        offer_activity = self._merge_monthly(
            offer_submitted, offer_accepted,
            lambda d: {"submitted": d[0]["count"] if d[0] else 0, "accepted": d[1]["count"] if d[1] else 0}
        )

        escrow_locked = (
            Escrow.objects.filter(
                locked_at__gte=twelve_months_ago,
                status=EscrowStatus.LOCKED,
            )
            .annotate(month=TruncMonth("locked_at"))
            .values("month")
            .annotate(total=Sum("amount"))
            .order_by("month")
        )
        escrow_released = (
            Escrow.objects.filter(
                released_at__gte=twelve_months_ago,
                status__in=[EscrowStatus.RELEASED, EscrowStatus.SETTLED],
            )
            .annotate(month=TruncMonth("released_at"))
            .values("month")
            .annotate(total=Sum("amount"))
            .order_by("month")
        )
        escrow_volume = self._merge_monthly(
            escrow_locked, escrow_released,
            lambda d: {"locked": str(d[0]["total"]) if d[0] else "0.00", "released": str(d[1]["total"]) if d[1] else "0.00"}
        )

        buyer_registrations = (
            User.objects.filter(is_buyer=True, date_joined__gte=twelve_months_ago)
            .annotate(month=TruncMonth("date_joined"))
            .values("month")
            .annotate(count=Count("id"))
            .order_by("month")
        )
        seller_registrations = (
            User.objects.filter(is_seller=True, date_joined__gte=twelve_months_ago)
            .annotate(month=TruncMonth("date_joined"))
            .values("month")
            .annotate(count=Count("id"))
            .order_by("month")
        )
        user_registrations = self._merge_monthly(
            buyer_registrations, seller_registrations,
            lambda d: {"buyers": d[0]["count"] if d[0] else 0, "sellers": d[1]["count"] if d[1] else 0}
        )

        tx_count = list(
            Transaction.objects.filter(created_at__gte=twelve_months_ago, status=Transaction.Status.COMPLETED)
            .annotate(month=TruncMonth("created_at"))
            .values("month")
            .annotate(count=Count("id"), volume=Sum("amount"))
            .order_by("month")
        )

        # -- Orders (platform-wide)
        order_status_breakdown = {
            row["status"]: row["count"]
            for row in Order.objects.values("status").annotate(count=Count("id"))
            if row["count"] > 0
        }
        monthly_orders = list(
            Order.objects.filter(created_at__gte=twelve_months_ago)
            .annotate(month=TruncMonth("created_at"))
            .values("month")
            .annotate(count=Count("id"))
            .order_by("month")
        )

        # -- Recent Activity (last 7 days, max 50)
        seven_days_ago = now - timedelta(days=7)
        activities = []

        for u in User.objects.filter(is_buyer=True, date_joined__gte=seven_days_ago).order_by("-date_joined")[:15]:
            activities.append({
                "type": "new_buyer", "user_email": u.email,
                "user_name": (f"{u.first_name} {u.last_name}").strip() or u.email,
                "timestamp": u.date_joined.isoformat(),
            })

        for u in User.objects.filter(is_seller=True, date_joined__gte=seven_days_ago).order_by("-date_joined")[:15]:
            activities.append({
                "type": "new_seller", "user_email": u.email,
                "user_name": (f"{u.first_name} {u.last_name}").strip() or u.email,
                "timestamp": u.date_joined.isoformat(),
            })

        for escrow in Escrow.objects.filter(locked_at__gte=seven_days_ago).select_related("order").order_by("-locked_at")[:15]:
            activities.append({
                "type": "escrow_created", "order_id": escrow.order_id,
                "amount": str(escrow.amount), "timestamp": escrow.locked_at.isoformat(),
            })

        for escrow in Escrow.objects.filter(released_at__gte=seven_days_ago).select_related("order").order_by("-released_at")[:15]:
            activities.append({
                "type": "escrow_released", "order_id": escrow.order_id,
                "amount": str(escrow.amount), "timestamp": escrow.released_at.isoformat(),
            })

        for tx in Transaction.objects.filter(type=Transaction.Type.ESCROW_LOCK, created_at__gte=seven_days_ago).select_related("wallet__user").order_by("-created_at")[:15]:
            activities.append({
                "type": "wallet_locked", "user_email": tx.wallet.user.email,
                "amount": str(tx.amount), "timestamp": tx.created_at.isoformat(),
            })

        for dispute in Dispute.objects.filter(created_at__gte=seven_days_ago).order_by("-created_at")[:15]:
            activities.append({
                "type": "dispute_opened", "dispute_id": dispute.id,
                "reason": dispute.reason or "No reason provided",
                "timestamp": dispute.created_at.isoformat(),
            })

        activities.sort(key=lambda a: a["timestamp"], reverse=True)

        return Response({
            "kpis": {
                "active_buyers": active_buyers,
                "active_sellers": active_sellers,
                "active_demands": active_demands,
                "active_offers": active_offers,
                "escrow_funds_held": str(escrow_funds_held),
                "wallet_transactions_today": wallet_transactions_today,
                "open_disputes": open_disputes,
                "listings_awaiting_review": listings_awaiting_review,
            },
            "charts": {
                "demand_growth": [{"month": e["month"].strftime("%Y-%m"), "count": e["count"]} for e in demand_growth],
                "offer_activity": [{"month": e["month"], **e["data"]} for e in offer_activity],
                "escrow_volume": [{"month": e["month"], **e["data"]} for e in escrow_volume],
                "user_registrations": [{"month": e["month"], **e["data"]} for e in user_registrations],
                "marketplace_transactions": [
                    {"month": e["month"].strftime("%Y-%m"), "count": e["count"], "volume": str(e["volume"])}
                    for e in tx_count
                ],
            },
            "order_status_breakdown": order_status_breakdown,
            "monthly_activity": [
                {"month": e["month"].strftime("%Y-%m"), "count": e["count"]}
                for e in monthly_orders
            ],
            "recent_activity": activities[:50],
        })

    def _merge_monthly(self, qs_a, qs_b, combine_fn):
        lookup = {}
        for entry in qs_a:
            key = entry["month"].strftime("%Y-%m")
            lookup.setdefault(key, {"month": key, "data_a": None, "data_b": None})
            lookup[key]["data_a"] = entry
        for entry in qs_b:
            key = entry["month"].strftime("%Y-%m")
            lookup.setdefault(key, {"month": key, "data_a": None, "data_b": None})
            lookup[key]["data_b"] = entry
        result = []
        for key in sorted(lookup.keys()):
            entry = lookup[key]
            result.append({"month": key, "data": combine_fn([entry["data_a"], entry["data_b"]])})
        return result
