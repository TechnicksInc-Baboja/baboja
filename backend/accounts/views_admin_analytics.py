from datetime import timedelta
from decimal import Decimal

from django.db import models
from django.db.models.functions import TruncDay, TruncWeek, TruncMonth, TruncYear
from django.utils import timezone
from rest_framework import permissions, status, views
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response

from marketplace.models import BuyerRequest, Offer, Order, Escrow
from accounts.permissions import HasStaffPermission
from transactions.models import Transaction, EscrowLedger, Wallet
from .models import User

PERIOD_MAP = {
    "daily": TruncDay,
    "weekly": TruncWeek,
    "monthly": TruncMonth,
    "yearly": TruncYear,
}

DATE_FORMAT_MAP = {
    "daily": "%Y-%m-%d",
    "weekly": "%Y-%W",
    "monthly": "%Y-%m",
    "yearly": "%Y",
}


def _resolve_trunc(period):
    return PERIOD_MAP.get(period, TruncMonth)


def _fmt_date(dt, period):
    return dt.strftime(DATE_FORMAT_MAP.get(period, "%Y-%m"))


def _advance_period(cursor, period):
    if period == "daily":
        return cursor + timedelta(days=1)
    if period == "weekly":
        return cursor + timedelta(weeks=1)
    if period == "monthly":
        if cursor.month == 12:
            return cursor.replace(year=cursor.year + 1, month=1, day=1)
        return cursor.replace(month=cursor.month + 1, day=1)
    return cursor.replace(year=cursor.year + 1, month=1, day=1)


def _get_date_range(period, date_from=None, date_to=None):
    now = timezone.now()
    if period == "daily":
        default_start = now - timedelta(days=30)
    elif period == "weekly":
        default_start = now - timedelta(weeks=12)
    elif period == "yearly":
        default_start = now - timedelta(days=365 * 5)
    else:
        default_start = now - timedelta(days=365)

    start = date_from if date_from else default_start
    end = date_to if date_to else now
    return start, end


def _parse_iso_date(value, field_name):
    try:
        parsed = timezone.datetime.fromisoformat(value)
    except (TypeError, ValueError):
        raise ValidationError(
            {field_name: "Invalid date. Use ISO 8601, for example 2026-01-31."}
        )
    return parsed if timezone.is_aware(parsed) else timezone.make_aware(parsed)


def _resolve_dates(period, from_str=None, to_str=None):
    date_from, date_to = _get_date_range(period)
    if from_str:
        date_from = _parse_iso_date(from_str, "from")
    if to_str:
        dt = _parse_iso_date(to_str, "to").replace(
            hour=23, minute=59, second=59, microsecond=999999
        )
        date_to = dt
    return date_from, date_to


def _previous_range(start, end, period):
    delta = end - start
    return start - delta, end - delta


def _aggregate_by_period(qs, period, date_field="created_at", extra=None):
    trunc_fn = _resolve_trunc(period)
    annotations = {"count": models.Count("id")}
    if extra:
        annotations.update(extra)
    return (
        qs.annotate(period_key=trunc_fn(date_field))
        .values("period_key")
        .annotate(**annotations)
        .order_by("period_key")
    )


def _aggregate_sum_by_period(qs, period, sum_field, date_field="created_at", extra=None):
    trunc_fn = _resolve_trunc(period)
    annotations = {"count": models.Count("id"), "total": models.Sum(sum_field)}
    if extra:
        annotations.update(extra)
    return (
        qs.annotate(period_key=trunc_fn(date_field))
        .values("period_key")
        .annotate(**annotations)
        .order_by("period_key")
    )


def _format_chart_data(rows, period, fill_gaps=True, start=None, end=None):
    data = {}
    field_names = set()
    for r in rows:
        key = _fmt_date(r["period_key"], period)
        row = {"key": key}
        for k, v in r.items():
            if k == "period_key":
                continue
            if isinstance(v, Decimal):
                row[k] = str(v)
            else:
                row[k] = v
            field_names.add(k)
        data[key] = row

    if fill_gaps and start and end:
        result = []
        cursor = start
        while cursor <= end:
            key = _fmt_date(cursor, period)
            if key in data:
                result.append(data[key])
            else:
                zero_row = {"key": key}
                for f in field_names:
                    zero_row[f] = 0 if f != "total" else "0"
                result.append(zero_row)
            cursor = _advance_period(cursor, period)
        return result

    return list(data.values())


