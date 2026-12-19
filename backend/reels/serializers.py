from rest_framework import serializers

from discovery.scoring import linked_demand_payload

from .models import Reel, ReelComment, ReelReport
from .services import reel_media_path


class ReelSerializer(serializers.ModelSerializer):
    creator = serializers.SerializerMethodField()
    creator_id = serializers.IntegerField(source="creator.id", read_only=True)
    creator_name = serializers.SerializerMethodField()
    creator_avatar = serializers.SerializerMethodField()
    creator_is_following = serializers.SerializerMethodField()
    creator_is_seller = serializers.BooleanField(source="creator.is_seller", read_only=True)
    video_url = serializers.SerializerMethodField()
    thumbnail_url = serializers.SerializerMethodField()
    demand = serializers.SerializerMethodField()
    view_count = serializers.SerializerMethodField()
    like_count = serializers.SerializerMethodField()
    save_count = serializers.SerializerMethodField()
    share_count = serializers.SerializerMethodField()
    comment_count = serializers.SerializerMethodField()
    my_like = serializers.SerializerMethodField()
    my_save = serializers.SerializerMethodField()
    is_mine = serializers.SerializerMethodField()
    rank_score = serializers.SerializerMethodField()

    class Meta:
        model = Reel
        fields = (
            "id", "creator", "creator_id", "creator_name", "creator_avatar",
            "creator_is_following", "creator_is_seller", "caption", "video_url", "thumbnail_url",
            "duration_ms", "demand", "view_count", "like_count", "save_count",
            "share_count", "comment_count", "my_like", "my_save", "is_mine",
            "rank_score", "expires_at", "created_at", "updated_at",
            "moderation_status",
        )

    def _absolute(self, field):
        if not field:
            return None
        request = self.context.get("request")
        return request.build_absolute_uri(field.url) if request else field.url

    def _stats(self, obj):
        stats = getattr(obj, "stats", None)
        if stats is not None:
            return stats
        from .services import collect_stats

        stats = collect_stats([obj])
        obj.stats = stats[obj.pk]
        return obj.stats

    def get_creator(self, obj):
        return {"id": obj.creator_id, "name": self.get_creator_name(obj)}

    def get_creator_name(self, obj):
        name = f"{obj.creator.first_name} {obj.creator.last_name}".strip()
        return name or "Anonymous buyer"

    def get_creator_avatar(self, obj):
        return self._absolute(obj.creator.avatar)

    def get_creator_is_following(self, obj):
        request = self.context.get("request")
        user = getattr(request, "user", None)
        if user is None or not user.is_authenticated:
            return False
        if obj.creator_id == user.pk:
            return False
        cached = getattr(request, "_reel_following_ids", None)
        if cached is None:
            from accounts.models import Follow

            cached = set(
                Follow.objects.filter(follower=user).values_list("following_id", flat=True)
            )
            request._reel_following_ids = cached
        return obj.creator_id in cached

    def _signed_media(self, obj, field, kind):
        if not field:
            return None
        request = self.context.get("request")
        user = getattr(request, "user", None)
        viewer_id = user.pk if user is not None and user.is_authenticated else None
        path = reel_media_path(obj.pk, kind, viewer_id)
        return request.build_absolute_uri(path) if request else path

    def get_video_url(self, obj):
        return self._signed_media(obj, obj.video, "video")

    def get_thumbnail_url(self, obj):
        return self._signed_media(obj, obj.thumbnail, "thumbnail")

    def get_demand(self, obj):
        return linked_demand_payload(obj.demand) if obj.demand_id else None

    def get_view_count(self, obj):
        return self._stats(obj)["view_count"]

    def get_like_count(self, obj):
        return self._stats(obj)["like_count"]

    def get_save_count(self, obj):
        return self._stats(obj)["save_count"]

    def get_share_count(self, obj):
        return self._stats(obj)["share_count"]

    def get_comment_count(self, obj):
        return self._stats(obj)["comment_count"]

    def get_my_like(self, obj):
        rows = getattr(obj, "viewer_reactions", None)
        if rows is not None:
            return bool(rows)
        request = self.context.get("request")
        user = getattr(request, "user", None)
        if user is None or not user.is_authenticated:
            return False
        return obj.reactions.filter(user=user).exists()

    def get_my_save(self, obj):
        rows = getattr(obj, "viewer_saves", None)
        if rows is not None:
            return bool(rows)
        request = self.context.get("request")
        user = getattr(request, "user", None)
        if user is None or not user.is_authenticated:
            return False
        return obj.saves.filter(user=user).exists()

    def get_is_mine(self, obj):
        request = self.context.get("request")
        user = getattr(request, "user", None)
        return bool(user and user.is_authenticated and obj.creator_id == user.pk)

    def get_rank_score(self, obj):
        return getattr(obj, "rank_score", None)


class ReelReportSerializer(serializers.ModelSerializer):
    class Meta:
        model = ReelReport
        fields = ("id", "reason", "details", "status", "created_at")


class ReelCommentSerializer(serializers.ModelSerializer):
    user_name = serializers.SerializerMethodField()

    class Meta:
        model = ReelComment
        fields = ("id", "user_name", "content", "created_at")
        read_only_fields = fields

    def get_user_name(self, obj):
        name = f"{obj.user.first_name} {obj.user.last_name}".strip()
        return name or "Marketplace member"
