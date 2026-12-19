from rest_framework import serializers

from discovery.scoring import linked_demand_payload

from .models import Story, StoryMedia, StoryReport
from .services import story_media_path


class StoryMediaSerializer(serializers.ModelSerializer):
    url = serializers.SerializerMethodField()

    class Meta:
        model = StoryMedia
        fields = ("id", "media_type", "url")

    def get_url(self, obj):
        if not obj.file:
            return None
        request = self.context.get("request")
        user = getattr(request, "user", None)
        viewer_id = user.pk if user is not None and user.is_authenticated else None
        path = story_media_path(obj.pk, viewer_id)
        return request.build_absolute_uri(path) if request else path


class StorySerializer(serializers.ModelSerializer):
    creator = serializers.SerializerMethodField()
    creator_id = serializers.IntegerField(source="creator.id", read_only=True)
    creator_name = serializers.SerializerMethodField()
    creator_avatar = serializers.SerializerMethodField()
    creator_is_following = serializers.SerializerMethodField()
    demand = serializers.SerializerMethodField()
    media = StoryMediaSerializer(many=True, read_only=True)
    view_count = serializers.SerializerMethodField()
    reaction_count = serializers.SerializerMethodField()
    my_reaction = serializers.SerializerMethodField()
    is_viewed = serializers.SerializerMethodField()
    is_hidden = serializers.SerializerMethodField()
    is_mine = serializers.SerializerMethodField()
    is_expired = serializers.SerializerMethodField()

    class Meta:
        model = Story
        fields = (
            "id", "creator", "creator_id", "creator_name", "creator_avatar",
            "creator_is_following", "body", "media", "demand", "created_at",
            "updated_at", "expires_at", "view_count", "reaction_count",
            "my_reaction", "is_viewed", "is_hidden", "is_mine", "is_expired",
            "moderation_status",
        )

    def get_creator(self, obj):
        return {"id": obj.creator_id, "name": self.get_creator_name(obj)}

    def get_creator_name(self, obj):
        name = f"{obj.creator.first_name} {obj.creator.last_name}".strip()
        return name or "Anonymous buyer"

    def get_creator_avatar(self, obj):
        if not obj.creator.avatar:
            return None
        request = self.context.get("request")
        return (
            request.build_absolute_uri(obj.creator.avatar.url)
            if request else obj.creator.avatar.url
        )

    def get_creator_is_following(self, obj):
        request = self.context.get("request")
        user = getattr(request, "user", None)
        if user is None or not user.is_authenticated:
            return False
        if obj.creator_id == user.pk:
            return False
        cached = getattr(request, "_story_following_ids", None)
        if cached is None:
            from accounts.models import Follow

            cached = set(
                Follow.objects.filter(follower=user).values_list("following_id", flat=True)
            )
            request._story_following_ids = cached
        return obj.creator_id in cached

    def get_demand(self, obj):
        return linked_demand_payload(obj.demand)

    def get_view_count(self, obj):
        annotated = getattr(obj, "view_count", None)
        return annotated if annotated is not None else obj.views.count()

    def get_reaction_count(self, obj):
        annotated = getattr(obj, "reaction_count", None)
        return annotated if annotated is not None else obj.reactions.count()

    def get_my_reaction(self, obj):
        rows = getattr(obj, "viewer_reactions", None)
        if rows is not None:
            return rows[0].reaction if rows else None
        request = self.context.get("request")
        user = getattr(request, "user", None)
        if user is None or not user.is_authenticated:
            return None
        row = obj.reactions.filter(user=user).first()
        return row.reaction if row else None

    def get_is_viewed(self, obj):
        rows = getattr(obj, "viewer_views", None)
        if rows is not None:
            return bool(rows)
        request = self.context.get("request")
        user = getattr(request, "user", None)
        if user is None or not user.is_authenticated:
            return False
        return obj.views.filter(viewer=user).exists()

    def get_is_hidden(self, obj):
        rows = getattr(obj, "viewer_hides", None)
        if rows is not None:
            return bool(rows)
        request = self.context.get("request")
        user = getattr(request, "user", None)
        if user is None or not user.is_authenticated:
            return False
        return obj.hides.filter(user=user).exists()

    def get_is_mine(self, obj):
        request = self.context.get("request")
        user = getattr(request, "user", None)
        return bool(user and user.is_authenticated and obj.creator_id == user.pk)

    def get_is_expired(self, obj):
        from django.utils import timezone

        return obj.expires_at <= timezone.now()


class StoryReportSerializer(serializers.ModelSerializer):
    class Meta:
        model = StoryReport
        fields = ("id", "reason", "details", "status", "created_at")