def _compute_change(current, previous):
    try:
        prev = float(previous) if previous is not None else 0
        cur = float(current) if current is not None else 0
    except (TypeError, ValueError):
        return None
    if prev and prev > 0:
        return round((cur - prev) / prev * 100, 1)
    return None


def _build_kpi(current, previous, sparkline, current_fmt=None):
    cur_val = float(current) if current is not None else 0
    prev_val = float(previous) if previous is not None else 0
    if current_fmt == "currency":
        cur_display = str(current) if current is not None else "0.00"
        prev_display = str(previous) if previous is not None else "0.00"
    else:
        cur_display = int(cur_val)
        prev_display = int(prev_val)
    return {
        "current": cur_display,
        "previous": prev_display,
        "change_pct": _compute_change(cur_val, prev_val),
        "sparkline": [str(v) if isinstance(v, Decimal) else v for v in sparkline] if current_fmt == "currency" else [int(v) if not isinstance(v, str) else int(float(v)) for v in sparkline],
    }


REVENUE_FIELDS = (
    "order_commissions",
    "seller_contact_fees",
    "buyer_contact_fees",
    "reel_post_fees",
    "reel_comment_fees",
)


def _revenue_category_queries(start, end):
    base = {
        "created_at__range": (start, end),
        "status": Transaction.Status.COMPLETED,
    }
    return {
        "order_commissions": Transaction.objects.filter(
            **base, type=Transaction.Type.COMMISSION,
        ),
        "seller_contact_fees": Transaction.objects.filter(
            **base,
            type=Transaction.Type.CONTACT_FEE_CREDIT,
            reference__startswith="CONTACT_FEE_RECIP_",
        ),
        "buyer_contact_fees": Transaction.objects.filter(
            **base,
            type=Transaction.Type.CONTACT_FEE_CREDIT,
            reference__startswith="BUYER_CONTACT_FEE_",
        ),
        "reel_post_fees": Transaction.objects.filter(
            **base,
            type=Transaction.Type.REEL_FEE_CREDIT,
            reference__startswith="REEL_POST_",
        ),
        "reel_comment_fees": Transaction.objects.filter(
            **base,
            type=Transaction.Type.REEL_FEE_CREDIT,
            reference__startswith="REEL_COMMENT_ACCESS_",
        ),
    }


def _revenue_total(start, end):
    return sum(
        (
            queryset.aggregate(total=models.Sum("amount"))["total"]
            or Decimal("0.00")
            for queryset in _revenue_category_queries(start, end).values()
        ),
        Decimal("0.00"),
    )


def _revenue_chart_data(period, start, end):
    rows_by_key = {}
    for field, queryset in _revenue_category_queries(start, end).items():
        for row in _aggregate_sum_by_period(queryset, period, "amount"):
            key = _fmt_date(row["period_key"], period)
            entry = rows_by_key.setdefault(
                key,
                {
                    "key": key,
                    **{name: "0" for name in REVENUE_FIELDS},
                    "transaction_fees": "0",
                    "ledger_fees": "0",
                    "total": "0",
                },
            )
            entry[field] = str(row["total"] or Decimal("0.00"))

    for entry in rows_by_key.values():
        entry["total"] = str(
            sum((Decimal(entry[field]) for field in REVENUE_FIELDS), Decimal("0.00"))
        )
        # Keep the original response fields for existing API clients. The
        # escrow ledger mirrors commission transactions, so it is not added
        # to revenue a second time.
        entry["transaction_fees"] = entry["order_commissions"]

    return [rows_by_key[key] for key in sorted(rows_by_key)]


