from rest_framework import serializers

from .models import StaffActivityLog, StaffPermission, StaffPermissionAssignment, StaffProfile, User


class StaffPermissionSerializer(serializers.ModelSerializer):
    class Meta:
        model = StaffPermission
        fields = ("id", "codename", "label", "description", "group")
        read_only_fields = fields


class StaffActivityLogSerializer(serializers.ModelSerializer):
    staff_name = serializers.SerializerMethodField()
    performed_by_email = serializers.EmailField(source="performed_by.email", read_only=True, allow_null=True)

    class Meta:
        model = StaffActivityLog
        fields = ("id", "staff", "staff_name", "action", "resource_type", "resource_id", "description", "performed_by", "performed_by_email", "created_at")
        read_only_fields = fields

    def get_staff_name(self, obj):
        name = f"{obj.staff.user.first_name} {obj.staff.user.last_name}".strip()
        return name or obj.staff.user.email


class AdminStaffPermissionAssignmentSerializer(serializers.ModelSerializer):
    permission_codename = serializers.CharField(source="permission.codename", read_only=True)
    permission_label = serializers.CharField(source="permission.label", read_only=True)

    class Meta:
        model = StaffPermissionAssignment
        fields = ("id", "permission", "permission_codename", "permission_label", "granted_at")


class AdminStaffListSerializer(serializers.ModelSerializer):
    user_id = serializers.IntegerField(source="user.id", read_only=True)
    user_email = serializers.EmailField(source="user.email", read_only=True)
    user_name = serializers.SerializerMethodField()
    user_avatar = serializers.SerializerMethodField()
    role_label = serializers.CharField(source="get_role_display", read_only=True)
    permission_count = serializers.SerializerMethodField()

    class Meta:
        model = StaffProfile
        fields = (
            "id", "user_id", "user_email", "user_name", "user_avatar",
            "role", "role_label", "department", "performance_score",
            "activity_count", "is_active", "permission_count",
            "assigned_at", "last_activity_at",
        )
        read_only_fields = fields

    def get_user_name(self, obj):
        name = f"{obj.user.first_name} {obj.user.last_name}".strip()
        return name or obj.user.email

    def get_user_avatar(self, obj):
        request = self.context.get("request")
        if obj.user.avatar:
            if request:
                return request.build_absolute_uri(obj.user.avatar.url)
            return obj.user.avatar.url
        return None

    def get_permission_count(self, obj):
        return obj.permissions.count()


class AdminStaffDetailSerializer(serializers.ModelSerializer):
    user_id = serializers.IntegerField(source="user.id", read_only=True)
    user_email = serializers.EmailField(source="user.email", read_only=True)
    user_name = serializers.SerializerMethodField()
    user_avatar = serializers.SerializerMethodField()
    user_is_active = serializers.BooleanField(source="user.is_active", read_only=True)
    user_account_status = serializers.CharField(source="user.account_status", read_only=True)
    user_joined = serializers.DateTimeField(source="user.date_joined", read_only=True)
    role_label = serializers.CharField(source="get_role_display", read_only=True)
    assigned_by_name = serializers.SerializerMethodField()
    permissions = AdminStaffPermissionAssignmentSerializer(many=True, read_only=True)
    activity_logs = serializers.SerializerMethodField()

    class Meta:
        model = StaffProfile
        fields = (
            "id", "user_id", "user_email", "user_name", "user_avatar",
            "user_is_active", "user_account_status", "user_joined",
            "role", "role_label", "department", "performance_score",
            "activity_count", "is_active", "assigned_by", "assigned_by_name",
            "assigned_at", "last_activity_at",
            "permissions", "activity_logs",
        )
        read_only_fields = fields

    def get_user_name(self, obj):
        name = f"{obj.user.first_name} {obj.user.last_name}".strip()
        return name or obj.user.email

    def get_user_avatar(self, obj):
        request = self.context.get("request")
        if obj.user.avatar:
            if request:
                return request.build_absolute_uri(obj.user.avatar.url)
            return obj.user.avatar.url
        return None

    def get_assigned_by_name(self, obj):
        if not obj.assigned_by:
            return None
        name = f"{obj.assigned_by.first_name} {obj.assigned_by.last_name}".strip()
        return name or obj.assigned_by.email

    def get_activity_logs(self, obj):
        return StaffActivityLogSerializer(
            obj.activity_logs.select_related("staff__user", "performed_by").all()[:30],
            many=True,
        ).data


class AdminStaffCreateSerializer(serializers.Serializer):
    user_id = serializers.IntegerField()
    role = serializers.ChoiceField(choices=StaffProfile.FUNCTIONAL_ROLE_CHOICES)
    department = serializers.CharField(required=False, allow_blank=True)

    def validate_user_id(self, value):
        if not User.objects.filter(id=value).exists():
            raise serializers.ValidationError("User not found.")
        if StaffProfile.objects.filter(user_id=value).exists():
            raise serializers.ValidationError("This user is already a staff member.")
        return value

    def validate(self, attrs):
        if "permission_ids" in self.initial_data:
            raise serializers.ValidationError({
                "permission_ids": "Custom permissions are disabled; access is determined by role.",
            })
        return attrs


class AdminStaffUpdateSerializer(serializers.Serializer):
    role = serializers.ChoiceField(choices=StaffProfile.FUNCTIONAL_ROLE_CHOICES, required=False)
    department = serializers.CharField(required=False, allow_blank=True)

    def validate(self, attrs):
        if "permission_ids" in self.initial_data:
            raise serializers.ValidationError({
                "permission_ids": "Custom permissions are disabled; access is determined by role.",
            })
        return attrs


class AdminStaffToggleActiveSerializer(serializers.Serializer):
    note = serializers.CharField(min_length=10)


class AdminStaffStatsSerializer(serializers.Serializer):
    total = serializers.IntegerField()
    active = serializers.IntegerField()
    inactive = serializers.IntegerField()
    role_counts = serializers.DictField(child=serializers.IntegerField())
