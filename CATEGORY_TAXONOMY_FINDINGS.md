# Category Taxonomy: Existing Architecture and Findings

## Scope inspected

Inspected the Django marketplace category and demand models, serializers, views,
URLs, admin configuration, migrations and seed command; the React admin
category screen and service; buyer demand creation on web and mobile; seller
category profiles and capacity; marketplace search/filtering; and category use
in matching, discovery, reels and stories.

## Existing data model

- `marketplace.Category` already has a nullable, self-referencing `parent`,
  unique slug, name, description, active flag and timestamps. Its self-reference
  permits arbitrary depth, but there is no cycle validation, display order,
  image or icon field.
- Category parent deletion currently cascades to children. Buyer requests
  protect their category and optional subcategory foreign keys, but this is not
  a complete safe-delete policy.
- `BuyerRequest` has required `category` and optional `subcategory` foreign
  keys, both protected from deletion. Its additional requirements are mostly
  optional text fields, including product specifications and brand preferences.
  Budget, quantity, location and urgency are already first-class fields.
- There is no category-attribute model or persisted structured category
  attribute-value model.
- Seller categorization already exists through primary and secondary
  `SellerProfile` category relations and `SellerCategoryCapacity`. The latter
  describes declared per-category capacity; the model notes that the platform
  has no product/inventory model. Offers reference a buyer request or a
  procurement request rather than storing category attributes themselves.

## Existing API and permissions

- Categories are exposed at `GET/POST /api/categories/` and
  `GET/PATCH/DELETE /api/categories/<slug>/`.
- `CategorySerializer` currently returns `id`, `name`, `slug`, `description`,
  `is_active`, `created_at` and `updated_at`; it does not expose `parent`.
- Category list reads are public and hide inactive rows unless the requester is
  a superuser. Category detail reads are public and do not apply the same
  active-only filter. Mutations use the existing `manage_demands` staff
  permission.
- There are no dedicated child-category, attribute, reorder or category-tree
  endpoints. The root URL configuration does not expose an API schema/docs
  route; the existing category API contract is defined by the serializer and
  routes.
- `/api/discovery/categories/` is a separate aggregate endpoint for discovery
  category counts, not category management.

## Existing management and buyer flows

- The React `AdminCategories` page is a flat searchable CRUD table with
  name/slug/description/active fields, export, and direct delete. It has no tree,
  parent selector, ordering, image/icon or attribute editor. Django admin also
  registers Category with basic list/search/filter configuration.
- The web buyer-request form fetches `/api/categories/` and renders one flat
  category select. On API failure it substitutes a hardcoded list. It does not
  fetch children or render category-defined attributes.
- The mobile client also fetches `/api/categories/`, caches the flat result, and
  uses category-name chips for request creation and filtering. Its existing
  create/update API contract must remain compatible.
- Several other web screens consume the existing list response, including
  seller profile category selection, demand filters, dashboards and opportunity
  feeds. Adding parent/tree data should therefore be additive.

## Search, discovery and matching

- Demand search supports exact category ID and slug filters. The search vector
  includes the category name, but there is no descendant-category or
  structured-attribute filtering.
- Buyer requests and seller category declarations are matched by category ID.
  The matching engine receives category and subcategory names/IDs plus the
  existing free-text specifications and brand preferences; category fit uses
  primary/secondary seller category declarations and history. It does not yet
  score structured category attribute values or expand parent filters to
  descendants.
- Reels and stories are associated with buyer demands, so their category
  relevance is inherited through the demand category and existing discovery
  affinity logic; they do not have a separate category taxonomy.

## Data-seeding risk and implementation constraints

- `common`'s development `seed_data --force` command deletes category rows as
  part of clearing sample data. It is not a suitable taxonomy seed mechanism.
  The requested taxonomy seed should be a separate idempotent command that
  creates missing records without overwriting existing category edits.
- Preserve existing category IDs and all current request/offer/order relations.
  New hierarchy and attribute support should be additive; deactivation should
  be preferred over destructive deletion where marketplace records depend on a
  category.
- Existing budget, location, quantity and urgency fields should continue to be
  used directly rather than duplicated in dynamic attributes.

## Initial taxonomy selection

The supplied list contains 17 parent departments: Vehicles; Property; Phones &
Tablets; Electronics; Home, Furniture & Appliances; Fashion; Beauty & Personal
Care; Services; Repair & Construction; Commercial Equipment & Tools; Leisure &
Activities; Babies & Kids; Food, Agriculture & Farming; Animals & Pets; Jobs;
Seeking Work - CVs; and Business & Industry.

Jobs and Seeking Work - CVs are included with dedicated subcategories and
inherited category fields. Existing Automobile and Furnitures root records are
preserved and nested under Vehicles and Home, Furniture & Appliances
respectively, so existing buyer requests keep their category IDs and
references.

## Implemented contract

- Category rows now expose `parent`, `parent_name`, `display_order`, `icon`,
  `image_url` and effective active `attributes` as additive fields. The list
  remains unpaginated for compatibility with existing web/mobile list
  consumers; `?parent_id=<id>` filters children and `?parent_id=null` returns
  roots.
- Staff with `manage_demands` can manage category attributes through
  `/api/categories/<slug>/attributes/` and
  `/api/categories/<slug>/attributes/<id>/`. Attribute definitions support
  text, number, yes/no, single-choice and multiple-choice values, optional
  required validation, ordering, activation and opt-in inheritance from
  ancestors. Child definitions override inherited definitions with the same
  key.
- Buyer requests accept and return `category_attribute_values`, validated
  against the selected category's effective attribute definitions. Historical
  values remain readable if an attribute is later deactivated or the category
  hierarchy is reorganized.
- Web and mobile request forms now browse nested categories and render
  category-specific fields. Category search includes active descendants and
  supports exact structured filters such as `?attribute_brand=Acme`.
  Demand filters in search, seller browsing and the mobile filter sheet load
  the taxonomy and send category IDs; selecting a parent includes its
  descendants. Seller offer forms show the demand's category and submitted
  category-specific requirements.
- Category administration explicitly supports creating a new parent
  department as well as a child category.
  Matching treats sellers specialized in an ancestor category as relevant to
  nested demands and includes structured values in demand text for semantic
  matching.
- Category cycles are rejected. Deleting a category with buyer requests,
  subcategory requests or seller specializations deactivates it; categories
  with children cannot be deleted. Django admin uses deactivation rather than
  direct deletion.
- Apply the new database migration, then run
  `python manage.py seed_category_taxonomy` to add the initial taxonomy. The
  command is idempotent and preserves existing category and attribute edits;
  it also safely nests the legacy Automobile and Furnitures roots without
  changing their IDs. It does not run as part of deployment automatically.