class AdminAnalyticsOverview(views.APIView):
    permission_classes = (permissions.IsAuthenticated, HasStaffPermission)
    required_staff_permission = "view_reports"

    def get(self, request):
        period = request.query_params.get("period", "monthly")
        date_from, date_to = _resolve_dates(
            period,
            request.query_params.get("from"),
            request.query_params.get("to"),
        )

        prev_from, prev_to = _previous_range(date_from, date_to, period)

        def _period_count(qs, field, f, t):
            return qs.filter(**{f"{field}__range": (f, t)}).count()

        def _period_sum(qs, field, sum_field, f, t):
            result = qs.filter(**{f"{field}__range": (f, t)}).aggregate(s=models.Sum(sum_field))
            return result["s"] or 0

        cur_demands = _period_count(BuyerRequest.objects, "created_at", date_from, date_to)
        prev_demands = _period_count(BuyerRequest.objects, "created_at", prev_from, prev_to)
        demand_sparkline = [
            r["count"]
            for r in _aggregate_by_period(
                BuyerRequest.objects.filter(created_at__range=(date_from, date_to)),
                period,
            )
        ]

        cur_offers = _period_count(Offer.objects, "created_at", date_from, date_to)
        prev_offers = _period_count(Offer.objects, "created_at", prev_from, prev_to)
        offer_sparkline = [
            r["count"]
            for r in _aggregate_by_period(
                Offer.objects.filter(created_at__range=(date_from, date_to)),
                period,
            )
        ]

        cur_escrow_vol = _period_sum(Escrow.objects, "locked_at", "amount", date_from, date_to)
        prev_escrow_vol = _period_sum(Escrow.objects, "locked_at", "amount", prev_from, prev_to)
        escrow_sparkline = [
            str(r["total"]) if isinstance(r.get("total"), Decimal) else str(r.get("total", 0))
            for r in _aggregate_sum_by_period(
                Escrow.objects.filter(locked_at__range=(date_from, date_to)),
                period,
                "amount",
                date_field="locked_at",
            )
        ]

        cur_tx_vol = _period_sum(Transaction.objects, "created_at", "amount", date_from, date_to)
        prev_tx_vol = _period_sum(Transaction.objects, "created_at", "amount", prev_from, prev_to)
        wallet_sparkline = [
            str(r["total"])
            for r in _aggregate_sum_by_period(
                Transaction.objects.filter(created_at__range=(date_from, date_to)),
                period,
                "amount",
            )
        ]

        cur_users = _period_count(User.objects, "date_joined", date_from, date_to)
        prev_users = _period_count(User.objects, "date_joined", prev_from, prev_to)
        user_sparkline = [
            r["count"]
            for r in _aggregate_by_period(
                User.objects.filter(date_joined__range=(date_from, date_to)),
                period,
                date_field="date_joined",
            )
        ]

        cur_revenue = _revenue_total(date_from, date_to)
        prev_revenue = _revenue_total(prev_from, prev_to)
        revenue_sparkline = []

        # Conversion: demands created → received offers → order created → escrow funded → released
        cur_demands_qs = BuyerRequest.objects.filter(created_at__range=(date_from, date_to))
        stage1 = cur_demands_qs.count()
        stage2 = cur_demands_qs.filter(offers__isnull=False).distinct().count()
        stage3 = cur_demands_qs.filter(orders__isnull=False).distinct().count()
        stage4 = cur_demands_qs.filter(orders__escrow__funded_at__isnull=False).distinct().count()
        stage5 = cur_demands_qs.filter(orders__escrow__released_at__isnull=False).distinct().count()

        conversion = {
            "demands_created": stage1,
            "offers_received": stage2,
            "orders_created": stage3,
            "escrows_funded": stage4,
            "escrows_released": stage5,
            "demand_to_offer_rate": round(stage2 / stage1 * 100, 1) if stage1 else 0,
            "demand_to_order_rate": round(stage3 / stage1 * 100, 1) if stage1 else 0,
            "demand_to_release_rate": round(stage5 / stage1 * 100, 1) if stage1 else 0,
        }

        return Response({
            "period": period,
            "from": date_from.isoformat(),
            "to": date_to.isoformat(),
            "kpis": {
                "demands": _build_kpi(cur_demands, prev_demands, demand_sparkline, current_fmt="count"),
                "offers": _build_kpi(cur_offers, prev_offers, offer_sparkline, current_fmt="count"),
                "escrow_volume": _build_kpi(
                    cur_escrow_vol, prev_escrow_vol, escrow_sparkline, current_fmt="currency"
                ),
                "wallet_volume": _build_kpi(
                    cur_tx_vol, prev_tx_vol, wallet_sparkline, current_fmt="currency"
                ),
                "user_acquisition": _build_kpi(cur_users, prev_users, user_sparkline),
                "revenue": _build_kpi(
                    cur_revenue, prev_revenue, revenue_sparkline, current_fmt="currency"
                ),
            },
            "conversion": conversion,
        })


