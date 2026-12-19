"""Seed demo data for the matching engine end-to-end.

Creates users, demands, seller history, trust scores, and runs the
matching engine so the seller dashboard shows matchable demands.

Usage:
    python manage.py seed_matching_demo [--force]
"""
import logging
from decimal import Decimal

from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand
from django.utils import timezone

logger = logging.getLogger(__name__)
User = get_user_model()

PASSWORD = "password123"


class Command(BaseCommand):
    help = "Seed demo data for the matching engine end-to-end."

    def add_arguments(self, parser):
        parser.add_argument("--force", action="store_true",
                            help="Clear existing matching demo data before seeding.")

    def handle(self, *args, **options):
        if options["force"]:
            self._clear()

        if self._data_exists() and not options["force"]:
            self.stdout.write(self.style.WARNING(
                "Matching demo data already exists. Use --force to re-seed."))
            return

        self._ensure_categories()
        self._ensure_platform_settings()

        admin = self._get_or_create_user("admin@demo.com", "Admin", "User",
                                         is_staff=True, is_superuser=True)
        buyer = self._get_or_create_user("buyer@demo.com", "Jane", "Buyer",
                                         is_buyer=True)
        seller1 = self._get_or_create_user("metalworks@demo.com", "Metal", "Works",
                                           is_seller=True, is_verified=True,
                                           business_name="MetalWorks Furniture",
                                           business_desc="Premium metal office furniture manufacturer.")
        seller2 = self._get_or_create_user("gadgetco@demo.com", "Gadget", "Co",
                                           is_seller=True, is_verified=True,
                                           business_name="GadgetCo Electronics",
                                           business_desc="Wholesale electronics and accessories.")
        seller3 = self._get_or_create_user("officemax@demo.com", "Office", "Max",
                                           is_seller=True, is_verified=True,
                                           business_name="OfficeMax Supplies",
                                           business_desc="One-stop shop for office furniture and electronics.")

        office_cat = self._get_category("office-furniture")
        electronics_cat = self._get_category("electronics")

        self._ensure_wallets_and_deposits()

        # Create seller history (offers/orders) in their categories
        # so get_eligible_seller_ids() finds them
        self._create_seller_history(seller1, office_cat, buyer, admin)
        self._create_seller_history(seller2, electronics_cat, buyer, admin)
        self._create_seller_history(seller3, office_cat, buyer, admin)
        self._create_seller_history(seller3, electronics_cat, buyer, admin)

        # Create trust data
        self._create_trust_data(seller1, seller2, seller3)

        # Create buyer requests
        demands_data = [
            {"buyer": buyer, "category": office_cat,
             "title": "Standing Desk with Monitor Arm – electric height adjustable",
             "description": "Need 3 electric standing desks with dual motors, 60x30 inch surface. "
                            "Must support at least 300 lbs. Prefer programmable height presets. "
                            "Also need compatible monitor arms.",
             "budget": Decimal("750.00"), "quantity": 3,
             "location": "New York, NY", "urgency": "high"},
            {"buyer": buyer, "category": electronics_cat,
             "title": "Wireless Mechanical Keyboard & Mouse Combo – 10 units",
             "description": "Looking for 10 wireless mechanical keyboard and mouse combos for "
                            "our development team. Must have backlit keys, ergonomic design, "
                            "and long battery life. Budget is per unit.",
             "budget": Decimal("180.00"), "quantity": 10,
             "location": "New York, NY", "urgency": "medium"},
            {"buyer": buyer, "category": office_cat,
             "title": "Office Partition Screens – 20 units for open-plan layout",
             "description": "Need 20 fabric-covered office partition screens, approximately "
                            "60x48 inches each. Must be sound-absorbing and easy to install. "
                            "Prefer neutral colors (grey or beige).",
             "budget": Decimal("320.00"), "quantity": 20,
             "location": "Chicago, IL", "urgency": "low"},
        ]

        created_demands = []
        for data in demands_data:
            demand = self._create_demand(data)
            if demand:
                created_demands.append(demand)

        # Enable matching config
        self._ensure_matching_config()

        # Create SellerMatchingStatus entries
        self._create_seller_statuses(seller1, seller2, seller3)

        # Run matcher for each demand
        from ...services.matcher import Matcher
        matcher = Matcher()
        results = []
        for demand in created_demands:
            did = demand.id
            self.stdout.write(f"  Running matching for demand#{did} '{demand.title[:50]}...'")
            try:
                scores = matcher.run_for_demand(did)
                results.append((did, len(scores)))
                self.stdout.write(f"    -> Scored {len(scores)} sellers")
            except Exception as e:
                self.stdout.write(self.style.ERROR(f"    -> Failed: {e}"))
                results.append((did, 0))

        # Create MatchNotificationLog entries so sellers see "matched" status
        self._create_match_notification_logs(created_demands, [seller1, seller2, seller3])

        total_scored = sum(r[1] for r in results)
        self.stdout.write(self.style.SUCCESS(
            f"\nDone. Created {len(created_demands)} demands, "
            f"scored {total_scored} seller-demand pairs across "
            f"{len(results)} matching runs."))
        self.stdout.write(self.style.SUCCESS(
            f"\nDemo users (password: {PASSWORD}):"))
        self.stdout.write(f"  Admin:    admin@demo.com")
        self.stdout.write(f"  Buyer:    buyer@demo.com")
        self.stdout.write(f"  Seller 1: metalworks@demo.com  (Office Furniture)")
        self.stdout.write(f"  Seller 2: gadgetco@demo.com     (Electronics)")
        self.stdout.write(f"  Seller 3: officemax@demo.com   (Office + Electronics)")

    # ── helpers ─────────────────────────────────────────────────────

    def _clear(self):
        from ...models import (DemandMatchState, DemandStateLog,
                               MatchNotificationLog, MatchOfferTracking,
                               NotificationWave, NotificationWaveLog,
                               ScoreRecord, SellerMatchingStatus,
                               SellerTrustScore, TrustSnapshot)
        from marketplace.models import BuyerRequest, Offer, Order, Escrow
        from messaging.models import Conversation, Message
        objs = [
            MatchOfferTracking, MatchNotificationLog,
            NotificationWaveLog, NotificationWave, ScoreRecord,
            DemandStateLog, DemandMatchState, SellerTrustScore,
            TrustSnapshot, SellerMatchingStatus,
            Message, Conversation, Escrow, Order, Offer, BuyerRequest,
        ]
        for m in objs:
            m.objects.filter().delete()
        User.objects.filter(
            email__in=["admin@demo.com", "buyer@demo.com",
                       "metalworks@demo.com", "gadgetco@demo.com",
                       "officemax@demo.com"]
        ).delete()
        self.stdout.write("  Cleared existing matching demo data.")

    def _data_exists(self):
        from ...models import DemandMatchState
        return DemandMatchState.objects.exists()

    def _ensure_categories(self):
        from marketplace.models import Category
        for slug, name in [("office-furniture", "Office Furniture"),
                           ("electronics", "Electronics")]:
            Category.objects.get_or_create(slug=slug, defaults={
                "name": name, "description": f"{name} category"})
        self.stdout.write("  Categories ready.")

    def _ensure_platform_settings(self):
        from platform_settings.models import PlatformSetting as PlatformSettings
        PlatformSettings.objects.get_or_create(pk=1, defaults={
            "platform_name": "BuyerDriven",
        })

    def _get_or_create_user(self, email, first, last, is_staff=False,
                            is_superuser=False, is_buyer=False,
                            is_seller=False, is_verified=False,
                            business_name="", business_desc=""):
        try:
            user = User.objects.get(email=email)
            created = False
        except User.DoesNotExist:
            user = User(
                email=email, username=email.replace("@", "_").replace(".", "_"),
                first_name=first, last_name=last,
                is_staff=is_staff, is_superuser=is_superuser,
                is_buyer=is_buyer, is_seller=is_seller,
                is_verified=is_verified,
                account_status="active",
            )
            user.set_password(PASSWORD)
            user.save()
            created = True

        if created:
            from accounts.models import BuyerProfile, SellerProfile
            if is_buyer:
                BuyerProfile.objects.get_or_create(
                    user=user, defaults={"bio": f"{first} {last} looking for quality products."})
            if is_seller:
                SellerProfile.objects.get_or_create(
                    user=user, defaults={
                        "business_name": business_name or f"{first}{last} Co.",
                        "business_description": business_desc or f"{first} {last} is a verified seller.",
                        "verification_status": "verified",
                    })
        return user

    def _get_category(self, slug):
        from marketplace.models import Category
        return Category.objects.get(slug=slug)

    def _ensure_wallets_and_deposits(self):
        from transactions.models import Transaction, Wallet
        for user in User.objects.filter(
            email__in=["admin@demo.com", "buyer@demo.com",
                       "metalworks@demo.com", "gadgetco@demo.com",
                       "officemax@demo.com"]
        ):
            wallet, created = Wallet.objects.get_or_create(user=user)
            if created:
                Transaction.objects.create(
                    wallet=wallet, type=Transaction.Type.DEPOSIT,
                    amount=Decimal("1000.00"), reference="matching-demo-deposit",
                )
        self.stdout.write("  Wallets ready.")

    def _create_seller_history(self, seller, category, buyer, admin):
        """Create a completed order in the given category so seller is eligible."""
        from marketplace.models import BuyerRequest, Offer, Order, Escrow

        title = f"Demo order for {seller.get_full_name() or seller.email} in {category.name}"
        demand, _ = BuyerRequest.objects.get_or_create(
            title=title, buyer=buyer, category=category,
            defaults={
                "description": "Seed data for matching demo.",
                "budget": Decimal("100.00"), "quantity": 1,
                "status": "completed",
                "is_public": False,
                "moderation_status": "approved",
            },
        )
        demand.status = "completed"
        demand.moderation_status = "approved"
        demand.is_public = False
        demand.save(update_fields=["status", "moderation_status", "is_public"])

        offer, _ = Offer.objects.get_or_create(
            buyer_request=demand, seller=seller,
            defaults={
                "offered_price": Decimal("100.00"),
                "delivery_days": 7,
                "message": "Demo offer for seeding.",
                "status": "accepted",
            },
        )

        order, created = Order.objects.get_or_create(
            offer=offer, buyer=buyer, seller=seller, buyer_request=demand,
        )
        if created:
            order.status = "completed"
            order.completed_at = timezone.now()
            order.total_amount = Decimal("100.00")
            order.save(update_fields=["status", "completed_at", "total_amount"])
            Escrow.objects.get_or_create(
                order=order, defaults={"amount": Decimal("100.00")})

    def _create_trust_data(self, *sellers):
        from ...models import SellerTrustScore, TrustSnapshot
        for i, seller in enumerate(sellers):
            score = 70 + i * 10  # 70, 80, 90
            SellerTrustScore.objects.update_or_create(
                seller_id=seller.id,
                defaults={
                    "trust_score": Decimal(str(score)),
                    "positive_reviews": 10 + i * 5,
                    "negative_reviews": max(0, 2 - i),
                    "fraud_flags": 0,
                    "completed_orders": 15 + i * 5,
                    "dispute_count": max(0, 1 - i),
                },
            )
            TrustSnapshot.objects.create(
                seller_id=seller.id,
                total_score=Decimal(str(score)),
                completed_orders=15 + i * 5,
                on_time_delivery_rate=Decimal("95.00"),
                avg_response_time_hours=Decimal(str(4 - i)),
                dispute_rate=Decimal(str(max(0, 1 - i))),
                factors={"source": "seed_matching_demo"},
            )
        self.stdout.write(f"  Created trust data for {len(sellers)} sellers.")

    def _create_demand(self, data):
        """Create a BuyerRequest and set it up for matching."""
        from marketplace.models import BuyerRequest
        demand, created = BuyerRequest.objects.get_or_create(
            title=data["title"], buyer=data["buyer"],
            defaults={
                "category": data["category"],
                "description": data["description"],
                "budget": data["budget"],
                "quantity": data["quantity"],
                "location": data["location"],
                "urgency": data["urgency"],
                "status": "open",
                "is_public": True,
                "moderation_status": "approved",
            },
        )
        if not created:
            self.stdout.write(f"  Demand '{data['title'][:40]}...' already exists, using it.")
        else:
            # Set moderation to approved so it's visible and ready for matching
            demand.moderation_status = "approved"
            demand.is_public = True
            demand.save(update_fields=["moderation_status", "is_public"])
            self.stdout.write(f"  Created demand#{demand.id}: {data['title'][:50]}...")

        # Create DemandMatchState and transition to MATCHING
        from ...models import DemandMatchState
        state, _ = DemandMatchState.objects.get_or_create(
            demand_id=demand.id,
            defaults={"status": DemandMatchState.Status.DRAFT},
        )
        if state.status == DemandMatchState.Status.DRAFT:
            try:
                state.transition_to(DemandMatchState.Status.APPROVED, reason="seed_demo")
                state.transition_to(DemandMatchState.Status.MATCHING, reason="seed_demo")
            except ValueError as e:
                self.stdout.write(f"    State transition skipped: {e}")
        elif state.status != DemandMatchState.Status.MATCHING:
            state.status = DemandMatchState.Status.MATCHING
            state.is_active = True
            state.save(update_fields=["status", "is_active"])

        return demand

    def _ensure_matching_config(self):
        from ...models import MatchingConfig
        config, _ = MatchingConfig.objects.get_or_create(pk=1)
        config.matching_enabled = True
        config.matching_paused = False
        config.enable_ai_matching = True
        config.enable_wave_notifications = True
        config.semantic_matching_enabled = True
        config.save(update_fields=[
            "matching_enabled", "matching_paused",
            "enable_ai_matching", "enable_wave_notifications",
            "semantic_matching_enabled",
        ])
        self.stdout.write("  MatchingConfig enabled.")

    def _create_seller_statuses(self, *sellers):
        from ...models import SellerMatchingStatus
        for seller in sellers:
            SellerMatchingStatus.objects.get_or_create(
                seller_id=seller.id,
                defaults={"whitelisted": False, "suspended": False, "banned": False},
            )
        self.stdout.write(f"  Created seller statuses for {len(sellers)} sellers.")

    def _create_match_notification_logs(self, demands, sellers):
        from ...models import MatchNotificationLog
        count = 0
        for demand in demands:
            for seller in sellers:
                _, created = MatchNotificationLog.objects.get_or_create(
                    demand_id=demand.id, seller_id=seller.id,
                    defaults={
                        "threshold_used": 0.7,
                        "status": MatchNotificationLog.Status.SENT,
                    },
                )
                if created:
                    count += 1
        self.stdout.write(f"  Created {count} match notification log entries.")
