from django.contrib.auth.models import AbstractUser
from django.core.exceptions import ValidationError
from django.core.validators import MinValueValidator
from django.db import models

from common.uploads import avatar_upload_to


class AuditLog(models.Model):
    ACTION_GROUPS = [
        ("wallet", "Wallet"),
        ("escrow", "Escrow"),
        ("user", "User"),
        ("staff", "Staff"),
        ("moderation", "Moderation"),
        ("order", "Order"),
    ]

    actor = models.ForeignKey("User", null=True, on_delete=models.SET_NULL, related_name="audit_actions")
    actor_email = models.EmailField(blank=True)
    target_user = models.ForeignKey("User", null=True, blank=True, on_delete=models.SET_NULL, related_name="audit_targets")
    target_email = models.EmailField(blank=True)
    resource_type = models.CharField(max_length=50, blank=True)
    resource_id = models.PositiveIntegerField(null=True, blank=True)
    resource_ref = models.CharField(max_length=255, blank=True)
    action = models.CharField(max_length=50)
    action_group = models.CharField(max_length=30, choices=ACTION_GROUPS)
    description = models.TextField(blank=True)
    details = models.JSONField(default=dict, blank=True)
    status = models.CharField(max_length=20, default="success")
    ip_address = models.GenericIPAddressField(null=True, blank=True)
    user_agent = models.TextField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ("-created_at",)
        indexes = [
            models.Index(fields=["action_group", "-created_at"]),
            models.Index(fields=["resource_type", "resource_id"]),
            models.Index(fields=["actor"]),
            models.Index(fields=["target_user"]),
        ]

    def save(self, *args, **kwargs):
        if self.pk:
            raise NotImplementedError("Audit logs are immutable")
        super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        raise NotImplementedError("Audit logs are immutable")

    def __str__(self):
        return f"[{self.action_group}] {self.action} by {self.actor_email} @ {self.created_at}"


class User(AbstractUser):
    class AccountStatus(models.TextChoices):
        ACTIVE = "active", "Active"
        SUSPENDED = "suspended", "Suspended"
        BANNED = "banned", "Banned"

    class SuspensionSource(models.TextChoices):
        NONPAYMENT = "nonpayment", "Buyer nonpayment"

    email = models.EmailField(unique=True)
    avatar = models.ImageField(upload_to=avatar_upload_to, blank=True)
    is_buyer = models.BooleanField(default=False)
    is_seller = models.BooleanField(default=False)
    is_verified = models.BooleanField(default=False)
    suspended_until = models.DateTimeField(null=True, blank=True)
    suspension_source = models.CharField(
        max_length=20,
        choices=SuspensionSource.choices,
        blank=True,
        default="",
    )
    buyer_nonpayment_strikes = models.PositiveIntegerField(default=0)
    account_status = models.CharField(max_length=10, choices=AccountStatus.choices, default=AccountStatus.ACTIVE)
    status_changed_at = models.DateTimeField(null=True, blank=True)
    status_changed_by = models.ForeignKey("self", null=True, blank=True, on_delete=models.SET_NULL)
    # Presence for the standalone chat app. Updated by a client heartbeat and
    # by chat polling, never by the existing messaging screens.
    last_seen_at = models.DateTimeField(null=True, blank=True, db_index=True)

    USERNAME_FIELD = "email"
    REQUIRED_FIELDS = ["username"]

    def clean(self):
        if self.is_staff or self.is_superuser:
            return

        if self.is_buyer and self.is_seller:
            raise ValidationError("User cannot be both a buyer and a seller.")
            
    def save(self, *args, **kwargs):
        self.full_clean()
        super().save(*args, **kwargs)
        
    @property 
    def role(self): 
        if self.is_buyer: 
            return "buyer" 
        if self.is_seller: 
            return "seller" 
        if self.is_staff:
            return "admin"
        # Neither buyer nor seller nor staff: never report "admin", otherwise
        # clients show admin navigation to accounts that the guard rejects.
        return "user"

    @property
    def full_name(self):
        return f"{self.first_name} {self.last_name}".strip() or self.email
    
    def __str__(self):
        return self.email


class BuyerProfile(models.Model):
    user = models.OneToOneField(User, on_delete=models.CASCADE, related_name="buyer_profile")
    bio = models.TextField(blank=True)

    def __str__(self):
        return f"Buyer: {self.user.email}"