class AdminAnalyticsDemands(views.APIView):
    permission_classes = (permissions.IsAuthenticated, HasStaffPermission)
    required_staff_permission = "view_demands"

    def get(self, request):
        period = request.query_params.get("period", "monthly")
        date_from, date_to = _resolve_dates(
            period,
            request.query_params.get("from"),
            request.query_params.get("to"),
        )

        qs = BuyerRequest.objects.filter(created_at__range=(date_from, date_to))
        rows = _aggregate_by_period(
            qs, period,
            extra={
                "open": models.Count("id", filter=models.Q(status=BuyerRequest.Status.OPEN)),
                "matched": models.Count("id", filter=models.Q(status=BuyerRequest.Status.MATCHED)),
                "accepted": models.Count("id", filter=models.Q(status=BuyerRequest.Status.ACCEPTED)),
                "completed": models.Count("id", filter=models.Q(status=BuyerRequest.Status.COMPLETED)),
                "cancelled": models.Count("id", filter=models.Q(status=BuyerRequest.Status.CANCELLED)),
            },
        )
        data = _format_chart_data(rows, period, start=date_from, end=date_to)
        return Response({"period": period, "from": date_from.isoformat(), "to": date_to.isoformat(), "data": data})


class AdminAnalyticsOffers(views.APIView):
    permission_classes = (permissions.IsAuthenticated, HasStaffPermission)
    required_staff_permission = "view_offers"

    def get(self, request):
        period = request.query_params.get("period", "monthly")
        date_from, date_to = _resolve_dates(
            period,
            request.query_params.get("from"),
            request.query_params.get("to"),
        )

        qs = Offer.objects.filter(created_at__range=(date_from, date_to))
        rows = _aggregate_by_period(
            qs, period,
            extra={
                "pending": models.Count("id", filter=models.Q(status=Offer.Status.PENDING)),
                "accepted": models.Count("id", filter=models.Q(status=Offer.Status.ACCEPTED)),
                "rejected": models.Count("id", filter=models.Q(status=Offer.Status.REJECTED)),
                "withdrawn": models.Count("id", filter=models.Q(status=Offer.Status.WITHDRAWN)),
            },
        )
        data = _format_chart_data(rows, period, start=date_from, end=date_to)
        return Response({"period": period, "from": date_from.isoformat(), "to": date_to.isoformat(), "data": data})


class AdminAnalyticsEscrows(views.APIView):
    permission_classes = (permissions.IsAuthenticated, HasStaffPermission)
    required_staff_permission = "view_escrows"

    def get(self, request):
        period = request.query_params.get("period", "monthly")
        date_from, date_to = _resolve_dates(
            period,
            request.query_params.get("from"),
            request.query_params.get("to"),
        )

        locked = _aggregate_sum_by_period(
            Escrow.objects.filter(locked_at__range=(date_from, date_to)),
            period, "amount", date_field="locked_at",
        )
        released = _aggregate_sum_by_period(
            Escrow.objects.filter(released_at__range=(date_from, date_to)),
            period, "amount", date_field="released_at",
        )

        locked_by_key = {}
        for r in locked:
            key = _fmt_date(r["period_key"], period)
            locked_by_key[key] = {"locked_count": r["count"], "locked_volume": str(r["total"])}

        released_by_key = {}
        for r in released:
            key = _fmt_date(r["period_key"], period)
            released_by_key[key] = {"released_count": r["count"], "released_volume": str(r["total"])}

        data = {}
        all_keys = set(locked_by_key.keys()) | set(released_by_key.keys())
        for key in sorted(all_keys):
            entry = {"key": key}
            if key in locked_by_key:
                entry.update(locked_by_key[key])
            if key in released_by_key:
                entry.update(released_by_key[key])
            data[key] = entry

        return Response({
            "period": period,
            "from": date_from.isoformat(),
            "to": date_to.isoformat(),
            "data": [data[k] for k in sorted(data.keys())],
        })


class AdminAnalyticsWallets(views.APIView):
    permission_classes = (permissions.IsAuthenticated, HasStaffPermission)
    required_staff_permission = "view_wallets"

    def get(self, request):
        period = request.query_params.get("period", "monthly")
        date_from, date_to = _resolve_dates(
            period,
            request.query_params.get("from"),
            request.query_params.get("to"),
        )

        rows = _aggregate_sum_by_period(
            Transaction.objects.filter(created_at__range=(date_from, date_to)),
            period, "amount",
            extra={
                "deposit_vol": models.Sum("amount", filter=models.Q(type=Transaction.Type.DEPOSIT)),
                "withdrawal_vol": models.Sum("amount", filter=models.Q(type=Transaction.Type.WITHDRAWAL)),
                "escrow_lock_vol": models.Sum("amount", filter=models.Q(type=Transaction.Type.ESCROW_LOCK)),
                "escrow_release_vol": models.Sum("amount", filter=models.Q(type=Transaction.Type.ESCROW_RELEASE)),
            },
        )
        data = _format_chart_data(rows, period, start=date_from, end=date_to)
        return Response({"period": period, "from": date_from.isoformat(), "to": date_to.isoformat(), "data": data})


