from datetime import timedelta
from decimal import Decimal

from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand
from django.utils import timezone

from marketplace.models import (
    BuyerRequest,
    Category,
    Escrow,
    Notification,
    Offer,
    Order,
)
from messaging.models import Conversation, Message
from subscriptions.models import SellerSubscription, SubscriptionPlan
from trust.models import TrustScore
from transactions.models import Transaction, Wallet
from procurement.models import ProcurementRequest
from live.models import LiveSession

User = get_user_model()


class Command(BaseCommand):
    help = "Seed the database with sample data for development."

    def add_arguments(self, parser):
        parser.add_argument("--force", action="store_true", help="Clear existing data before seeding.")

    def handle(self, *args, **options):
        if options["force"]:
            self.stdout.write(self.style.WARNING("Clearing existing data..."))
            self.clear_data()

        if self.data_exists():
            self.stdout.write(self.style.WARNING("Data already exists. Use --force to re-seed."))
            return

        self.create_categories()
        self.create_users()
        self.create_wallets()
        self.create_buyer_requests()
        self.create_offers()
        self.accept_offer_and_create_order()
        self.create_conversation_and_messages()
        self.create_notifications()
        self.create_trust_scores()
        self.create_subscription_plan()
        self.create_seller_subscription()
        self.create_live_session()
        self.create_procurement_request()

        self.stdout.write(self.style.SUCCESS("Database seeded successfully."))

    def data_exists(self):
        return Category.objects.exists() or User.objects.exclude(is_superuser=True).exists()

    def clear_data(self):
        LiveSession.objects.all().delete()
        ProcurementRequest.objects.all().delete()
        SellerSubscription.objects.all().delete()
        SubscriptionPlan.objects.all().delete()
        TrustScore.objects.all().delete()
        Notification.objects.all().delete()
        Message.objects.all().delete()
        Conversation.objects.all().delete()
        Transaction.objects.all().delete()
        Wallet.objects.all().delete()
        Escrow.objects.all().delete()
        Order.objects.all().delete()
        Offer.objects.all().delete()
        BuyerRequest.objects.all().delete()
        Category.objects.update(parent=None)
        Category.objects.all().delete()
        User.objects.filter(is_superuser=False).delete()
        self.stdout.write("  Cleared all seed data.")

    def create_categories(self):
        categories = [
            ("Office Furniture", "office-furniture", "Desks, chairs, tables, and office storage solutions."),
            ("Electronics", "electronics", "Computers, phones, tablets, and electronic accessories."),
            ("Industrial Supplies", "industrial-supplies", "Tools, machinery, safety equipment, and industrial goods."),
            ("Printing & Stationery", "printing-stationery", "Printing services, paper products, and office stationery."),
            ("Packaging", "packaging", "Boxes, wraps, labels, and packaging materials."),
            ("IT & Software", "it-software", "Software licenses, cloud services, and IT infrastructure."),
            ("Services", "services", "Consulting, freelance, and professional services."),
            ("Other", "other", "Miscellaneous items not covered by other categories."),
        ]
        for name, slug, desc in categories:
            Category.objects.get_or_create(slug=slug, defaults={"name": name, "description": desc})
        self.stdout.write(f"  Created {len(categories)} categories.")

    def create_users(self):
        now = timezone.now()
        users_data = [
            {"email": "platform@example.com", "username": "platform", "first_name": "Platform", "last_name": "Admin", "is_staff": True, "is_buyer": False, "is_seller": False},
            {"email": "alex@example.com", "username": "alexreyes", "first_name": "Alex", "last_name": "Reyes", "is_buyer": True, "is_seller": False},
            {"email": "sarah@example.com", "username": "sarahchen", "first_name": "Sarah", "last_name": "Chen", "is_buyer": True, "is_seller": False},
            {"email": "techsupply@example.com", "username": "techsupply", "is_seller": True, "is_buyer": False, "is_verified": True},
            {"email": "officedirect@example.com", "username": "officedirect", "is_seller": True, "is_buyer": False, "is_verified": True},
            {"email": "furnituremart@example.com", "username": "furnituremart", "is_seller": True, "is_buyer": False, "is_verified": False},
        ]
        for data in users_data:
            email = data.pop("email")
            username = data.pop("username")
            try:
                user = User.objects.get(email=email)
                created = False
            except User.DoesNotExist:
                user = User(email=email, username=username, **data)
                user.set_password("testpass123")
                user.save()
                created = True
            if created:
                # Create profile
                if user.is_buyer:
                    from accounts.models import BuyerProfile
                    BuyerProfile.objects.get_or_create(user=user, defaults={"bio": f"{user.first_name or 'Buyer'} looking for quality products."})
                if user.is_seller:
                    from accounts.models import SellerProfile
                    business_names = {
                        "techsupply@example.com": "TechSupplyCo",
                        "officedirect@example.com": "OfficeDirect",
                        "furnituremart@example.com": "FurnitureMart",
                    }
                    business_descriptions = {
                        "techsupply@example.com": "Premium office furniture supplier with 10+ years in the industry.",
                        "officedirect@example.com": "Wholesale office solutions with fast nationwide delivery.",
                        "furnituremart@example.com": "Budget-friendly furniture without compromising on quality.",
                    }
                    SellerProfile.objects.get_or_create(
                        user=user,
                        defaults={
                            "business_name": business_names.get(email, ""),
                            "business_description": business_descriptions.get(email, ""),
                            "verification_status": "verified" if email != "furnituremart@example.com" else "pending",
                        },
                    )
        self.stdout.write("  Created 6 users (1 admin, 2 buyers, 3 sellers).")

    def create_wallets(self):
        for user in User.objects.all():
            wallet, created = Wallet.objects.get_or_create(user=user)
            if created:
                Transaction.objects.create(
                    wallet=wallet,
                    type=Transaction.Type.DEPOSIT,
                    amount=Decimal("1000.00"),
                    reference="seed-initial-deposit",
                )
        self.stdout.write("  Created wallets with $1,000 initial deposits for all users.")

    def create_buyer_requests(self):
        office_furniture = Category.objects.get(slug="office-furniture")
        printing = Category.objects.get(slug="printing-stationery")
        electronics = Category.objects.get(slug="electronics")
        alex = User.objects.get(email="alex@example.com")
        sarah = User.objects.get(email="sarah@example.com")

        requests_data = [
            {
                "buyer": alex, "category": office_furniture,
                "title": "Ergonomic office chair – mesh back, adjustable arms",
                "description": "Looking for a high-quality ergonomic office chair with mesh back, adjustable armrests, and lumbar support. Need 10 units for our office expansion. Budget is flexible based on quality.",
                "budget": Decimal("450.00"), "quantity": 10,
                "location": "Chicago, IL", "urgency": BuyerRequest.Urgency.HIGH,
            },
            {
                "buyer": alex, "category": office_furniture,
                "title": "Standing desk – electric height adjustable, 60x30",
                "description": "Need 5 electric standing desks with dual motors, 60x30 inch top. Must support at least 300 lbs. Programmable height presets preferred.",
                "budget": Decimal("700.00"), "quantity": 5,
                "location": "New York, NY", "urgency": BuyerRequest.Urgency.MEDIUM,
            },
            {
                "buyer": sarah, "category": printing,
                "title": "Custom print order – Mizco Printing Limited",
                "description": "Need 500 full-color product catalogues printed on premium gloss paper. Saddle-stitched binding, 32 pages each. Must deliver by end of month.",
                "budget": Decimal("1200.00"), "quantity": 500,
                "location": "Dallas, TX", "urgency": BuyerRequest.Urgency.MEDIUM,
            },
            {
                "buyer": alex, "category": electronics,
                "title": "Wireless presentation system for conference room",
                "description": "Looking for a wireless presentation and conferencing system for our main conference room. Must support AirPlay, Miracast, and HDMI input.",
                "budget": Decimal("2500.00"), "quantity": 1,
                "location": "Chicago, IL", "urgency": BuyerRequest.Urgency.LOW,
            },
        ]
        for data in requests_data:
            BuyerRequest.objects.get_or_create(
                title=data["title"], buyer=data["buyer"],
                defaults=data,
            )
        self.stdout.write("  Created 4 buyer requests.")

    def create_offers(self):
        chair_request = BuyerRequest.objects.get(title__startswith="Ergonomic office chair")
        alex = User.objects.get(email="alex@example.com")
        techsupply = User.objects.get(email="techsupply@example.com")
        officedirect = User.objects.get(email="officedirect@example.com")
        furnituremart = User.objects.get(email="furnituremart@example.com")

        offers_data = [
            {"seller": techsupply, "offered_price": Decimal("375.00"), "delivery_days": 10,
             "message": "High-quality mesh back chairs with adjustable arms. 2-year warranty included. Volume discounts available for bulk orders."},
            {"seller": officedirect, "offered_price": Decimal("420.00"), "delivery_days": 7,
             "message": "Premium ergonomic chair with lumbar support and headrest. White-glove delivery and setup included in price."},
            {"seller": furnituremart, "offered_price": Decimal("350.00"), "delivery_days": 14,
             "message": "Budget-friendly option featuring basic ergonomic design with mesh back. Ships within 2 weeks. 1-year warranty."},
        ]
        for data in offers_data:
            Offer.objects.get_or_create(
                buyer_request=chair_request, seller=data["seller"],
                defaults={**data, "buyer_request": chair_request},
            )
        self.stdout.write("  Created 3 offers on the chair request.")

    def accept_offer_and_create_order(self):
        chair_request = BuyerRequest.objects.get(title__startswith="Ergonomic office chair")
        techsupply = User.objects.get(email="techsupply@example.com")
        alex = User.objects.get(email="alex@example.com")
        offer = Offer.objects.filter(buyer_request=chair_request, seller=techsupply).first()

        if offer and not hasattr(offer, "order"):
            offer.status = Offer.Status.ACCEPTED
            offer.save(update_fields=["status", "updated_at"])
            Offer.objects.filter(buyer_request=chair_request).exclude(pk=offer.pk).update(
                status=Offer.Status.REJECTED,
            )
            chair_request.status = BuyerRequest.Status.ACCEPTED
            chair_request.save(update_fields=["status", "updated_at"])

            order = Order.objects.create(
                buyer=alex, seller=techsupply, offer=offer, buyer_request=chair_request,
            )
            escrow = Escrow.objects.create(order=order, amount=offer.offered_price)
            self.stdout.write(f"  Created order #{order.id} with escrow for TechSupplyCo offer.")
        else:
            self.stdout.write("  Offer already has an order, skipping.")

    def create_conversation_and_messages(self):
        chair_request = BuyerRequest.objects.get(title__startswith="Ergonomic office chair")
        alex = User.objects.get(email="alex@example.com")
        techsupply = User.objects.get(email="techsupply@example.com")
        offer = Offer.objects.filter(buyer_request=chair_request, seller=techsupply).first()
        order = Order.objects.filter(offer=offer).first()

        if order:
            conversation, created = Conversation.objects.get_or_create(
                seller=techsupply, buyer_request=chair_request,
                defaults={
                    "buyer": alex, "order": order,
                    "status": Conversation.Status.ACTIVE,
                },
            )
            if created:
                Message.objects.create(
                    conversation=conversation, sender=techsupply,
                    content="Hi Alex! Thanks for accepting our offer. We'll begin processing your order for 10 ergonomic chairs right away. I'll keep you updated on the progress.",
                )
                Message.objects.create(
                    conversation=conversation, sender=alex,
                    content="Great, thanks! Can you confirm the estimated delivery date? We're hoping to have them by the end of next month.",
                )
                self.stdout.write("  Created conversation with 2 messages.")
        else:
            self.stdout.write("  No order found for conversation, skipping.")

    def create_notifications(self):
        alex = User.objects.get(email="alex@example.com")
        techsupply = User.objects.get(email="techsupply@example.com")
        chair_request = BuyerRequest.objects.get(title__startswith="Ergonomic office chair")

        notifications_data = [
            {"recipient": alex, "type": Notification.Type.OFFER_RECEIVED, "title": "New Offer",
             "message": "TechSupplyCo placed an offer on your request \"Ergonomic office chair\".", "reference_id": chair_request.id},
            {"recipient": alex, "type": Notification.Type.OFFER_RECEIVED, "title": "New Offer",
             "message": "OfficeDirect placed an offer on your request \"Ergonomic office chair\".", "reference_id": chair_request.id},
            {"recipient": techsupply, "type": Notification.Type.OFFER_ACCEPTED, "title": "Offer Accepted",
             "message": "Alex Reyes accepted your offer on \"Ergonomic office chair\".", "reference_id": chair_request.id},
        ]
        for data in notifications_data:
            Notification.objects.create(**data)
        self.stdout.write("  Created 3 notifications.")

    def create_trust_scores(self):
        for user in User.objects.filter(is_seller=True):
            TrustScore.objects.get_or_create(
                user=user,
                defaults={"completed_orders": 12, "disputes_count": 0, "cancellations_count": 1},
            )
        self.stdout.write("  Created trust scores for 3 sellers.")

    def create_subscription_plan(self):
        SubscriptionPlan.objects.get_or_create(
            slug="premium-seller",
            defaults={
                "name": "Premium Seller",
                "price": Decimal("29.99"),
                "duration_days": 30,
                "description": "Unlock advanced features: priority listing, analytics dashboard, and dedicated support.",
                "features": {
                    "priority_listing": True,
                    "analytics": True,
                    "dedicated_support": True,
                    "max_offers": 100,
                },
            },
        )
        self.stdout.write("  Created 1 subscription plan.")

    def create_seller_subscription(self):
        techsupply = User.objects.get(email="techsupply@example.com")
        plan = SubscriptionPlan.objects.first()
        if plan:
            SellerSubscription.objects.get_or_create(
                seller=techsupply, plan=plan,
                defaults={
                    "start_date": timezone.now(),
                    "end_date": timezone.now() + timedelta(days=30),
                    "status": SellerSubscription.Status.ACTIVE,
                },
            )
            self.stdout.write("  Created 1 seller subscription (TechSupplyCo).")

    def create_live_session(self):
        techsupply = User.objects.get(email="techsupply@example.com")
        LiveSession.objects.get_or_create(
            seller=techsupply, title="Office Furniture Showcase – New Arrivals",
            defaults={
                "description": "Join us live as we showcase our latest office furniture collection. Exclusive discounts for live viewers!",
                "status": LiveSession.Status.SCHEDULED,
            },
        )
        self.stdout.write("  Created 1 live session.")

    def create_procurement_request(self):
        sarah = User.objects.get(email="sarah@example.com")
        ProcurementRequest.objects.get_or_create(
            buyer=sarah, title="Bulk order – standing desk converters for 50 workstations",
            defaults={
                "description": "We need 50 height-adjustable standing desk converters for our new office layout. Must fit standard 60x30 desks and support dual monitors.",
                "budget": Decimal("15000.00"), "quantity": 50,
                "deadline": timezone.now() + timedelta(days=45),
                "status": ProcurementRequest.Status.OPEN,
            },
        )
        self.stdout.write("  Created 1 procurement request.")
