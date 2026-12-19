from django.db import models
from django.http import StreamingHttpResponse
from django.utils import timezone
from rest_framework import generics, permissions, serializers, status, views
from rest_framework.response import Response

from .audit import log_audit
from .models import AuditLog
from .permissions import HasStaffPermission


class AuditLogSerializer(serializers.ModelSerializer):
    actor_name = serializers.SerializerMethodField()
    target_name = serializers.SerializerMethodField()

    class Meta:
        model = AuditLog
        fields = (
            "id", "actor", "actor_email", "actor_name",
            "target_user", "target_email", "target_name",
            "resource_type", "resource_id", "resource_ref",
            "action", "action_group", "description", "details",
            "status", "ip_address", "user_agent", "created_at",
        )
        read_only_fields = fields

    def get_actor_name(self, obj):
        if obj.actor:
            name = f"{obj.actor.first_name} {obj.actor.last_name}".strip()
            return name or obj.actor.email
        return obj.actor_email or "System"

    def get_target_name(self, obj):
        if obj.target_user:
            name = f"{obj.target_user.first_name} {obj.target_user.last_name}".strip()
            return name or obj.target_user.email
        return obj.target_email or "—"


class AuditLogStatsSerializer(serializers.Serializer):
    total = serializers.IntegerField()
    group_counts = serializers.DictField(child=serializers.IntegerField())
    today_count = serializers.IntegerField()


class AuditLogListView(generics.ListAPIView):
    permission_classes = (permissions.IsAuthenticated, HasStaffPermission)
    required_staff_permission = "view_activity_logs"
    serializer_class = AuditLogSerializer

    def get_queryset(self):
        qs = AuditLog.objects.select_related("actor", "target_user").all()
        params = self.request.query_params

        if params.get("action_group"):
            qs = qs.filter(action_group=params["action_group"])
        if params.get("action"):
            qs = qs.filter(action=params["action"])
        if params.get("status"):
            qs = qs.filter(status=params["status"])
        if params.get("actor"):
            qs = qs.filter(actor_id=params["actor"])
        if params.get("target_user"):
            qs = qs.filter(target_user_id=params["target_user"])
        if params.get("resource_type"):
            qs = qs.filter(resource_type=params["resource_type"])
        if params.get("date_from"):
            qs = qs.filter(created_at__gte=params["date_from"])
        if params.get("date_to"):
            qs = qs.filter(created_at__lte=params["date_to"])

        search = params.get("search", "").strip()
        if search:
            qs = qs.filter(
                models.Q(id__icontains=search)
                | models.Q(actor_email__icontains=search)
                | models.Q(target_email__icontains=search)
                | models.Q(description__icontains=search)
                | models.Q(resource_ref__icontains=search)
                | models.Q(action__icontains=search)
            )

        ordering = params.get("ordering", "-created_at")
        return qs.order_by(ordering)


class AuditLogStatsView(views.APIView):
    permission_classes = (permissions.IsAuthenticated, HasStaffPermission)
    required_staff_permission = "view_activity_logs"

    def get(self, request):
        total = AuditLog.objects.count()
        today = timezone.now().replace(hour=0, minute=0, second=0, microsecond=0)
        today_count = AuditLog.objects.filter(created_at__gte=today).count()
        group_counts = dict(
            AuditLog.objects.values("action_group")
            .annotate(cnt=models.Count("id"))
            .values_list("action_group", "cnt")
        )
        data = AuditLogStatsSerializer({"total": total, "group_counts": group_counts, "today_count": today_count}).data
        return Response(data)


class AuditLogExportView(views.APIView):
    permission_classes = (permissions.IsAuthenticated, HasStaffPermission)
    required_staff_permission = "view_activity_logs"

    def get(self, request):
        fmt = request.query_params.get("fmt", "csv")
        qs = AuditLog.objects.select_related("actor", "target_user").all().order_by("-created_at")

        params = request.query_params
        if params.get("date_from"):
            qs = qs.filter(created_at__gte=params["date_from"])
        if params.get("date_to"):
            qs = qs.filter(created_at__lte=params["date_to"])
        if params.get("action_group"):
            qs = qs.filter(action_group=params["action_group"])
        if params.get("action"):
            qs = qs.filter(action=params["action"])
        if params.get("status"):
            qs = qs.filter(status=params["status"])
        search = params.get("search", "").strip()
        if search:
            qs = qs.filter(
                models.Q(id__icontains=search)
                | models.Q(actor_email__icontains=search)
                | models.Q(target_email__icontains=search)
                | models.Q(description__icontains=search)
                | models.Q(resource_ref__icontains=search)
                | models.Q(action__icontains=search)
            )

        if fmt == "json":
            data = AuditLogSerializer(qs[:10000], many=True).data
            return Response(data)

        rows = qs.values_list(
            "id", "actor_email", "target_email", "resource_type",
            "resource_ref", "action_group", "action", "description",
            "status", "ip_address", "created_at",
        )[:10000]

        response = StreamingHttpResponse(
            self._csv_stream(rows),
            content_type="text/csv",
        )
        response["Content-Disposition"] = 'attachment; filename="audit-log.csv"'
        return response

    def _csv_stream(self, rows):
        header = [
            "ID", "Actor", "Target", "Resource Type", "Resource Ref",
            "Group", "Action", "Description", "Status", "IP Address", "Timestamp",
        ]
        yield ",".join(header) + "\n"
        for row in rows:
            escaped = [str(v).replace(",", " ") if v else "" for v in row]
            yield ",".join(escaped) + "\n"