class AdminAnalyticsUsers(views.APIView):
    permission_classes = (permissions.IsAuthenticated, HasStaffPermission)
    required_staff_permission = "view_users"

    def get(self, request):
        period = request.query_params.get("period", "monthly")
        date_from, date_to = _resolve_dates(
            period,
            request.query_params.get("from"),
            request.query_params.get("to"),
        )

        rows = _aggregate_by_period(
            User.objects.filter(date_joined__range=(date_from, date_to)),
            period, date_field="date_joined",
            extra={
                "buyers": models.Count("id", filter=models.Q(is_buyer=True)),
                "sellers": models.Count("id", filter=models.Q(is_seller=True)),
            },
        )
        data = _format_chart_data(rows, period, start=date_from, end=date_to)
        return Response({"period": period, "from": date_from.isoformat(), "to": date_to.isoformat(), "data": data})


class AdminAnalyticsRevenue(views.APIView):
    permission_classes = (permissions.IsAuthenticated, HasStaffPermission)
    required_staff_permission = "view_reports"

    def get(self, request):
        period = request.query_params.get("period", "monthly")
        date_from, date_to = _resolve_dates(
            period,
            request.query_params.get("from"),
            request.query_params.get("to"),
        )

        return Response({
            "period": period,
            "from": date_from.isoformat(),
            "to": date_to.isoformat(),
            "data": _revenue_chart_data(period, date_from, date_to),
        })


class AdminAnalyticsConversion(views.APIView):
    permission_classes = (permissions.IsAuthenticated, HasStaffPermission)
    required_staff_permission = "view_reports"

    def get(self, request):
        period = request.query_params.get("period", "monthly")
        date_from, date_to = _resolve_dates(
            period,
            request.query_params.get("from"),
            request.query_params.get("to"),
        )

        trunc_fn = _resolve_trunc(period)
        demand_rows = (
            BuyerRequest.objects.filter(created_at__range=(date_from, date_to))
            .annotate(period_key=trunc_fn("created_at"))
            .values("period_key")
            .annotate(
                total=models.Count("id"),
                with_offers=models.Count("id", filter=models.Q(offers__isnull=False)),
                with_orders=models.Count("id", filter=models.Q(orders__isnull=False)),
                with_escrow_funded=models.Count("id", filter=models.Q(orders__escrow__funded_at__isnull=False)),
                with_escrow_released=models.Count("id", filter=models.Q(orders__escrow__released_at__isnull=False)),
            )
            .order_by("period_key")
        )

        data = {}
        for r in demand_rows:
            key = _fmt_date(r["period_key"], period)
            t = r["total"]
            data[key] = {
                "key": key,
                "demands_created": t,
                "offers_received": r["with_offers"],
                "orders_created": r["with_orders"],
                "escrows_funded": r["with_escrow_funded"],
                "escrows_released": r["with_escrow_released"],
                "demand_to_offer_rate": round(r["with_offers"] / t * 100, 1) if t else 0,
                "demand_to_order_rate": round(r["with_orders"] / t * 100, 1) if t else 0,
                "demand_to_release_rate": round(r["with_escrow_released"] / t * 100, 1) if t else 0,
            }

        ZERO_BUCKET = {"demands_created": 0, "offers_received": 0, "orders_created": 0,
                        "escrows_funded": 0, "escrows_released": 0,
                        "demand_to_offer_rate": 0, "demand_to_order_rate": 0, "demand_to_release_rate": 0}

        result = []
        cursor = date_from
        while cursor <= date_to:
            key = _fmt_date(cursor, period)
            if key in data:
                result.append(data[key])
            else:
                result.append({"key": key, **ZERO_BUCKET})
            cursor = _advance_period(cursor, period)

        return Response({
            "period": period,
            "from": date_from.isoformat(),
            "to": date_to.isoformat(),
            "data": result,
        })