class UserBlock(models.Model):
    """A user has blocked another user.

    Deterministic data for the matching-engine eligibility rules: a
    seller blocked by a buyer (either direction of the block) is excluded
    from matching notifications for that buyer's demands.
    """
    blocker = models.ForeignKey(
        User, on_delete=models.CASCADE, related_name="blocks_initiated",
    )
    blocked = models.ForeignKey(
        User, on_delete=models.CASCADE, related_name="blocked_by",
    )
    reason = models.CharField(max_length=200, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("-created_at",)
        unique_together = ("blocker", "blocked")
        indexes = [models.Index(fields=["blocked", "blocker"])]

    def __str__(self):
        return f"{self.blocker_id} blocked {self.blocked_id}"


class Follow(models.Model):
    """One user follows another user.

    Relationship data only: it feeds demand discovery (RelationshipScore and
    the "Following" feed tab). It never grants offer eligibility — the
    matching engine and offer permissions stay authoritative.
    """
    follower = models.ForeignKey(
        User, on_delete=models.CASCADE, related_name="following",
    )
    following = models.ForeignKey(
        User, on_delete=models.CASCADE, related_name="followers",
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("-created_at",)
        unique_together = ("follower", "following")
        constraints = [
            models.CheckConstraint(
                condition=~models.Q(follower=models.F("following")),
                name="follow_no_self_follow",
            ),
        ]
        indexes = [
            models.Index(fields=["follower", "created_at"]),
            models.Index(fields=["following", "created_at"]),
        ]

    def __str__(self):
        return f"{self.follower_id} follows {self.following_id}"


class SellerProfile(models.Model):
    class Availability(models.TextChoices):
        AVAILABLE = "available", "Available"
        LIMITED_CAPACITY = "limited_capacity", "Limited Capacity"
        BUSY = "busy", "Busy"
        UNAVAILABLE = "unavailable", "Unavailable"

    user = models.OneToOneField(User, on_delete=models.CASCADE, related_name="seller_profile")
    business_name = models.CharField(max_length=200, blank=True)
    business_description = models.TextField(blank=True)
    verification_status = models.CharField(
        max_length=20,
        choices=(("unverified", "Unverified"), ("pending", "Pending"), ("verified", "Verified")),
        default="unverified",
    )

    # ── Matching-engine capability data ─────────────────────────────
    # Populated by the seller; consumed by apps.matching_engine for supplier
    # recommendation (specialisation, geography, delivery coverage, capacity
    # and availability). All fields are blank/default safe so existing rows
    # need no backfill.

    location = models.CharField(
        max_length=150, blank=True,
        help_text="Business location, e.g. 'Lagos, Nigeria'",
    )
    delivery_coverage = models.CharField(
        max_length=500, blank=True,
        help_text="Comma-separated areas served, e.g. 'Lagos, Ibadan, Nationwide'",
    )
    specializations = models.ManyToManyField(
        "marketplace.Category", blank=True,
        related_name="specialist_sellers",
        help_text="Primary product/service categories this seller actively supplies",
    )
    max_concurrent_orders = models.PositiveIntegerField(
        null=True, blank=True, validators=[MinValueValidator(1)],
        help_text="Maximum simultaneous orders; leave empty for unlimited",
    )
    is_accepting_orders = models.BooleanField(
        default=True,
        help_text="Legacy opt-out switch; turn off to be excluded from new order matching",
    )

    # ── Supplier intelligence (Phase 2) ─────────────────────────────
    # Structured supplier profile data. Everything is optional/blank-safe.
    # The matching engine treats missing data permissively so sellers who
    # never fill these in partake in matching exactly as before.

    secondary_categories = models.ManyToManyField(
        "marketplace.Category", blank=True,
        related_name="secondary_sellers",
        help_text="Secondary categories this seller can also supply",
    )
    product_specializations = models.CharField(
        max_length=500, blank=True,
        help_text="Comma-separated product specialisations, e.g. 'ergonomic chairs, standing desks'",
    )
    service_specializations = models.CharField(
        max_length=500, blank=True,
        help_text="Comma-separated service specialisations, e.g. 'installation, bulk delivery'",
    )
    customisation_options = models.CharField(
        max_length=500, blank=True,
        help_text="Supported customisation options, e.g. 'branding, engraving, colour choice'",
    )
    brands_supplied = models.CharField(
        max_length=500, blank=True,
        help_text="Brands or product types supplied, comma-separated",
    )

    # ── Geographic coverage (Phase 2) ───────────────────────────────
    operating_state = models.CharField(
        max_length=100, blank=True,
        help_text="State the business operates from",
    )
    operating_city = models.CharField(
        max_length=100, blank=True,
        help_text="City the business operates from",
    )
    service_area = models.CharField(
        max_length=300, blank=True,
        help_text="Operating address or general service area description",
    )
    states_served = models.CharField(
        max_length=500, blank=True,
        help_text="Comma-separated list of states the seller serves",
    )
    cities_served = models.CharField(
        max_length=500, blank=True,
        help_text="Comma-separated list of cities the seller serves",
    )
    supports_nationwide = models.BooleanField(
        default=False,
        help_text="Seller supports nationwide delivery",
    )

    # ── Availability (Phase 2) ───────────────────────────────────────
    # Seller-declared availability state. Semantics live in
    # apps.matching_engine.selectors.get_seller_availability:
    #   AVAILABLE         → normal matching
    #   LIMITED_CAPACITY  → only demands within remaining capacity
    #                       (requires a declared max_concurrent_orders)
    #   BUSY              → no new matching opportunities
    #   UNAVAILABLE       → excluded from matching
    # Administrator restrictions (SellerMatchingStatus / account status)
    # always take precedence over this field; the engine excludes those
    # sellers first regardless of what is stored here.
    availability = models.CharField(
        max_length=20,
        choices=Availability.choices,
        default=Availability.AVAILABLE,
        help_text="Seller-declared availability state for new matching",
    )

    def __str__(self):
        return f"Seller: {self.user.email}"


class SellerCategoryCapacity(models.Model):
    """Per-category fulfilment capacity declared by a seller.

    There is no inventory/product model in this platform, so declared
    capacity is modelled per (seller, category) — the granularity the
    matching engine can actually act on. A seller's capacity is NOT
    assumed uniform across products: each category row stands alone and
    absences mean "unspecified", never "zero".
    """
    seller_profile = models.ForeignKey(
        SellerProfile, on_delete=models.CASCADE, related_name="category_capacities",
    )
    category = models.ForeignKey(
        "marketplace.Category", on_delete=models.CASCADE, related_name="seller_capacities",
    )
    max_supply_qty = models.PositiveIntegerField(
        null=True, blank=True,
        help_text="Maximum supply quantity per order/period for this category; empty = unspecified",
    )
    min_order_qty = models.PositiveIntegerField(
        null=True, blank=True,
        help_text="Minimum order quantity accepted for this category; empty = no minimum",
    )
    available_qty = models.PositiveIntegerField(
        null=True, blank=True,
        help_text="Quantity currently available where the seller tracks inventory; empty = not tracked",
    )
    supports_partial_fulfilment = models.BooleanField(
        default=False,
        help_text="Seller can fulfil part of a larger order in this category",
    )
    estimated_fulfilment_days = models.PositiveIntegerField(
        null=True, blank=True,
        help_text="Typical fulfilment duration in days for this category",
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=("seller_profile", "category"),
                name="unique_seller_category_capacity",
            ),
        ]
        ordering = ("category__name",)

    def __str__(self):
        return f"{self.seller_profile} capacity for {self.category}"


class StaffProfile(models.Model):
    class Role(models.TextChoices):
        CHIEF = "chief", "Chief"
        STAFF = "staff", "Staff"
        SUPER_ADMIN = "super_admin", "Super Admin"
        FINANCE_OFFICER = "finance_officer", "Finance Officer"
        ESCROW_OFFICER = "escrow_officer", "Escrow Officer"
        MODERATOR = "moderator", "Moderator"
        SUPPORT_AGENT = "support_agent", "Support Agent"
        TRUST_SAFETY = "trust_safety", "Trust & Safety Officer"

    FUNCTIONAL_ROLE_CHOICES = (
        (Role.CHIEF, Role.CHIEF.label),
        (Role.STAFF, Role.STAFF.label),
    )
    FUNCTIONAL_ROLES = tuple(role for role, _label in FUNCTIONAL_ROLE_CHOICES)

    user = models.OneToOneField(User, on_delete=models.CASCADE, related_name="staff_profile")
    role = models.CharField(max_length=20, choices=Role.choices)
    department = models.CharField(max_length=100, blank=True)
    performance_score = models.DecimalField(max_digits=5, decimal_places=2, default=0)
    activity_count = models.PositiveIntegerField(default=0)
    is_active = models.BooleanField(default=True)
    assigned_by = models.ForeignKey(User, null=True, on_delete=models.SET_NULL, related_name="assigned_staff")
    assigned_at = models.DateTimeField(auto_now_add=True)
    last_activity_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ("-assigned_at",)

    def __str__(self):
        return f"{self.get_role_display()}: {self.user.email}"


class StaffPermission(models.Model):
    codename = models.CharField(max_length=100, unique=True)
    label = models.CharField(max_length=200)
    description = models.TextField(blank=True)
    group = models.CharField(max_length=50, blank=True)

    def __str__(self):
        return self.label


class StaffPermissionAssignment(models.Model):
    staff_profile = models.ForeignKey(StaffProfile, on_delete=models.CASCADE, related_name="permissions")
    permission = models.ForeignKey(StaffPermission, on_delete=models.CASCADE)
    granted_by = models.ForeignKey(User, null=True, on_delete=models.SET_NULL)
    granted_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        unique_together = ("staff_profile", "permission")

    def __str__(self):
        return f"{self.staff_profile} → {self.permission}"


class StaffActivityLog(models.Model):
    staff = models.ForeignKey(StaffProfile, on_delete=models.CASCADE, related_name="activity_logs")
    action = models.CharField(max_length=100)
    resource_type = models.CharField(max_length=50, blank=True)
    resource_id = models.PositiveIntegerField(null=True, blank=True)
    description = models.TextField(blank=True)
    performed_by = models.ForeignKey(User, null=True, on_delete=models.SET_NULL)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("-created_at",)

    def __str__(self):
        return f"{self.action} by {self.staff}"
