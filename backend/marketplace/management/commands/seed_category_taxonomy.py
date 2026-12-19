from django.core.management.base import BaseCommand
from django.utils.text import slugify

from marketplace.models import Category, CategoryAttribute


TAXONOMY = (
    ("Vehicles", "Vehicle purchases, parts and services.", (
        ("Cars & SUVs", (("Sedans", ()), ("SUVs", ()), ("Pickup Trucks", ()))),
        ("Motorcycles", (("Street Motorcycles", ()), ("Scooters", ()))),
        ("Commercial Vehicles", (("Buses", ()), ("Trucks", ()))),
        ("Vehicle Parts & Accessories", (("Engine Parts", (("Filters", ()), ("Batteries", ()))), ("Tyres & Wheels", ()))),
    )),
    ("Property", "Residential and commercial property.", (
        ("Residential Property", (("Apartments", ()), ("Houses", ()), ("Land", ()))),
        ("Commercial Property", (("Offices", ()), ("Retail Spaces", ()), ("Warehouses", ()))),
        ("Short Lets", (("Apartments", ()), ("Holiday Homes", ()))),
    )),
    ("Phones & Tablets", "Mobile phones, tablets and accessories.", (
        ("Mobile Phones", (("Android Phones", ()), ("iPhones", ()))),
        ("Tablets", (("Android Tablets", ()), ("iPads", ()))),
        ("Phone Accessories", (("Cases & Covers", ()), ("Chargers & Cables", ()))),
        ("Wearables", (("Smartwatches", ()), ("Fitness Trackers", ()))),
    )),
    ("Electronics", "Consumer electronics and household devices.", (
        ("Computers", (("Laptops", ()), ("Desktop Computers", ()), ("Computer Parts", ()))),
        ("Televisions", (("LED TVs", ()), ("OLED TVs", ()))),
        ("Audio Equipment", (("Speakers", ()), ("Headphones", ()))),
        ("Cameras", (("Digital Cameras", ()), ("Camera Accessories", ()))),
    )),
    ("Home, Furniture & Appliances", "Home furnishings, appliances and decor.", (
        ("Furniture", (("Sofas & Chairs", ()), ("Beds & Mattresses", ()), ("Dining Furniture", ()))),
        ("Home Appliances", (("Kitchen Appliances", ()), ("Laundry Appliances", ()))),
        ("Home Decor", (("Lighting", ()), ("Rugs & Curtains", ()))),
        ("Kitchen & Dining", (("Cookware", ()), ("Tableware", ()))),
    )),
    ("Fashion", "Clothing, footwear and fashion accessories.", (
        ("Clothing", (("Men's Clothing", ()), ("Women's Clothing", ()), ("Children's Clothing", ()))),
        ("Footwear", (("Shoes", ()), ("Sandals", ()), ("Boots", ()))),
        ("Bags & Accessories", (("Bags", ()), ("Watches", ()), ("Jewellery", ()))),
    )),
    ("Beauty & Personal Care", "Beauty, grooming and personal-care products.", (
        ("Skincare", (("Cleansers", ()), ("Moisturisers", ()), ("Sunscreen", ()))),
        ("Haircare", (("Shampoo & Conditioners", ()), ("Hair Styling", ()))),
        ("Makeup", (("Face Makeup", ()), ("Eye Makeup", ()))),
        ("Personal Care", (("Fragrances", ()), ("Grooming", ()))),
    )),
    ("Services", "Professional, business and personal services.", (
        ("Professional Services", (("Consulting", ()), ("Accounting", ()), ("Legal Services", ()))),
        ("Digital Services", (("Design", ()), ("Software Development", ()), ("Marketing", ()))),
        ("Events & Hospitality", (("Catering", ()), ("Event Planning", ()))),
        ("Delivery & Logistics", (("Courier Services", ()), ("Freight Services", ()))),
    )),
    ("Repair & Construction", "Repair, building and construction services and supplies.", (
        ("Building & Renovation", (("General Contracting", ()), ("Painting", ()), ("Roofing", ()))),
        ("Plumbing", (("Pipe Repair", ()), ("Fixtures & Installation", ()))),
        ("Electrical", (("Wiring", ()), ("Electrical Repairs", ()))),
        ("Building Materials", (("Cement & Aggregates", ()), ("Lumber", ()), ("Roofing Materials", ()))),
    )),
    ("Commercial Equipment & Tools", "Industrial, commercial equipment and tools.", (
        ("Industrial Machinery", (("Generators", ()), ("Pumps", ()), ("Processing Machinery", ()))),
        ("Power Tools", (("Drills", ()), ("Saws", ()), ("Grinders", ()))),
        ("Office & Retail Equipment", (("Point of Sale", ()), ("Office Machines", ()))),
        ("Safety Equipment", (("Protective Clothing", ()), ("Safety Footwear", ()))),
    )),
    ("Leisure & Activities", "Recreation, sports, travel and activities.", (
        ("Sports & Fitness", (("Fitness Equipment", ()), ("Team Sports", ()), ("Outdoor Sports", ()))),
        ("Arts & Hobbies", (("Musical Instruments", ()), ("Craft Supplies", ()))),
        ("Travel & Experiences", (("Tours", ()), ("Outdoor Experiences", ()))),
        ("Entertainment", (("Games", ()), ("Tickets & Events", ()))),
    )),
    ("Babies & Kids", "Products and services for babies and children.", (
        ("Baby Essentials", (("Feeding", ()), ("Nursery", ()), ("Baby Safety", ()))),
        ("Kids Clothing", (("Baby Clothing", ()), ("Children's Shoes", ()))),
        ("Toys & Learning", (("Educational Toys", ()), ("Outdoor Toys", ()))),
        ("Strollers & Car Seats", (("Strollers", ()), ("Car Seats", ()))),
    )),
    ("Food, Agriculture & Farming", "Food products, agricultural inputs and farm equipment.", (
        ("Food & Groceries", (("Packaged Food", ()), ("Fresh Produce", ()), ("Beverages", ()))),
        ("Agricultural Inputs", (("Seeds", ()), ("Fertilizers", ()), ("Animal Feed", ()))),
        ("Farm Equipment", (("Irrigation", ()), ("Tractors & Implements", ()))),
        ("Livestock & Poultry", (("Poultry", ()), ("Cattle", ()), ("Small Livestock", ()))),
    )),
    ("Animals & Pets", "Pets, livestock and animal-care supplies.", (
        ("Pets", (("Dogs", ()), ("Cats", ()), ("Birds", ()))),
        ("Pet Supplies", (("Food & Treats", ()), ("Beds & Carriers", ()))),
        ("Veterinary & Grooming", (("Veterinary Services", ()), ("Grooming Services", ()))),
        ("Livestock Supplies", (("Housing", ()), ("Health & Care", ()))),
    )),
    ("Jobs", "Employment opportunities and recruitment.", (
        ("Full-Time Jobs", ()),
        ("Part-Time Jobs", ()),
        ("Contract & Temporary Jobs", ()),
        ("Internships & Graduate Jobs", ()),
    )),
    ("Seeking Work - CVs", "Candidates offering their skills and experience.", (
        ("Administration & Office", ()),
        ("Customer Service", ()),
        ("Engineering & Technical", ()),
        ("Sales & Marketing", ()),
        ("Healthcare", ()),
        ("Skilled Trades", ()),
        ("Other", ()),
    )),
    ("Business & Industry", "Business supplies, wholesale goods and industry services.", (
        ("Office Supplies", (("Stationery", ()), ("Printing Supplies", ()))),
        ("Packaging & Shipping", (("Boxes & Mailers", ()), ("Labelling", ()))),
        ("Wholesale Goods", (("Bulk Household Goods", ()), ("Bulk Food & Beverage", ()))),
        ("Business Services", (("Recruitment Services", ()), ("Business Consulting", ()))),
    )),
)


