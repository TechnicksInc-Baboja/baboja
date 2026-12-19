from django.db import transaction
from django.db.models import Q
from django.utils import timezone
from rest_framework import generics, permissions, status, views
from rest_framework.exceptions import PermissionDenied
from rest_framework.response import Response

from common.export_mixin import AdminExportMixin

from accounts.audit import log_audit
from accounts.permissions import IsChief, is_chief
from transactions.models import Wallet

from .models import LoginLog, RiskActivityLog, RiskAlert, UserRisk
from .serializers import (
    AdminRiskActionSerializer,
    AdminRiskAlertActionSerializer,
    AdminUserRiskDetailSerializer,
    AdminUserRiskListSerializer,
    RiskActivityLogSerializer,
    RiskAlertSerializer,
)


class IsAdminStaff(IsChief):
    pass


class AdminRiskOverviewView(views.APIView):
    permission_classes = (permissions.IsAuthenticated, IsAdminStaff)

    def get(self, request):
        total_flagged = UserRisk.objects.exclude(investigation_status="none").count()
        open_alerts = RiskAlert.objects.filter(status="open").count()
        recent_failed_logins = LoginLog.objects.filter(status="failed", created_at__gte=timezone.now() - timezone.timedelta(hours=24)).count()
        total_high_risk = UserRisk.objects.filter(risk_score__gte=70).count()
        return Response({
            "total_flagged": total_flagged,
            "open_alerts": open_alerts,
            "failed_logins_24h": recent_failed_logins,
            "high_risk_users": total_high_risk,
        })


RISK_ORDERING_ALLOWLIST = {
    "risk_score", "-risk_score",
    "investigation_status", "-investigation_status",
    "flagged_at", "-flagged_at",
    "last_reviewed_at", "-last_reviewed_at",
    "created_at", "-created_at",
    "updated_at", "-updated_at",
    "user__email", "-user__email",
}


class AdminUserRiskListView(generics.ListAPIView):
    permission_classes = (permissions.IsAuthenticated, IsAdminStaff)
    serializer_class = AdminUserRiskListSerializer
    filterset_fields = ("investigation_status", "risk_score", "multiple_accounts_detected", "excessive_disputes")
    search_fields = ("user__email", "user__first_name", "user__last_name")

    def get_queryset(self):
        qs = UserRisk.objects.select_related(
            "user", "user__trust_score", "user__wallet"
        ).all()
        risk_min = self.request.query_params.get("risk_min")
        risk_max = self.request.query_params.get("risk_max")
        if risk_min:
            qs = qs.filter(risk_score__gte=risk_min)
        if risk_max:
            qs = qs.filter(risk_score__lte=risk_max)
        status_val = self.request.query_params.get("status")
        if status_val:
            qs = qs.filter(investigation_status=status_val)
        ordering = self.request.query_params.get("ordering", "-risk_score")
        if ordering not in RISK_ORDERING_ALLOWLIST:
            ordering = "-risk_score"
        return qs.order_by(ordering)


class AdminUserRiskDetailView(generics.RetrieveAPIView):
    permission_classes = (permissions.IsAuthenticated, IsAdminStaff)
    serializer_class = AdminUserRiskDetailSerializer
    queryset = UserRisk.objects.select_related("user", "user__trust_score", "user__wallet").all()
    lookup_url_kwarg = "user_id"
    lookup_field = "user_id"


class AdminUserRiskActionView(generics.GenericAPIView):
    permission_classes = (permissions.IsAuthenticated, IsAdminStaff)
    queryset = UserRisk.objects.all()
    serializer_class = AdminRiskActionSerializer
    lookup_url_kwarg = "pk"
    lookup_field = "user_id"

    @transaction.atomic
    def post(self, request, *args, **kwargs):
        risk = self.get_object()
        serializer = AdminRiskActionSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        action = serializer.validated_data["action"]
        note = serializer.validated_data["note"]
        if action == "lock_wallet" and not is_chief(request.user):
            raise PermissionDenied("Only Chief staff or superusers can lock wallets.")
        user = risk.user
        performed_by = request.user
        now = timezone.now()

        if action == "suspend":
            user.is_active = False
            user.account_status = "suspended"
            user.save()
            risk.investigation_status = UserRisk.InvestigationStatus.ESCALATED
            RiskAlert.objects.create(
                user=user, title="User Suspended",
                description=note, severity=RiskAlert.Severity.CRITICAL,
                status=RiskAlert.Status.RESOLVED, resolved_by=performed_by, resolved_at=now,
            )
        elif action == "lock_wallet":
            try:
                wallet = Wallet.objects.select_for_update().get(user=user)
                wallet.locked_at = now
                wallet.locked_by = performed_by
                wallet.sync_status()
                wallet.save(update_fields=("status", "locked_at", "locked_by", "updated_at"))
                risk.investigation_status = UserRisk.InvestigationStatus.INVESTIGATING
                RiskAlert.objects.create(
                    user=user, title="Wallet Locked",
                    description=note, severity=RiskAlert.Severity.HIGH,
                    status=RiskAlert.Status.ACKNOWLEDGED,
                )
            except Wallet.DoesNotExist:
                return Response({"detail": "User has no wallet."}, status=status.HTTP_400_BAD_REQUEST)
        elif action == "investigate":
            risk.investigation_status = UserRisk.InvestigationStatus.INVESTIGATING
            risk.flagged_by = performed_by
            risk.flagged_at = now
            RiskAlert.objects.create(
                user=user, title="Under Investigation",
                description=note, severity=RiskAlert.Severity.MEDIUM,
                status=RiskAlert.Status.OPEN,
            )
        elif action == "mark_safe":
            risk.investigation_status = UserRisk.InvestigationStatus.CLEAR
            risk.risk_score = 0
            risk.last_reviewed_by = performed_by
            risk.last_reviewed_at = now
            user.is_active = True
            user.account_status = "active"
            user.save()
            RiskAlert.objects.create(
                user=user, title="Marked Safe",
                description=note, severity=RiskAlert.Severity.LOW,
                status=RiskAlert.Status.RESOLVED, resolved_by=performed_by, resolved_at=now,
            )
        elif action == "escalate":
            risk.investigation_status = UserRisk.InvestigationStatus.ESCALATED
            RiskAlert.objects.create(
                user=user, title="Escalated to Senior Admin",
                description=note, severity=RiskAlert.Severity.CRITICAL,
                status=RiskAlert.Status.OPEN,
            )
        else:
            return Response({"detail": "Invalid action."}, status=status.HTTP_400_BAD_REQUEST)

        risk.save()
        RiskActivityLog.objects.create(
            user=user, action=action, performed_by=performed_by, note=note,
        )
        log_audit(performed_by, action, "moderation", target_user=user,
                   resource_type="user_risk", resource_id=user.pk, resource_ref=user.email,
                   description=f"Risk action '{action}' on {user.email}: {note}",
                   details={"action": action, "note": note}, request=request)
        return Response({"detail": f"Action '{action}' completed."}, status=status.HTTP_200_OK)