class AdminAnalyticsDrillDown(views.APIView):
    permission_classes = (permissions.IsAuthenticated, HasStaffPermission)
    required_staff_permission = "view_reports"

    def get(self, request):
        metric = request.query_params.get("metric", "demands")
        period_start = request.query_params.get("period_start")
        granularity = request.query_params.get("granularity", "daily")

        if not period_start:
            return Response({"error": "period_start is required"}, status=status.HTTP_400_BAD_REQUEST)

        try:
            start = timezone.make_aware(timezone.datetime.fromisoformat(period_start))
        except ValueError:
            return Response({"error": "invalid period_start"}, status=status.HTTP_400_BAD_REQUEST)

        if granularity == "daily":
            end = start + timedelta(days=1)
        elif granularity == "weekly":
            end = start + timedelta(weeks=1)
        elif granularity == "monthly":
            if start.month == 12:
                end = start.replace(year=start.year + 1, month=1)
            else:
                end = start.replace(month=start.month + 1)
        else:
            end = start + timedelta(days=365)

        if metric == "demands":
            rows = _aggregate_by_period(
                BuyerRequest.objects.filter(created_at__range=(start, end)),
                "daily",
            )
        elif metric == "offers":
            rows = _aggregate_by_period(
                Offer.objects.filter(created_at__range=(start, end)),
                "daily",
            )
        elif metric == "escrows":
            rows = _aggregate_sum_by_period(
                Escrow.objects.filter(locked_at__range=(start, end)),
                "daily", "amount", date_field="locked_at",
            )
        elif metric == "wallets":
            rows = _aggregate_sum_by_period(
                Transaction.objects.filter(created_at__range=(start, end)),
                "daily", "amount",
            )
        elif metric == "users":
            rows = _aggregate_by_period(
                User.objects.filter(date_joined__range=(start, end)),
                "daily", date_field="date_joined",
            )
        elif metric == "revenue":
            return Response({
                "metric": metric,
                "period_start": period_start,
                "granularity": granularity,
                "data": _revenue_chart_data("daily", start, end),
            })
        else:
            return Response({"error": f"unknown metric: {metric}"}, status=status.HTTP_400_BAD_REQUEST)

        return Response({
            "metric": metric,
            "period_start": period_start,
            "granularity": granularity,
            "data": _format_chart_data(rows, "daily", start=start, end=end),
        })


class AdminAnalyticsExport(views.APIView):
    permission_classes = (permissions.IsAuthenticated, HasStaffPermission)
    required_staff_permission = "view_reports"

    def get(self, request):
        metric = request.query_params.get("metric", "demands")
        period = request.query_params.get("period", "monthly")
        fmt = request.query_params.get("fmt", "csv")
        date_from, date_to = _resolve_dates(
            period,
            request.query_params.get("from"),
            request.query_params.get("to"),
        )

        metric_map = {
            "demands": ("BuyerRequest", ["period_key", "count", "open", "matched", "accepted", "completed", "cancelled"]),
            "offers": ("Offer", ["period_key", "count", "pending", "accepted", "rejected", "withdrawn"]),
            "escrows": ("Escrow", ["period_key", "locked_count", "locked_volume", "released_count", "released_volume"]),
            "wallets": ("Transaction", ["period_key", "count", "total", "deposit_vol", "withdrawal_vol", "escrow_lock_vol", "escrow_release_vol"]),
            "users": ("User", ["period_key", "count", "buyers", "sellers"]),
            "revenue": ("Revenue", ["key", *REVENUE_FIELDS, "total"]),
            "conversion": ("Conversion", ["period_key", "demands_created", "offers_received", "orders_created", "escrows_funded", "escrows_released", "demand_to_offer_rate", "demand_to_order_rate", "demand_to_release_rate"]),
        }

        if metric not in metric_map:
            return Response({"error": f"unknown metric: {metric}"}, status=status.HTTP_400_BAD_REQUEST)

        view_map = {
            "demands": AdminAnalyticsDemands,
            "offers": AdminAnalyticsOffers,
            "escrows": AdminAnalyticsEscrows,
            "wallets": AdminAnalyticsWallets,
            "users": AdminAnalyticsUsers,
            "revenue": AdminAnalyticsRevenue,
            "conversion": AdminAnalyticsConversion,
        }

        view_instance = view_map[metric]()
        view_instance.request = request
        resp = view_instance.get(request)
        chart_data = resp.data.get("data", [])

        label, fields = metric_map[metric]

        if fmt == "csv":
            import csv
            from django.http import HttpResponse
            response = HttpResponse(content_type="text/csv")
            response["Content-Disposition"] = f'attachment; filename="{metric}_{period}.csv"'
            writer = csv.writer(response)
            writer.writerow(fields)
            for row in chart_data:
                writer.writerow([row.get(f, "") for f in fields])
            return response

        return Response(chart_data)