ATTRIBUTE_DEFINITIONS = {
    "vehicles": (
        ("make", "Make", "text", (), "Vehicle manufacturer.", True),
        ("model", "Model", "text", (), "Vehicle model.", True),
        ("year", "Year", "number", (), "Vehicle model year.", True),
        ("condition", "Condition", "select", ("New", "Used", "Refurbished"), "Current condition.", True),
    ),
    "property": (
        ("property_type", "Property type", "select", ("Apartment", "House", "Land", "Office", "Warehouse"), "Type of property.", True),
        ("bedrooms", "Bedrooms", "number", (), "Number of bedrooms, if applicable.", True),
        ("furnishing", "Furnishing", "select", ("Furnished", "Part-furnished", "Unfurnished"), "Furnishing status.", True),
    ),
    "phones-tablets": (
        ("brand", "Brand", "text", (), "Preferred brand.", True),
        ("model", "Model", "text", (), "Preferred model.", True),
        ("storage_capacity", "Storage capacity (GB)", "number", (), "Required storage capacity.", True),
        ("condition", "Condition", "select", ("New", "Used", "Refurbished"), "Preferred condition.", True),
    ),
    "electronics": (
        ("brand", "Brand", "text", (), "Preferred brand.", True),
        ("model", "Model", "text", (), "Preferred model.", True),
        ("condition", "Condition", "select", ("New", "Used", "Refurbished"), "Preferred condition.", True),
    ),
    "home-furniture-appliances": (
        ("material", "Material", "text", (), "Preferred material.", True),
        ("color", "Colour", "text", (), "Preferred colour.", True),
        ("dimensions", "Dimensions", "text", (), "Required dimensions.", True),
    ),
    "fashion": (
        ("size", "Size", "text", (), "Required clothing or footwear size.", True),
        ("color", "Colour", "text", (), "Preferred colour.", True),
        ("gender", "Target group", "select", ("Men", "Women", "Unisex", "Children"), "Intended wearer.", True),
    ),
    "beauty-personal-care": (
        ("brand", "Brand", "text", (), "Preferred brand.", True),
        ("skin_type", "Skin or hair type", "text", (), "Relevant skin or hair type.", True),
    ),
    "services": (
        ("service_type", "Service type", "text", (), "Type of service required.", True),
        ("experience_years", "Experience (years)", "number", (), "Minimum provider experience, if relevant.", True),
    ),
    "repair-construction": (
        ("service_type", "Service type", "text", (), "Repair or construction work required.", True),
        ("project_scope", "Project scope", "text", (), "Brief scope or size of work.", True),
    ),
    "commercial-equipment-tools": (
        ("equipment_type", "Equipment type", "text", (), "Equipment or tool type.", True),
        ("capacity", "Capacity", "text", (), "Required capacity or rating.", True),
        ("power_source", "Power source", "select", ("Electric", "Fuel", "Battery", "Manual"), "Required power source.", True),
    ),
    "leisure-activities": (
        ("activity_type", "Activity type", "text", (), "Type of activity or experience.", True),
        ("age_group", "Age group", "select", ("Children", "Teens", "Adults", "All ages"), "Intended age group.", True),
    ),
    "babies-kids": (
        ("age_range", "Age range", "text", (), "Child age or age range.", True),
        ("size", "Size", "text", (), "Required size, if applicable.", True),
        ("material", "Material", "text", (), "Preferred material.", True),
    ),
    "food-agriculture-farming": (
        ("product_form", "Product form", "text", (), "Fresh, dried, processed or other form.", True),
        ("organic", "Organic", "boolean", (), "Whether organic products are required.", True),
        ("origin", "Origin", "text", (), "Required origin or source.", True),
    ),
    "animals-pets": (
        ("animal_type", "Animal type", "text", (), "Animal species or type.", True),
        ("breed", "Breed", "text", (), "Preferred breed, if relevant.", True),
        ("age", "Age", "text", (), "Animal age or age range.", True),
    ),
    "jobs": (
        ("job_title", "Job title", "text", (), "Role the buyer is recruiting for.", True),
        ("employment_type", "Employment type", "select", ("Full-time", "Part-time", "Contract", "Temporary", "Internship"), "Type of employment.", True),
        ("experience_level", "Experience level", "select", ("Entry level", "Mid-level", "Senior", "Any"), "Experience expected for the role.", True),
        ("required_skills", "Required skills", "text", (), "Skills or qualifications needed.", True),
    ),
    "seeking-work-cvs": (
        ("desired_role", "Desired role", "text", (), "Role the candidate is seeking.", True),
        ("experience_years", "Experience (years)", "number", (), "Candidate's relevant experience.", True),
        ("skills", "Skills", "text", (), "Candidate's relevant skills.", True),
        ("availability", "Availability", "select", ("Immediately", "Within 2 weeks", "Within 1 month", "Flexible"), "When the candidate can start.", True),
    ),
    "business-industry": (
        ("industry", "Industry", "text", (), "Relevant business industry.", True),
        ("capacity", "Capacity", "text", (), "Required production or service capacity.", True),
    ),
}