class AdminAlertListView(generics.ListAPIView):
    permission_classes = (permissions.IsAuthenticated, IsAdminStaff)
    serializer_class = RiskAlertSerializer
    filterset_fields = ("severity", "status")

    def get_queryset(self):
        qs = RiskAlert.objects.select_related("user").all()
        ordering = self.request.query_params.get("ordering", "-created_at")
        return qs.order_by(ordering)


class AdminAlertActionView(generics.GenericAPIView):
    permission_classes = (permissions.IsAuthenticated, IsAdminStaff)
    queryset = RiskAlert.objects.all()
    serializer_class = AdminRiskAlertActionSerializer
    lookup_url_kwarg = "pk"

    @transaction.atomic
    def post(self, request, *args, **kwargs):
        alert = self.get_object()
        serializer = AdminRiskAlertActionSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        action = request.query_params.get("action", "acknowledge")
        note = serializer.validated_data.get("note", "")
        now = timezone.now()

        if action == "acknowledge":
            alert.status = RiskAlert.Status.ACKNOWLEDGED
            if alert.user_id:
                risk, _ = UserRisk.objects.get_or_create(user=alert.user)
                if risk.investigation_status != UserRisk.InvestigationStatus.ESCALATED:
                    risk.investigation_status = UserRisk.InvestigationStatus.INVESTIGATING
                risk.flagged_by = request.user
                risk.flagged_at = now
                risk.save()
        elif action == "resolve":
            alert.status = RiskAlert.Status.RESOLVED
            alert.resolved_by = request.user
            alert.resolved_at = now
        elif action == "dismiss":
            alert.status = RiskAlert.Status.DISMISSED
            alert.resolved_by = request.user
            alert.resolved_at = now
        else:
            return Response({"detail": f"Unknown action '{action}'."}, status=status.HTTP_400_BAD_REQUEST)
        alert.save()
        # Acknowledging a user alert is the "Investigate" flow, so it is recorded
        # as an investigation of that user rather than a bare alert acknowledgement.
        log_action = "investigate" if action == "acknowledge" and alert.user_id else action
        # Platform-wide alerts have no user attached, and RiskActivityLog.user is
        # required, so only user alerts can also appear in the Recent Activity feed.
        if alert.user_id:
            RiskActivityLog.objects.create(
                user=alert.user, action=log_action, performed_by=request.user, note=note,
            )
        log_audit(request.user, log_action, "moderation", target_user=alert.user,
                  resource_type="risk_alert", resource_id=alert.pk, resource_ref=alert.title,
                  description=f"Risk alert {action}: {alert.title}",
                  details={"action": action, "note": note}, request=request)
        return Response({"detail": f"Alert {action}d."}, status=status.HTTP_200_OK)


class AdminActivityLogListView(generics.ListAPIView):
    permission_classes = (permissions.IsAuthenticated, IsAdminStaff)
    serializer_class = RiskActivityLogSerializer
    queryset = RiskActivityLog.objects.select_related("user", "performed_by").all().order_by("-created_at")


class AdminUserRiskExportView(AdminExportMixin, views.APIView):
    permission_classes = (permissions.IsAuthenticated, IsAdminStaff)
    export_model = UserRisk
    export_fields = ["id", "user__email", "risk_score", "investigation_status", "flagged_at", "multiple_accounts_detected", "excessive_disputes", "created_at"]
    export_headers = ["ID", "User Email", "Risk Score", "Status", "Flagged At", "Multiple Accounts", "Excessive Disputes", "Created"]
    export_filename = "risk-users"

    def filter_export_queryset(self, qs, request):
        search = request.query_params.get("search", "").strip()
        if search:
            qs = qs.filter(
                Q(user__email__icontains=search) |
                Q(user__first_name__icontains=search) |
                Q(user__last_name__icontains=search)
            )
        status_val = request.query_params.get("status", "").strip()
        if status_val:
            qs = qs.filter(investigation_status=status_val)
        return qs.order_by("-risk_score")