LEGACY_CATEGORY_PARENTS = {
    "automobile": "vehicles",
    "furnitures": "home-furniture-appliances",
}
LEGACY_ROOT_DISPLAY_ORDERS = {
    "business-industry": (14, 16),
}


class Command(BaseCommand):
    help = "Safely add the initial category taxonomy and optional dynamic attributes."

    def handle(self, *args, **options):
        created_categories = 0
        created_attributes = 0

        def add_category(name, parent=None, order=0):
            nonlocal created_categories
            parent_slug = parent.slug if parent else ""
            slug = f"{parent_slug}-{slugify(name)}" if parent else slugify(name)
            category, created = Category.objects.get_or_create(
                slug=slug,
                defaults={
                    "name": name,
                    "parent": parent,
                    "display_order": order,
                    "is_active": True,
                },
            )
            created_categories += int(created)
            return category

        def add_children(parent, children):
            nonlocal created_categories
            for order, (name, descendants) in enumerate(children):
                child = add_category(name, parent=parent, order=order)
                add_children(child, descendants)

        for root_order, (department, description, children) in enumerate(TAXONOMY):
            root = add_category(department, order=root_order)
            if not root.description:
                root.description = description
                root.save(update_fields=("description", "updated_at"))
            add_children(root, children)

            for order, (key, name, data_type, choices, help_text, inherit) in enumerate(
                ATTRIBUTE_DEFINITIONS[root.slug]
            ):
                _, created = CategoryAttribute.objects.get_or_create(
                    category=root,
                    key=key,
                    defaults={
                        "name": name,
                        "data_type": data_type,
                        "options": list(choices),
                        "help_text": help_text,
                        "is_required": False,
                        "inherit_to_children": inherit,
                        "display_order": order,
                    },
                )
                created_attributes += int(created)

        for category_slug, parent_slug in LEGACY_CATEGORY_PARENTS.items():
            category = Category.objects.filter(
                slug=category_slug,
                parent__isnull=True,
            ).first()
            parent = Category.objects.filter(slug=parent_slug).first()
            if category and parent:
                category.parent = parent
                category.save(update_fields=("parent", "updated_at"))

        for category_slug, (old_order, new_order) in LEGACY_ROOT_DISPLAY_ORDERS.items():
            category = Category.objects.filter(
                slug=category_slug,
                parent__isnull=True,
                display_order=old_order,
            ).first()
            if category:
                category.display_order = new_order
                category.save(update_fields=("display_order", "updated_at"))

        self.stdout.write(self.style.SUCCESS(
            f"Taxonomy ready: {created_categories} categories and "
            f"{created_attributes} attributes added; existing records were preserved."
        ))
