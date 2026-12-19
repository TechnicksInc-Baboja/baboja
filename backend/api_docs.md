# Reverse E-Commerce API Documentation

Base URL: `http://localhost:8000/api`

All list endpoints return paginated responses:

```json
{
  "count": 42,
  "next": "http://localhost:8000/api/resource/?page=3",
  "previous": "http://localhost:8000/api/resource/?page=1",
  "results": [ ... ]
}
```

Default page size: 20 items. Use `?page=N` to navigate pages.

## Media Storage

Uploaded files are stored under a sub-directory named after the record that
owns them, so every user, request, offer, dispute or conversation has its own
folder:

```text
media/avatars/user_<user id>/<file>
media/buyer_requests/<buyer request id>/<file>
media/offer_attachments/<offer id>/<file>
media/dispute_evidence/<dispute id>/<file>
media/message_attachments/<conversation id>/<file>
```

API responses are unaffected: serializers keep returning absolute
`/media/...` URLs (and message attachments keep returning signed API URLs).
Files uploaded before this layout change were moved with
`python manage.py organize_media`; files with no database row are kept in
`<folder>/_orphans/`. Run `python manage.py organize_media --dry-run` to
preview without changing anything.

---

## Authentication

### POST /api/auth/register/

Create a new user account.

Authentication: None.

Request:
```json
{
  "email": "user@example.com",
  "password": "securepass123",
  "password2": "securepass123",
  "role": "buyer"
}
```

Response (201):
```json
{
  "user": {
    "id": 1,
    "email": "user@example.com",
    "username": "user",
    "first_name": "",
    "last_name": "",
    "is_buyer": true,
    "is_seller": false,
    "is_verified": false,
    "date_joined": "2026-06-25T18:30:00Z",
    "buyer_profile": { "bio": "" },
    "seller_profile": null
  },
  "refresh": "eyJ...",
  "access": "eyJ..."
}
```

Validation:
- `email` must be unique and valid. A duplicate email returns `400` with an
  `email` error (banned/suspended accounts receive a specific message).
- `password` must be at least 8 characters and match `password2`.
- `role` must be `buyer` or `seller` (maps to `is_buyer`/`is_seller` booleans).
- `username` is optional; auto-generated from the email prefix if omitted.
  Invalid username characters are removed and a numeric suffix is appended
  when the name is already taken, so registration never fails with a `500`
  because of a username collision.
- Buyer role auto-creates `BuyerProfile`. Seller role auto-creates `SellerProfile`.
- A user cannot be both buyer and seller (enforced by `clean()`).
- A welcome notification failure does not roll back a successful signup.

### POST /api/auth/google/

Sign in or create an account with a Google ID token or access token.

Authentication: None.

Request:
```json
{
  "token": "google-id-token",
  "role": "seller"
}
```

`role` is optional and only applied when the Google account does not already
exist. It must be `buyer` or `seller` and defaults to `buyer`. Existing users
keep the role they already have.

Response (200):
```json
{
  "user": {
    "id": 1,
    "email": "user@example.com",
    "username": "user",
    "first_name": "Ada",
    "last_name": "Lovelace",
    "role": "seller",
    "is_buyer": false,
    "is_seller": true,
    "is_verified": false,
    "date_joined": "2026-06-25T18:30:00Z",
    "buyer_profile": null,
    "seller_profile": { "bio": "" }
  },
  "refresh": "eyJ...",
  "access": "eyJ..."
}
```

Validation:
- `token` is required and must be a valid, unexpired Google token.
- The token must have been issued to this application (`aud`/`azp` must match
  the configured `GOOGLE_CLIENT_ID`); tokens minted for other apps return
  `401`. Access tokens are checked against Google's tokeninfo endpoint before
  their userinfo is trusted.
- The Google account email must be verified (`email_verified`), otherwise
  `401`.
- `role` must be `buyer` or `seller`; any other value returns `400`.
- New seller accounts get a `SellerProfile`; new buyer accounts get a
  `BuyerProfile`.
- Banned or suspended accounts receive `401` with a support message.

### POST /api/auth/login/

Obtain JWT tokens.

Authentication: None.

Request:
```json
{
  "email": "user@example.com",
  "password": "securepass123"
}
```

Response (200):
```json
{
  "refresh": "eyJ...",
  "access": "eyJ...",
  "user": {
    "id": 1,
    "email": "user@example.com",
    "username": "user",
    "first_name": "",
    "last_name": "",
    "is_buyer": true,
    "is_seller": false,
    "is_verified": false,
    "date_joined": "2026-06-25T18:30:00Z",
    "buyer_profile": { "bio": "" },
    "seller_profile": null
  }
}
```

### POST /api/auth/token/refresh/

Refresh an access token.

Authentication: None.

Request:
```json
{
  "refresh": "eyJ..."
}
```

Response (200):
```json
{
  "access": "eyJ..."
}
```

Errors:
- `401` — the refresh token is invalid, expired, blacklisted, or belongs to a
  deleted account.
- `401` — the account is currently banned or suspended. Refreshing does not
  revive access for a moderated account; the message tells the user to contact
  support.

### POST /api/auth/forgot-password/

Email a one-time password reset link. The same response is returned whether or
not the address belongs to an account, so the endpoint cannot be used to
discover registered emails.

Authentication: None. Throttled (5 requests/hour per client by default).

Request:
```json
{
  "email": "user@example.com"
}
```

Response (200):
```json
{
  "detail": "If an account with that email exists, a password reset link has been sent.",
  "expires_in_minutes": 60
}
```

The email links to `<FRONTEND_URL>/reset-password/<uid>/<token>`. While the
project has no SMTP credentials, the default console email backend prints the
message to the Django server console. In `DEBUG` the server also prints an
unwrapped copy of the link on one line (prefixed `[password-reset]`) — copy
that one, because the console version of the email wraps the URL with a soft
line break.

### POST /api/auth/reset-password/

Set a new password using the `uid` and `token` from the emailed link. The link
can be used once and expires after `PASSWORD_RESET_TIMEOUT` seconds (3600 by
default); changing the password invalidates it.

Authentication: None. Throttled (20 requests/hour per client by default).

Request:
```json
{
  "uid": "NA",
  "token": "c2b9b5-1f2f0a6d7e8f9a0b1c2d3e4f",
  "password": "NewStrongPass123!",
  "password2": "NewStrongPass123!"
}
```

Response (200):
```json
{
  "detail": "Your password has been reset. You can now sign in."
}
```

Validation:
- `password` must be at least 8 characters and match `password2`.
- An invalid, expired, or already-used link returns `400` with a `token` error.

### POST /api/auth/logout/

Blacklist a refresh token.

Authentication: Required.

Request:
```json
{
  "refresh": "eyJ..."
}
```

Response: 204 No Content.

### POST /api/auth/presence/

Chat-app heartbeat. Marks the authenticated user as online (`last_seen_at = now`).

Authentication: Required.

Response (200):
```json
{
  "last_seen_at": "2026-11-13T09:30:00Z",
  "is_online": true
}
```

### GET /api/auth/presence/

Read the caller's current presence without extending it.

Authentication: Required.

Response (200):
```json
{
  "last_seen_at": "2026-11-13T09:30:00Z",
  "is_online": true
}
```

A user counts as online while `last_seen_at` is within 120 seconds. Chat conversation endpoints also touch presence opportunistically, at most once every 30 seconds.

### GET /api/auth/profile/

Get the authenticated user's profile.

Authentication: Required.

Response (200):
```json
{
  "id": 1,
  "email": "user@example.com",
  "username": "user",
  "first_name": "",
  "last_name": "",
  "avatar": null,
  "is_buyer": true,
  "is_seller": false,
  "is_verified": false,
  "account_status": "active",
  "suspended_until": null,
  "buyer_nonpayment_strikes": 0,
  "date_joined": "2026-06-25T18:30:00Z",
  "buyer_profile": { "bio": "" },
  "seller_profile": null
}
```

`account_status`, `suspended_until` and `buyer_nonpayment_strikes` are read-only. Timed nonpayment suspensions restore automatically at their deadline; administrative suspensions require an administrator to reactivate the account.

### PATCH /api/auth/profile/

Update the authenticated user's profile fields.

Authentication: Required.

Request:
```json
{
  "first_name": "John",
  "last_name": "Doe",
  "username": "john_doe"
}
```

Response: 200 with updated user object.

### POST /api/auth/profile/avatar/

Upload or update the authenticated user's avatar image.

Authentication: Required.

Request: `multipart/form-data`
```
avatar: <image file>
```

Response (200):
```json
{
  "id": 1,
  "email": "user@example.com",
  "username": "user",
  "first_name": "John",
  "last_name": "Doe",
  "role": "buyer",
  "avatar": "http://localhost:8000/media/avatars/user_42/somefile.jpg",
  "is_buyer": true,
  "is_seller": false,
  "is_verified": false,
  "date_joined": "2026-06-25T18:30:00Z",
  "buyer_profile": { "bio": "" },
  "seller_profile": null
}
```

Note: Send as `multipart/form-data` (not JSON). The `avatar` field accepts common image formats (JPEG, PNG, GIF). Returns the full user object with the avatar URL.

### GET /api/auth/profile/buyer/

Get the buyer profile. User must be a buyer.

Authentication: Required.

Response (200):
```json
{
  "bio": "Hello, I'm a buyer."
}
```

### PATCH /api/auth/profile/buyer/

Update the buyer profile.

Authentication: Required. User must be a buyer.

Request:
```json
{
  "bio": "Looking for quality products."
}
```

Response: 200 with updated buyer profile.

### GET /api/auth/profile/seller/

Get the seller profile. User must be a seller.

Authentication: Required.

Response (200):
```json
{
  "business_name": "My Store",
  "business_description": "Best products",
  "verification_status": "unverified",
  "location": "Lagos",
  "delivery_coverage": "local",
  "specializations": [1, 2],
  "max_concurrent_orders": 5,
  "is_accepting_orders": true,
  "secondary_categories": [3],
  "product_specializations": "Inverters, Panels",
  "service_specializations": "Installation",
  "customisation_options": "Bulk pricing",
  "brands_supplied": "Luminous, Felicity",
  "operating_state": "Lagos",
  "operating_city": "Ikeja",
  "service_area": "Lagos and environs",
  "states_served": "Lagos, Ogun",
  "cities_served": "Ikeja, Lekki",
  "supports_nationwide": false,
  "availability": "available",
  "capacities": [
    {
      "category_id": 2,
      "category_name": "Solar",
      "max_supply_qty": 50,
      "min_order_qty": 1,
      "available_qty": 50,
      "supports_partial_fulfilment": true,
      "estimated_fulfilment_days": 7
    }
  ]
}
```

`availability` is one of: `available`, `limited_capacity`, `busy`, `unavailable`. It gates new matching-engine dispatch (an unavailable/busy seller is not notified of new demands while the state lasts). Capacities are per-category supply limits used for demand sizing.

### PATCH /api/auth/profile/seller/

Update the seller profile.

Authentication: Required. User must be a seller.

Request:
```json
{
  "business_name": "My Store",
  "business_description": "Selling quality items",
  "availability": "limited_capacity",
  "product_specializations": "Inverters, Batteries",
  "states_served": "Lagos, Ogun",
  "supports_nationwide": true,
  "category_capacities": [
    {"category_id": 2, "min_order_qty": 1, "max_supply_qty": 40,
     "supports_partial_fulfilment": true, "estimated_fulfilment_days": 5}
  ],
  "remove_category_capacities": [7]
}
```

Validation rules:
- `availability` must be one of the four states above.
- `category_capacities` upserts one capacity row per `category_id`; quantities must be positive integers.
- `remove_category_capacities` takes capacity row IDs (`SellerCategoryCapacity.id`) to delete.

Note: `verification_status` is read-only for non-admin users. Trust score is available via `GET /api/trust-score/`.

---

## Sellers

### GET /api/sellers/{id}/profile/

Public seller profile (any seller user ID). Includes review statistics, trust score and the supplier-intelligence supply information.

Authentication: Not required (public).

Response (200) — additive supply-information fields:
```json
{
  "id": 12,
  "business_name": "My Store",
  "is_verified": true,
  "trust_score": 87.5,
  "specialization_names": [{"id": 2, "name": "Solar"}],
  "secondary_category_names": [{"id": 3, "name": "Power Banks"}],
  "product_specializations": "Inverters, Panels",
  "service_specializations": "Installation",
  "customisation_options": "Bulk pricing",
  "brands_supplied": "Luminous, Felicity",
  "location": "Lagos", "delivery_coverage": "local",
  "operating_state": "Lagos", "operating_city": "Ikeja",
  "service_area": "Lagos and environs",
  "states_served": "Lagos, Ogun", "cities_served": "Ikeja, Lekki",
  "supports_nationwide": false,
  "max_concurrent_orders": 5,
  "availability": "available",
  "category_capacities": [
    {"category_id": 2, "category_name": "Solar", "max_supply_qty": 50,
     "min_order_qty": 1, "available_qty": 50,
     "supports_partial_fulfilment": true, "estimated_fulfilment_days": 7}
  ]
}
```

### GET /api/sellers/{id}/reviews/

Public list of buyer reviews for a seller. Authentication not required.

### GET /api/buyers/{id}/reviews/

Public list of seller reviews for a buyer. Authentication not required.

---

## Reviews

Reviews are written once per order, after the transaction is complete. The
order's final state (`completed`) and its escrow (`released` or `settled`) are
both checked; a duplicate review for the same order is rejected.

### POST /api/reviews/

Buyer reviews the seller of their own completed order.

Authentication: Required (the order's buyer).

Request:
```json
{
  "order": 41,
  "rating": 5,
  "honesty_rating": 5,
  "transparency_rating": 4,
  "communication_rating": 5,
  "delivery_rating": 4,
  "value_rating": 4,
  "title": "Excellent Seller",
  "comment": "Delivered exactly as agreed."
}
```

Validation rules:
- `order` must belong to the authenticated buyer.
- The order must be `completed` and its escrow `released` or `settled`.
- Every rating is an integer from 1 to 5.
- `title` is required (max 200); `comment` is optional.
- Only one review per order (enforced by a unique relation).

Response (201): the created review with `buyer_name` and `order_number`
included. Buyer/seller email addresses are never exposed in review payloads;
when a user has no display name the API returns `"Anonymous buyer"` /
`"Verified seller"` instead.

### POST /api/buyer-reviews/

Seller reviews the buyer of their own completed order. Same fields and
validation as `POST /api/reviews/`, except the caller must be the order's
seller, the escrow must be `settled`, and the returned object includes
`seller_name`.

---

## Categories

### GET /api/categories/

List all categories.

Authentication: None.

Response (200):
```json
{
  "count": 2,
  "next": null,
  "previous": null,
  "results": [
    { "id": 1, "name": "Phones", "slug": "phones", "description": "Mobile phones", "created_at": "...", "updated_at": "..." }
  ]
}
```

### POST /api/categories/

Create a category.

Authentication: None.

Request:
```json
{
  "name": "Phones",
  "slug": "phones",
  "description": "Mobile phones"
}
```

Subcategories: a category may have a parent (via the admin panel), e.g. "Inverters" under "Solar". Subcategories are referenced by ID through the optional `subcategory` field of buyer requests; a request's `subcategory` must always be a child of its main `category`.

### GET /api/categories/{slug}/

Retrieve a category by slug.

### PATCH /api/categories/{slug}/

Update a category by slug.

### DELETE /api/categories/{slug}/

Delete a category by slug.

---

## Buyer Requests

Status values: `open`, `matched`, `accepted`, `completed`, `cancelled`.

Urgency values: `low`, `medium`, `high`.

Structured demand requirements: besides the legacy `category`, `quantity`, `budget` and `location`, requests optionally carry `subcategory` (a subcategory of the main category), `unit_of_measurement`, `currency` (3-letter ISO 4217 code, default `NGN`), `delivery_destination`, `delivery_deadline`, `product_specifications`, `brand_preferences`, `customisation_requirements`, `min_quality_requirements` and `allows_partial_fulfilment` (`null` = unspecified). Every field is optional: the pre-existing submission flow keeps working unchanged.

AI interpretation state: read-only fields `ai_interpretation` (`none`, `pending_confirmation`, `applied`, `failed`), `ai_pending_fields` (list of suggested `{field, value}` items awaiting buyer confirmation), `ai_last_error` and `ai_interpreted_at`.

Marketplace round rules:
- A demand accepts at most five active `pending` offers from five different sellers in its current `marketplace_round`.
- A seller may submit at most three total offers on the same demand across all rounds. Pending, withdrawn, rejected, accepted and expired submissions all count. A seller can have only one pending offer at a time.
- Withdrawal or rejection frees that seller's active pending slot but does not restore an attempt.
- The buyer may accept one, several or all pending offers. Each acceptance creates a separate order and escrow and leaves every other pending offer unchanged.
- A demand starts a new marketplace round only after five different sellers have been rejected in the current round, no pending offer remains and no offer has been accepted.
- If fewer than five sellers offered and all received offers are resolved, the demand remains open to more sellers. Once any offer is accepted, it never automatically returns to the marketplace.

Buyer request responses include read-only `marketplace_round`, `seller_slots_remaining` (0–5 for the current open round, otherwise 0) and `has_accepted_offer`. Offer responses include read-only `marketplace_round`.

### GET /api/buyer-requests/

List buyer requests.

Authentication: Optional (read-only for public).

Public marketplace feed visibility: anonymous users and sellers only receive requests that are **open**, **public** and **moderation-approved**. Requests still under review, flagged, rejected, revised or closed are hidden from the feed (a seller therefore never sees a request that would reject every offer).

Owner and staff visibility:
- `?buyer=me` (authenticated) returns the caller's own requests in every moderation and lifecycle state — including `pending_review` — so the buyer can track what they posted.
- `?my_offers=1` (authenticated) returns requests the caller has offered on.
- Staff (`is_staff`) see all requests.

Each row exposes the read-only `moderation_status` field (`pending_review`, `approved`, `rejected`, `revision_requested`, `flagged`). Buyers should display it (for example, a "Pending review" badge) because a `pending_review` request is not yet visible to sellers.

Ordering: `?ordering=` accepts `created_at`, `updated_at`, `budget` and `offer_count` (prefix with `-` for descending). Default is `-created_at`.

`-updated_at` is the recommended ordering for "new demand" polling: moderation approval bumps `updated_at` but leaves `created_at` unchanged, so a demand created days ago and approved today appears first only with `-updated_at`. Each row includes `updated_at`, which clients can compare against the newest timestamp they have already rendered to avoid counting the same demand twice.

### POST /api/buyer-requests/

Create a buyer request.

Authentication: Required. Buyer accounts only. Seller accounts are rejected with `403 {"detail": "..."}` at the permission layer — before payload validation — and no demand is created. Anonymous requests get `401`.

Request:
```json
{
  "category": 1,
  "title": "Need an iPhone 15",
  "description": "Looking for a clean device.",
  "budget": "750.00",
  "quantity": 1,
  "location": "Lagos",
  "urgency": "medium",
  "subcategory": 4,
  "unit_of_measurement": "units",
  "currency": "NGN",
  "delivery_destination": "Victoria Island, Lagos",
  "delivery_deadline": "2026-12-01T17:00:00Z",
  "product_specifications": "256GB, factory unlocked",
  "brand_preferences": "Apple",
  "customisation_requirements": "Screen protector pre-installed",
  "min_quality_requirements": "No scratches, battery health > 90%",
  "allows_partial_fulfilment": false
}
```

All fields after `urgency` are optional. Validation rules:
- `subcategory` must be a subcategory (child) of the selected `category`.
- `currency` must be a 3-letter ISO 4217 code; stored uppercase.
- `quantity` must be >= 1.

When a request is approved for matching, an AI interpretation pass may fill EMPTY structured fields from the description. Certain, non-buyer-owned values are applied directly; buyer-owned or materially-affecting value suggestions (`quantity`, `allows_partial_fulfilment`, unresolvable `subcategory`) are offered for confirmation via the `ai-requirements` endpoints below. The original `title`/`description` are never altered. If the AI provider is unavailable, the request is recorded as `failed` and continues matching on its structured fields.

### GET /api/buyer-requests/{id}/

Retrieve a buyer request. Anonymous guests and authenticated non-owners can read moderation-approved, public, open demands. If authenticated as owner (or staff), returns even if closed or not yet approved. Everyone else gets `404` for requests that are not moderation-approved, not public or not open.

### PATCH /api/buyer-requests/{id}/

Update a buyer request. Owner only. Must be open. `moderation_status` is read-only: buyers cannot approve their own requests via this endpoint.

### DELETE /api/buyer-requests/{id}/

Delete a buyer request. Owner only. Must be open.

### POST /api/buyer-requests/{id}/return-to-marketplace/

Advance an eligible demand to its next marketplace round. Authentication: Required. Owner only.

This does not reject offers or bypass the round rules. It succeeds only when the demand is open, five different sellers have rejected offers in the current round, no pending offer remains and no offer has been accepted. Otherwise it returns `400`. Eligible demands also advance automatically when the fifth rejection is recorded.

### POST /api/buyer-requests/{id}/images/

Upload an image to a buyer request.

Authentication: Required. Owner only. The request (route) is served by `BuyerRequestImageCreateView` at `buyer-requests/<int:pk>/images/`.

Request: `multipart/form-data` with `image` file and optional `alt_text`.

Response: the serialized image row; `image` is an absolute URL
(`request.build_absolute_uri`, same convention as buyer avatar fields) so it
renders directly from any frontend origin.

### DELETE /api/buyer-request-images/{id}/

Delete an image. Owner only.

### GET /api/buyer-requests/{id}/offers/

List offers for a buyer request.

Authentication: Required.
- Buyer (owner): sees all non-withdrawn offers, including sellers' historical attempts.
- Seller: sees all of their own offers on the demand across every status and round.

### POST /api/buyer-requests/{id}/offers/

Submit an offer.

Authentication: Required. Seller accounts only.
- At most one pending offer per seller and three total submissions per seller on the same demand, across every status and marketplace round.
- The current marketplace round accepts at most five pending offers from five different sellers.
- Buyer request must be open and public.
- Seller cannot offer on their own request.
- The demand must be eligible for offers (matching engine guard): open, public, moderation-approved, and in the `matching` state (not paused, negotiating, accepted, completed or cancelled).
- The eligibility guard runs before the seller's contact fee is charged, and the fee and offer commit in one atomic transaction. A rejected or failed offer never debits the seller.

Rejection messages are reason-specific so sellers learn what actually happened; the old generic "no longer accepting offers" is only used as a last-resort fallback:

| Situation | `buyer_request` message |
| --- | --- |
| `pending_review` | `This request is still awaiting review and is not accepting offers yet.` |
| `revision_requested` | `This request is waiting for the buyer to make revisions and is not accepting offers yet.` |
| `flagged` | `This request is under review and is not accepting offers right now.` |
| `rejected` | `This request was not approved for the marketplace and is not accepting offers.` |
| Closed status | `This request is closed and is no longer accepting offers.` |
| Matching paused | `Matching for this request is currently paused and is not accepting new offers.` |
| Negotiating | `The buyer is already in active negotiation on this request and is not accepting new offers.` |
| Offer accepted | `An offer has already been accepted on this request, so it is no longer accepting offers.` |
| Completed | `This request has already been fulfilled and is closed.` |
| Cancelled | `This request was cancelled by the buyer and is no longer accepting offers.` |

Capacity and attempt failures return `400` with a `buyer_request` message when the seller already has a pending offer, has used all three attempts, or the current round already has five pending sellers. A demand hidden from a seller because its five slots are full returns `404` through the normal visibility rules.

### GET /api/demands/search/

Search the public demand feed. Same visibility rules as `GET /api/buyer-requests/`: only open, public, moderation-approved requests are returned, regardless of query or filters. Authentication: optional.

Query parameters: `q` (free text), plus the standard demand filters and `ordering`.

### GET /api/demands/search/suggestions/

Autocomplete suggestions for the public demand feed. Only open, public, moderation-approved requests are considered. Authentication: optional. Query parameter: `q` (minimum 1 character; otherwise an empty list).

### POST /api/buyer-requests/{id}/ai-requirements/accept/

Accept AI-suggested demand requirements that are awaiting confirmation.

Authentication: Required. Buyer request owner only (other users get 404).

Request (optional):
```json
{
  "fields": ["quantity", "subcategory", "allows_partial_fulfilment"]
}
```

Without `fields`, ALL pending suggestions are accepted. Applied values are re-validated: `quantity` must resolve to an integer >= 1, `subcategory` must match an existing subcategory of the request's main category. Re-validating a `subcategory` that does not resolve keeps it pending.

Response (200): the serialized buyer request (with updated `quantity`, `subcategory`, `ai_interpretation` and remaining `ai_pending_fields`).

Validation rules / errors:
- 400 when the request has no suggestions awaiting confirmation (`ai_interpretation` is not `pending_confirmation`).
- 400 when `fields` is present but not a list.
- 404 for non-owners, including other sellers.

### POST /api/buyer-requests/{id}/ai-requirements/reject/

Reject AI suggestions that are awaiting confirmation.

Authentication: Required. Buyer request owner only.

Request (optional): `{ "fields": ["quantity", ...] }` — without `fields`, ALL pending suggestions are discarded.

Response (200): the serialized buyer request. Discarded suggestions are removed from `ai_pending_fields`; when nothing remains, `ai_interpretation` becomes `applied` and matching continues on the buyer's own structured values.

Validation rules / errors: same ownership/status rules as the accept endpoint.

---

## Offers

Offers can be submitted to either Buyer Requests (`buyer_request`) or Procurement Requests (`procurement_request`).

### GET /api/offers/

List the authenticated seller's own offers.

Pass `?role=buyer` to instead list the offers received on the viewer's own buyer requests (one call for the whole dashboard instead of one call per request).

Authentication: Required. Seller accounts only.

### POST /api/offers/ — DISABLED

This endpoint only lists offers. Use `/api/buyer-requests/{id}/offers/` or `/api/procurement-requests/{id}/offers/` to submit offers.

### GET /api/offers/{id}/

Retrieve an offer. Must be the seller, buyer request owner, or procurement request owner.

### PATCH /api/offers/{id}/

Update an offer. Seller only. Must be pending. A buyer-request offer can be updated while its demand is `open` or already `accepted`; a procurement-request offer requires an open procurement request.

### POST /api/offers/{id}/accept/

Accept an offer.

Authentication: Required. Buyer (request owner) only.

This endpoint:
- Sets only the selected offer status to `accepted`; all other pending offers remain pending.
- Allows additional pending offers to be accepted while the demand is already `accepted`.
- Sets buyer request status to `accepted` and prevents any future automatic marketplace return.
- **Creates a separate Order** with status `pending_payment` and auto-generated `order_number` (e.g. `ORD-100001`).
- **Creates a separate Escrow** with status `verification_pending`.
- **Creates or updates a Conversation** — sets `order` and `status=active` for the seller's existing or new conversation.
- **Sends acceptance and verification notifications** to the buyer and seller.

### POST /api/offers/{id}/reject/

Reject a pending offer. Authentication: Required. Buyer request owner only.

Sets the offer to `rejected`, frees that seller's active slot without restoring one of their three attempts, updates marketplace round state and notifies the seller. If this is the fifth distinct seller rejection in the current round, no pending offer remains and no offer was accepted, the demand advances to a new round automatically.

### POST /api/offers/{id}/withdraw/

Withdraw a pending offer. Authentication: Required. The submitting seller only.

Sets the offer to `withdrawn`, frees the seller's active slot without restoring one of their three attempts and updates marketplace round state. Withdrawal alone never advances the marketplace round. Returns `{ "offer": {...}, "buyer_request": {...} }`.

### POST /api/offers/{id}/attachments/

Upload an attachment to an offer. Seller only. Must be pending.

### DELETE /api/offer-attachments/{id}/

Delete an attachment. Seller only.

---

## Orders

Order statuses: `pending_payment`, `escrow_funded`, `processing`, `shipped`,
`delivered`, `released`, `completed`, `cancelled`, `refunded`, `disputed`
(the model also defines `ready_for_delivery`, `awaiting_buyer_confirmation`,
`frozen` and `paused`).

Escrow statuses: `pending`, `verification_pending`, `verified`, `funded`,
`locked`, `released`, `settled`, `cancelled`, `refunded`, `disputed`,
`under_review`.

Every order has an auto-generated `order_number` (e.g. `ORD-100001`).

The escrow lifecycle runs underneath the order status:

| Order Status | Escrow Status | Action |
|---|---|---|
| `pending_payment` | `verification_pending` | Offer accepted — buyer and seller verify |
| `pending_payment` | `verified` | Both parties verified — buyer funds the escrow |
| `escrow_funded` | `funded` | Buyer funded the escrow — seller locks it |
| `processing` | `locked` | Seller locked the escrow and is preparing the order |
| `shipped` | `locked` | Seller marked the order shipped |
| `delivered` | `locked` | Buyer confirmed delivery |
| `released` | `released` | Buyer released payment (commission deducted to the platform) |
| `completed` | `settled` | Seller confirmed receipt of the payout |
| `cancelled` | `cancelled` | Buyer cancelled before verifying |
| `cancelled` | `refunded` | Buyer refunded while the escrow was funded |

Unfunded escrows do not remain pending indefinitely. `python manage.py expire_verifications` cancels `pending` / `verification_pending` escrows after `ESCROW_VERIFICATION_TIMEOUT_HOURS` (default 48) and `verified` escrows after `ESCROW_FUNDING_TIMEOUT_HOURS` (default 48), but only while the order is still `pending_payment`.

Buyer nonpayment policy:
- A strike is recorded once per escrow when the buyer cancels before verifying, the verification window expires without buyer verification, or the funding window expires after both parties verified but the buyer did not fund.
- No strike is recorded when the buyer verified but the seller did not.
- Successfully funding any escrow atomically resets the buyer's consecutive strike count to zero. Failed funding does not reset it.
- Five consecutive buyer-fault strikes (configurable with `BUYER_NONPAYMENT_STRIKE_LIMIT`) suspend the account for 48 hours (configurable with `BUYER_NONPAYMENT_SUSPENSION_HOURS`). Later strikes do not extend an active timed suspension.
- Only suspensions with source `nonpayment` self-restore after `suspended_until`. Restoration happens lazily during password/Google login, registration checks, JWT authentication and token refresh, and through the scheduled `accounts.tasks.restore_expired_nonpayment_suspensions_task` every 15 minutes.
- Administrative or legacy indefinite suspensions never self-restore. Administrative suspend/ban/reactivate actions clear timed-suspension metadata.

Profile and order responses expose read-only `account_status`, `suspended_until` and `buyer_nonpayment_strikes` for the relevant user.

### GET /api/orders/

List orders where the authenticated user is buyer or seller.

Authentication: Required.

Response:
```json
{
  "count": 1,
  "results": [
    {
      "id": 1,
      "order_number": "ORD-100001",
      "buyer": "buyer@example.com",
      "seller": "seller@example.com",
      "offer": 1,
      "buyer_request": 1,
      "status": "pending_payment",
      "shipping_address": "",
      "notes": "",
      "escrow": {
        "id": 1,
        "order": 1,
        "amount": "450.00",
        "status": "verification_pending",
        "buyer_verified_at": null,
        "seller_verified_at": null,
        "verification_pending_at": "...",
        "funded_at": null,
        "locked_at": null,
        "released_at": null,
        "refunded_at": null
      },
      "created_at": "...",
      "updated_at": "..."
    }
  ]
}
```

### GET /api/orders/{id}/

Retrieve an order detail.

Authentication: Required. Must be buyer or seller.

### PATCH /api/orders/{id}/update/

Update shipping address and notes. Buyer only. Order status must be
`pending_payment` (i.e. before the escrow is funded).

Authentication: Required. Buyer only.

Request:
```json
{
  "shipping_address": "12 Adeola Odeku Street, Victoria Island, Lagos",
  "notes": "Please call on arrival."
}
```

Validation: returns `400` when the order is no longer `pending_payment`:
```json
{ "status": "Shipping address can only be updated before escrow is funded." }
```

Response: `200` with the write serializer only,
`{ "shipping_address": "...", "notes": "..." }`. Use
`GET /api/orders/{id}/` when the full order is needed.

### POST /api/orders/{id}/verify-escrow/

Record one party's escrow verification. Both the buyer and the seller must
verify before the escrow can be funded.

Authentication: Required. Buyer or seller.

Request: no body.

Behaviour: sets `escrow.buyer_verified_at` when called by the buyer, or
`escrow.seller_verified_at` when called by the seller. Once both timestamps are
set the escrow moves from `verification_pending` to `verified`. Each party may
verify only once, and only while the escrow is in `verification_pending`.

Response: the updated order (`OrderSerializer`) including the nested `escrow`
with `buyer_verified_at` / `seller_verified_at`.

Validation:
* `400 {"detail": "No escrow found for this order."}`
* `400 {"detail": "Escrow is not in verification phase."}`
* `400 {"detail": "Buyer has already verified."}` / `"Seller has already verified."`
* `403` when the authenticated user is neither the buyer nor the seller:
  `{"detail": "Only the buyer or seller can verify escrow."}`

### POST /api/orders/{id}/cancel-escrow/

Cancel the transaction before verification completes. Buyer only.

Authentication: Required. Buyer only.

Request: no body.

Behaviour: allowed only while the escrow is `pending` or
`verification_pending` and the buyer has not verified yet. Sets the escrow to
`cancelled` and the order to `cancelled`, records one buyer-caused nonpayment
strike and notifies the seller.

Response: the updated order (`OrderSerializer`).

Validation:
* `400 {"detail": "Escrow can only be cancelled before verification is complete."}`
* `400 {"detail": "You have already verified this transaction. Cancellation is no longer available. Open a dispute instead."}`
* `403` when the order belongs to another buyer.

### POST /api/orders/{id}/fund-escrow/

Fund the escrow from the buyer's wallet.

Authentication: Required. Buyer only. Order status must be `pending_payment` and the escrow must be `verified` (both buyer and seller have verified).

Validates the wallet is `active` and has sufficient balance. Deducts from the buyer wallet, creates an `escrow_lock` transaction and ledger entry, sets escrow to `funded`, and order status to `escrow_funded`. Successful funding atomically resets the buyer's consecutive nonpayment strike count to zero. Notifies both parties.

Insufficient-balance responses are structured so the UI can show the exact shortfall:

```json
{
  "detail": "Insufficient wallet balance.",
  "balance": "10.00",
  "required": "90.00",
  "shortfall": "80.00"
}
```

### POST /api/orders/{id}/lock-escrow/

Lock the escrow (seller confirms intent to ship).

Authentication: Required. Seller only. Order status must be `pending_payment` or
`escrow_funded`. Escrow must be `funded`.

Sets escrow to `locked` and order to `processing`.

### POST /api/orders/{id}/ship/

Mark order as shipped.

Authentication: Required. Seller only. Order status must be `processing`.

Sets order to `shipped`. Notifies buyer.

### POST /api/orders/{id}/deliver/

Mark order as delivered.

Authentication: Required. Buyer only. Order status must be `shipped`.

Sets order to `delivered`. Notifies seller.

### POST /api/orders/{id}/release-escrow/

Release escrow funds to seller.

Authentication: Required. Buyer only. Order status must be `delivered`. Escrow must be `locked`.

Credits seller's wallet with (escrow amount - $1.00 commission), credits platform wallet (user ID 1) with $1.00 commission, creates `escrow_release` and `commission` transactions, sets escrow to `released`, order to `released` (the seller then confirms receipt to complete the order). Notifies seller.

A `disputed` or `under_review` escrow cannot be released here; resolve the dispute instead.

### POST /api/orders/{id}/refund-escrow/

Refund escrow back to buyer.

Authentication: Required. Buyer only. Escrow must be `funded` and the seller must not have locked it yet. Otherwise, open a dispute.

Credits buyer's wallet with full escrow amount, creates `refund` transaction, sets escrow to `refunded`, order to `cancelled`. Notifies seller.

A `disputed` or `under_review` escrow cannot be refunded here; resolve the dispute instead.

### POST /api/orders/{id}/seller-confirm-release/

Seller confirms receipt of the released payout, completing the order.

Authentication: Required. Seller only. Order status must be `released` and the
escrow must be `released`.

Request: no body.

Behaviour: sets the escrow to `settled` (recording `settled_at` and
`settled_amount_seller`) and the order to `completed`. Notifies the buyer.

Response: the updated order (`OrderSerializer`).

Validation:
* `400 {"detail": "Escrow has not been released yet."}`
* `404` when the order does not belong to the authenticated seller or is not
  `released`.

### GET /api/escrow/{id}/ledger/

List the money movements recorded against an escrow, newest first.

Authentication: Required. Buyer or seller on the order that owns the escrow.

Response (paginated):
```json
{
  "count": 2,
  "results": [
    {
      "id": 2,
      "escrow": 1,
      "entry_type": "credit",
      "party": "seller",
      "amount": "89.00",
      "balance_before": "0.00",
      "balance_after": "89.00",
      "reference": "3f6c1d0e-8a45-4f2b-9c6d-1e7a9b0c2d34",
      "description": "Escrow release for Order #1",
      "created_at": "..."
    }
  ]
}
```

`entry_type` is `debit` or `credit`; `party` identifies whose side of the
escrow the entry belongs to (`buyer` / `seller` / `platform`).

### GET /api/escrow/{id}/audit-log/

List the escrow state-transition history, newest first.

Authentication: Required. Buyer or seller on the order that owns the escrow.

Response (paginated):
```json
{
  "count": 1,
  "results": [
    {
      "id": 1,
      "escrow": 1,
      "action": "Buyer funded escrow",
      "from_status": "verified",
      "to_status": "funded",
      "performed_by": 3,
      "performed_by_email": "buyer@example.com",
      "details": "",
      "created_at": "..."
    }
  ]
}
```

Both list endpoints return `404` when the escrow does not exist or the
authenticated user is not a party to its order.

---

## Wallet

Transaction types: `deposit`, `withdrawal`, `escrow_lock`, `escrow_release`, `refund`, `commission`.

Transaction statuses: `completed`, `pending`, `failed`.

Wallet statuses: `active`, `locked`, `frozen`, `withdrawals_suspended`. Only an
`active` wallet can withdraw.

### GET /api/wallet/

Get the authenticated user's wallet with a bounded recent-history preview.

Authentication: Required.

The `transactions` array contains only the 20 newest transactions, newest first. `transactions_count` is the full ledger count. Use `GET /api/transactions/` to page through older records; clients must not treat this preview as the complete history.

Response:
```json
{
  "id": 1,
  "user": 1,
  "balance": "1000.00",
  "status": "active",
  "transactions_count": 1,
  "transactions": [
    {
      "id": 1,
      "wallet": 1,
      "type": "deposit",
      "amount": "500.00",
      "reference": "",
      "status": "completed",
      "created_at": "..."
    }
  ],
  "created_at": "...",
  "updated_at": "..."
}
```

Wallet is auto-created on first access.

### POST /api/wallet/deposit/

Initialize a Paystack deposit.

Authentication: Required.

Request:
```json
{
  "amount": "500.00",
  "frontend_url": "https://app.example.com",
  "return_url": "mobile://wallet"
}
```

Validation: `amount` must be at least `0.01`.

`frontend_url` is optional. Its origin must match `FRONTEND_URL`,
`PAYSTACK_CALLBACK_URL`, or an entry in `FRONTEND_ALLOWED_ORIGINS`; otherwise
the server falls back to `FRONTEND_URL`.

`return_url` is optional and is for the mobile app. It must be an app deep link
using a scheme listed in `MOBILE_APP_URL_SCHEMES` (default `mobile,exp,exps` —
`mobile` is the Expo scheme in `mobile/app.json`, `exp`/`exps` are Expo Go);
anything else returns 400 with a `return_url` field error. When present, the
server stores it on the pending transaction and gives Paystack its own
`/api/paystack/callback/` as the callback URL (`PAYSTACK_API_CALLBACK_URL`, or
the incoming request's absolute URL), because Paystack only accepts http(s)
callbacks. The app should open `authorization_url` with
`WebBrowser.openAuthSessionAsync(authorization_url, return_url)`.

Creates a pending deposit transaction and returns a Paystack authorization URL.
Frontend should redirect the user to `authorization_url`.

After payment, Paystack redirects the browser to `/api/paystack/callback/`,
which verifies the payment and then redirects to the app deep link stored in
`return_url` (with `?deposit=success|pending|failed&reference=...`, plus
`amount` and `balance` on success) or, for website checkouts, to the frontend
wallet page with `?deposit=success` or `?deposit=failed`.

`deposit=pending` means Paystack has not settled the payment yet (for example
`ongoing`, `processing` or `abandoned`). It is not a failure: the deposit stays
`pending` so a later webhook or `verify` can credit it, and the app should keep
its "not confirmed yet" retry affordance.

A redirect only means the browser came back; the app must still call
`POST /api/wallet/verify/` with the reference to let the API credit the wallet.

Response:
```json
{
  "authorization_url": "https://checkout.paystack.com/abc123",
  "reference": "ref_abc123"
}
```

### POST /api/wallet/verify/

Verify a Paystack deposit and credit the wallet.

Authentication: Required.

Request:
```json
{
  "reference": "ref_abc123"
}
```

Response (wallet after credit):
```json
{
  "wallet": {
    "id": 1,
    "user": 1,
    "balance": "1500.00",
    "status": "active",
    "transactions": [],
    "created_at": "...",
    "updated_at": "..."
  },
  "transaction": {
    "id": 2,
    "wallet": 1,
    "type": "deposit",
    "amount": "500.00",
    "reference": "ref_abc123",
    "status": "completed",
    "created_at": "..."
  }
}
```

Errors return 400 with `{"reference": "..."}`:

- `This payment reference does not belong to your account.` — the reference
  belongs to another user's deposit. References are never credited across
  accounts.
- `This payment was not made by your account.` — Paystack reports a different
  customer email for the payment than the signed-in user's email.
- `Paystack has not confirmed this payment yet. Try again in a moment.` —
  Paystack reported `ongoing`/`pending`/`queued`/`processing`, or the checkout
  was `abandoned` (Paystack keeps an abandoned checkout payable). The deposit
  stays `pending` (it is **not** marked `failed`) so the `charge.success` webhook
  can still credit it.
- `Payment verification failed.` — Paystack reported a terminal failure
  (`failed`, `reversed`); the deposit is marked `failed` and its checkout can no
  longer be credited.
- `We could not confirm this payment with Paystack. Please try again in a
  moment.` — the Paystack request itself failed (invalid reference, outage,
  timeout). The deposit is left unchanged and can be verified again later.

Verifying an already-completed reference is idempotent and returns the current
wallet without crediting twice, even when the callback, webhook, and verify
request arrive at the same time. The credited amount is always the deposit
amount recorded when the checkout was created, not the amount replayed by a
callback.

### POST /api/wallet/withdraw/

Send money from the wallet to a Nigerian bank account via Paystack.

Authentication: Required. Wallet status must be `active`.

Request:
```json
{
  "amount": "250.00",
  "account_number": "0123456789",
  "bank_code": "058",
  "account_name": "Test User",
  "idempotency_key": "wd_8b7f0f32-58f4-4f45-a4f6-e629d970f214"
}
```

`idempotency_key` is required. Generate a unique key (1–64 characters) for each
withdrawal attempt and reuse it when retrying the same amount and bank details.
Keys are unique per wallet. Reusing a key with different details returns `409`.
A completed retry returns the original transaction without another debit or
Paystack transfer. A retry while the first transfer is pending returns that
same pending transaction without reserving funds again. A definitively failed
withdrawal can be retried with the same key after its funds have been released.

Validation: all fields are required; `amount` must be at least `0.01` and no
greater than the available balance. Bank-account resolution, recipient
creation, and transfer initiation run in Celery. The submitted bank details are
encrypted while queued and erased after recipient creation. The worker verifies
that `account_name` matches the bank account holder (case-insensitive; middle
names and name order are ignored); a mismatch marks the withdrawal `failed` and
returns the reserved funds.

The amount is reserved atomically before the task is queued, so concurrent
requests cannot overdraw. The API responds with `202 Accepted` while the
transaction is `pending`; the web and mobile wallets refresh status
automatically. A synchronous worker failure returns `200` with the terminal
transaction status so the client can show the failure and refreshed wallet
balance. Failed transactions include a sanitized `failure_reason`; reserved
funds have already been returned. Clients must not describe a withdrawal as
sent unless `transaction.status` is `completed`. If Paystack definitively
rejects the transfer, the reservation is released and the transaction is marked
`failed`. If the outcome is unknown (timeout, connection loss, or a Paystack
5xx), the funds stay reserved and the transaction is reconciled against Paystack
using the stable transaction reference.
A Celery worker and beat process must be running: the beat schedule retries
unpublished withdrawals every two minutes and reconciles ambiguous transfers
every five minutes.

Response:
```json
{
  "wallet": { "id": 1, "user": 1, "balance": "750.00", "status": "active", "transactions": [], "transactions_count": 1 },
  "transaction": {
    "id": 7,
    "wallet": 1,
    "type": "withdrawal",
    "amount": "250.00",
    "fee": "0.00",
    "reference": "wd_8b7f0f3258f44f45a4f6e629d970f214",
    "status": "pending",
    "failure_reason": "",
    "created_at": "..."
  },
  "message": "Withdrawal submitted and is processing."
}
```

A queued or idempotently replayed pending withdrawal returns `202`; completed
or synchronously failed transactions return `200`. The transaction status and
`failure_reason`, not the HTTP status alone, determine the user-facing result.
A key mismatch returns `409 {"idempotency_key": "..."}`. Other validation
failures return `400` with a field-specific error.

### GET /api/seller/contact-access/

Current seller contact-access state, plus the configured fee and duration.

Authentication: Required. Seller role required.

An optional single relationship selector may be supplied: `conversation_id`,
`buyer_request_id`, or `offer_id`. The authenticated seller must belong to the
selected relationship. Do not supply more than one selector. With a
relationship selector, `has_access` is true if either participant has valid
contact access; the response includes `paid_by` (`buyer`, `seller`, or
`both`). Without a selector, the response describes the seller's own access.

Account-wide response when access is active:
```json
{
  "has_access": true,
  "expires_at": "2026-11-16T10:00:00Z",
  "amount_paid": "500.00",
  "fee": "500.00",
  "duration_days": 3
}
```

Response when access has expired or was never purchased:
```json
{
  "has_access": false,
  "fee": "500.00",
  "duration_days": 3,
  "balance": "0.00"
}
```

### POST /api/seller/pay-contact-fee/

Charges the seller the contact-access fee (default ₦500 for 3 days) so they can
message buyers. Sellers only.

Authentication: Required. Seller role required. No request body is required
for account-wide access. An optional single `conversation_id`,
`buyer_request_id`, or `offer_id` may be provided to apply the existing
contact-access rules to that relationship. The authenticated seller must
belong to the selected relationship.

Example request for a specific conversation:
```json
{ "conversation_id": 9 }
```

One valid contact-access grant by either participant is sufficient. When a
relationship selector is supplied and the other participant already has valid
access, the endpoint returns that existing access without charging the seller.

The fee is debited from the seller wallet and credited to the **platform
wallet**, resolved by `marketplace.escrow.get_platform_wallet` (in order:
`platform_wallet_user_id` setting, `PLATFORM_WALLET_USER_ID` setting/env,
then the `wallet_contact_fee_recipient` email, defaulting to
`aaronicks@gmail.com`). Both sides receive a completed ledger transaction. If
no account matches the configured/default recipient, the charge is refused
instead of crediting an arbitrary account. The fee amount and duration come
from the `wallet_contact_fee` and
`wallet_contact_duration_days` platform settings and are unchanged.

Response (200):
```json
{
  "has_access": true,
  "expires_at": "2026-11-16T10:00:00Z",
  "amount_paid": "500.00"
}
```

Errors return 402 with `has_access: false` and an `error` such as
`Insufficient balance. Need at least ₦500.00.` or
`Platform wallet is not configured. Please contact support.`

### GET /api/buyer/contact-access/

Return the buyer's current contact-access state, configured fee and duration.
Authentication: Required. Buyer role required.

An optional single relationship selector may be supplied: `conversation_id`,
`buyer_request_id`, or `offer_id`. The authenticated buyer must belong to the
selected relationship. Do not supply more than one selector. With a
relationship selector, `has_access` is true if either participant has valid
contact access; the response includes `paid_by` (`buyer`, `seller`, or `both`).
Without a selector, the response describes the buyer's own access.

Response (200) when access is active:
```json
{
  "has_access": true,
  "expires_at": "2026-11-16T10:00:00Z",
  "fee": "500.00",
  "duration_days": 3,
  "amount_paid": "0.00",
  "paid_by": "seller"
}
```

When access is unavailable, the response contains `has_access: false`, the
configured `fee` and `duration_days`, and the buyer's current wallet `balance`.

### POST /api/buyer/pay-contact-fee/

Pay or renew the existing buyer contact-access fee. Authentication: Required.
Buyer role required. No request body is required for account-wide access. An
optional single `conversation_id`, `buyer_request_id`, or `offer_id` may be
provided to apply the existing contact-access rules to that relationship.
The authenticated buyer must belong to the selected relationship.

Example request for a specific conversation:
```json
{ "conversation_id": 9 }
```

One valid contact-access grant by either participant is sufficient. When a
relationship selector is supplied and the other participant already has valid
access, the endpoint returns that existing access without charging the buyer.
Otherwise the configured fee is deducted from the buyer's wallet and the
existing transaction/access records are used; the call feature does not create
a separate charge or subscription.

Response (200): `{ "has_access": true, "expires_at": "...", "amount_paid":
"500.00" }` (the amount can be `"0.00"` when existing relationship access
already covers the request). Insufficient balance or an unavailable platform
wallet returns `402` with `has_access: false` and an `error`. Invalid or
unauthorized relationship selectors return `400`.

### GET /api/admin/wallets/{id}/

Returns wallet status, user summary, the 50 newest transactions, the 50 newest audit records, and the full `transactions_count` / `audit_logs_count`. This keeps the admin detail payload bounded while preserving the total counts.

Authentication: Required. Staff permission `view_wallets`.

### GET /api/admin/wallets/settings/

Returns seller contact-fee settings and the admin-credit fee percentage.
Missing settings are initialized with defaults ₦500.00, 3 days, and 1.00%
when a wallet manager first opens the settings page.

Authentication: Required. Staff permission `manage_wallets`.

### PUT /api/admin/wallets/settings/

Creates or updates the supplied wallet settings. The admin-credit percentage
is applied to subsequent platform-funded wallet credits.

Authentication: Required. Staff permission `manage_wallets`.

Request:
```json
{
  "settings": {
    "wallet_contact_fee": "750.00",
    "wallet_contact_duration_days": "5",
    "wallet_admin_credit_fee_percent": "1.00"
  }
}
```

### POST /api/admin/wallets/{id}/credit/

Credits another wallet from the configured platform wallet. The requested
amount is gross: the configured admin-credit fee percentage is deducted, the
recipient receives the net amount, and the platform wallet is debited by the
gross amount. The net credit and fee are recorded on the recipient transaction;
the platform debit is recorded separately. This internal admin action does not
initiate a Paystack payment.

The platform wallet must be active and have enough balance for the gross
amount. The platform wallet cannot be selected as its own credit recipient.

The fee must be non-negative with at most two decimal places. Duration must be
a positive whole number of days. The platform wallet recipient is intentionally
not editable through this wallet-manager endpoint; it remains restricted to
super-admin platform settings.

### GET /api/paystack/callback/

Paystack redirect callback — handles the browser redirect after a user completes
payment on Paystack. Verifies the transaction with Paystack API, credits the
wallet, and redirects to the frontend wallet page with a status indicator.

Authentication: None (redirect from Paystack).

Query params (added by Paystack):
- `reference` — Paystack transaction reference
- `trxref` — Alternate reference key (Paystack may send either)

Optional query param:
- `frontend_url` — only honoured when its origin matches `FRONTEND_URL`,
  `PAYSTACK_CALLBACK_URL`, or an entry in `FRONTEND_ALLOWED_ORIGINS`. Any other
  value falls back to `FRONTEND_URL`, which prevents open redirects and
  reflected XSS through this unauthenticated endpoint.

Returns an HTML page with JavaScript + meta-refresh redirect to
`{FRONTEND_URL}/wallet/success?amount=...&balance=...&reference=...`
on success, `{FRONTEND_URL}/wallet?deposit=failed` on a terminal failure, or
`{FRONTEND_URL}/wallet` when Paystack has not settled the payment yet.

When the transaction was created with a mobile `return_url`, the redirect goes
to that app deep link instead, with
`?deposit=success&reference=...&amount=...&balance=...`,
`?deposit=failed&reference=...` for a terminal failure, or
`?deposit=pending&reference=...` while Paystack has not settled the payment.

The handoff depends on the checkout browser:

- **iOS** (`ASWebAuthenticationSession`, detected by user agent) gets an HTTP
  `302` with `Location: <app deep link>`. iOS only returns the URL to the app —
  and closes the checkout — for a real redirect; a script or meta-refresh
  navigation to a custom scheme is ignored.
- **Everything else** (Android Custom Tabs) gets an HTML page that opens the
  scheme with JavaScript and a meta refresh, plus a manual "Return to app" link
  for browsers that block unknown schemes.

Frontend reads these URL params to display a confirmation modal. The mobile app
treats the redirect as a signal to call `POST /api/wallet/verify/`; the callback
already credits the wallet, so verification is idempotent.

### GET /api/transactions/

List the authenticated user's transactions (paginated), newest first.

Authentication: Required. Supports `page` and `page_size` (maximum 500).
Optional `type` and `status` query parameters filter the authenticated user's
transactions before pagination; for example, `?type=deposit&status=pending`.

Response:
```json
{
  "count": 2,
  "next": null,
  "previous": null,
  "results": [
    {
      "id": 1,
      "wallet": 1,
      "type": "deposit",
      "amount": "500.00",
      "reference": "",
      "status": "completed",
      "created_at": "..."
    }
  ]
}
```

### POST /api/wallet/paystack-webhook/

Paystack charge.success webhook — backup wallet credit when the frontend redirect
verification fails (e.g. user closes tab before redirect).

Authentication: None (HMAC-SHA256 signature verified).

Paystack sends a POST with `X-Paystack-Signature` header.

Processes `charge.success` events: verifies the transaction via Paystack API and
credits the user's wallet atomically. Creates a `WALLET_DEPOSIT` notification.

Returns `200 OK` on success (or if already processed).

---

## Notifications

Notifications are auto-generated for these events:

| Event | Recipient |
|-------|-----------|
| New offer submitted | Buyer (request owner) |
| Offer accepted | Seller |
| Escrow funded | Seller |
| Escrow released | Seller |
| Escrow refunded | Seller |
| Order shipped | Buyer |
| Order delivered | Seller |
| New message | Other conversation participant |
| Message request accepted | Seller |
| Message request declined | Seller |
| New follower | Followed user (`type: new_follower`) |
| Dispute opened | Other order participant |
| Matching events (Phase 9 — see matching section) | Buyer / sellers per event |
| Discovery events (Section 12 — see below) | Followers / sellers with offers / demand owner |

Discovery notifications reuse this same notification centre, the same
`NotificationPreference` channel choices and the same push dispatcher; they
add no new endpoints:

| Type | Trigger | Recipient |
|---|---|---|
| `new_demand_for_you` | A followed buyer's demand becomes public and approved | Sellers following the buyer (skipped if the matching engine already alerted them) |
| `new_story_for_you` | A buyer publishes a live Story | Followers of the creator + sellers interested in the category |
| `new_reel_for_you` | A buyer publishes a live Reel | Followers of the creator + sellers interested in the category |
| `demand_activity` | The buyer's own demand reaches a view milestone (10/50/100/250/500/1000) | Demand owner |
| `demand_updated` | Budget, deadline, quantity or title changes on a live demand | Sellers with a pending/accepted offer |

Controls: `DiscoveryConfig.notifications_enabled` (master),
`notification_daily_cap` (per recipient per day, default 3),
`notification_recipient_limit` (fan-out cap, default 50) and per-event toggles.
Discovery sends never consume `MatchingConfig`'s hour rate limit, so they
cannot suppress transactional notifications. Impressions never notify, and
every send is deduplicated through `NotificationDispatch`.

Notification fields:
```json
{
  "id": 1,
  "recipient": "user@example.com",
  "type": "offer_received",
  "title": "New Offer",
  "message": "You received a new offer for 'Need an iPhone 15'",
  "reference_id": 1,
  "is_read": false,
  "created_at": "..."
}
```

### GET /api/notifications/

List the authenticated user's notifications, newest first.

Authentication: Required.

### POST /api/notifications/{id}/read/

Mark a single notification as read.

### POST /api/notifications/mark-all-read/

Mark all unread notifications as read.

---

## Conversations

Conversation statuses: `pending` (message request), `active` (accepted), `rejected`.

Only sellers can initiate conversations — they create a message request linked to a `BuyerRequest`. The buyer receives a notification and can accept or reject. Once accepted, normal messaging begins.

### POST /api/conversations/create/

Create a conversation (seller initiates a message request).

Authentication: Required. Seller accounts only.

Request:
```json
{
  "buyer_request": 1
}
```

Response (201):
```json
{
  "id": 1,
  "buyer": "buyer@example.com",
  "seller": "seller@example.com",
  "order": null,
  "buyer_request": 1,
  "status": "pending",
  "last_message": null,
  "messages": [],
  "created_at": "...",
  "updated_at": "..."
}
```

Validations:
- Only one conversation per seller per buyer request.
- Seller cannot start a conversation with themselves.
- Buyer request must exist.
- The seller must pass the same marketplace eligibility gates as offers (`assert_seller_can_start_conversation`):
  - account must be active and not banned/suspended (and not admin-flagged as banned, suspended or under investigation unless whitelisted),
  - neither party may have blocked the other,
  - the seller must be authorised for the request's category,
  - the request must be `open`, public and moderation-approved, and still matchable.
- Eligibility is checked **before** the contact fee is charged: a blocked seller or a hidden/closed request never debits the wallet.
- The contact fee and the conversation are saved in one atomic transaction. If the conversation cannot be created (for example two concurrent requests race the unique seller/request constraint), the fee is rolled back and the duplicate is rejected.
- Rejected requests return `400` with a `buyer_request` detail; restricted sellers return `403`.
- `buyer_request` must be a numeric id. A non-numeric value returns `400` with a `buyer_request` detail instead of a server error.

### GET /api/conversations/

List the authenticated user's conversations.

Authentication: Required.

Each row is a lightweight preview: it includes `last_message`, `unread_count` and the demand/buyer metadata, but **never** the full message history. Fetch a thread through `GET /api/conversations/{id}/messages/`. The list is resolved with a constant number of queries regardless of how many conversations or messages exist, so it is safe to poll.

Reading conversations is **not** gated by seller contact access. An expired seller can still list conversations, open a thread and read messages; only sending and starting new conversations require active access. This lets the chat UI show a renewal prompt instead of becoming unusable.

Optional query parameters:
- `q` — case-insensitive search over the other participant's name/email, the buyer request title and the order number. Omit it to keep the existing Messages screen behaviour unchanged.
- `order` — filter to the conversation attached to that order id (`?order=42`). Used by the order screen's "Message" deep link, which only knows the order id. An invalid value returns an empty page rather than an error.

Response:
```json
{
  "count": 1,
  "results": [
    {
      "id": 1,
      "buyer": "buyer@example.com",
      "seller": "seller@example.com",
      "order": null,
      "buyer_request": 1,
      "status": "pending",
      "last_message": { "id": 1, "sender": "seller@example.com", "content": "I can fulfill this order...", "attachment": null, "is_read": null, "created_at": "..." },
      "created_at": "...",
      "updated_at": "...",
      "rejection_count": 0,
      "rejected_at": null,
      "buyer_request_title": "Need HDMI Cables",
      "buyer_request_image": "http://.../media/buyer_requests/98/hdmi.jpg",
      "buyer_name": "Buyer Name",
      "buyer_avatar": null,
      "seller_name": "Seller Name",
      "seller_avatar": null,
      "unread_count": 2,
      "buyer_last_seen_at": "2026-11-13T09:30:00Z",
      "seller_last_seen_at": "2026-11-12T18:05:00Z",
      "buyer_is_online": true,
      "seller_is_online": false,
      "buyer_typing": false,
      "seller_typing": false,
      "my_last_read_at": "2026-11-13T09:29:00Z",
      "other_last_read_at": "2026-11-12T18:04:00Z"
    }
  ]
}
```

Presence fields:
- `*_is_online` — true when that participant's `last_seen_at` is within the 120-second online window.
- `*_last_seen_at` — last heartbeat timestamp, or `null` if never seen.
- `*_typing` — true while that participant's typing timestamp is within the 6-second typing window.
- `my_last_read_at` / `other_last_read_at` — the viewer's and the other participant's conversation read timestamps.

Buyers see `pending` conversations listed as message requests. Sellers see all their conversations.

### GET /api/conversations/{id}/

Retrieve a conversation preview (metadata, presence, typing, unread count and read receipts) for polling an open thread.

Authentication: Required. Must be buyer or seller.

The response has the same shape as a list row: it does **not** include `messages`. Poll this endpoint to detect new messages through `last_message.id`, then load the thread from `GET /api/conversations/{id}/messages/`.

Like the list endpoint, this is a read path: expired seller contact access does not block it.

### GET /api/conversations/unread-count/

Total unread messages across every conversation the authenticated user belongs to, resolved in a single aggregate query.

Authentication: Required.

Response:
```json
{ "count": 3 }
```

### POST /api/conversations/{id}/typing/

Record that the caller is typing. The signal expires automatically after 6 seconds, so clients may send it at most every few seconds while composing.

Authentication: Required. Must be buyer or seller. Seller contact access must be active.

Request body: none.

Response (200):
```json
{ "detail": "ok" }
```

If the seller's contact access has expired, returns `403`:
```json
{
  "detail": "Your contact access has expired. Please renew to continue messaging.",
  "code": "contact_access_expired"
}
```

### POST /api/conversations/{id}/accept/

Accept a message request (buyer only).

Authentication: Required. Buyer only. Status must be `pending`.

Sets conversation status to `active`. Previous messages become visible to the buyer. The seller receives a `new_message` notification titled "Message Request Accepted".

### POST /api/conversations/{id}/reject/

Reject a message request (buyer only).

Authentication: Required. Buyer only. Status must be `pending`.

Sets conversation status to `rejected`, records `rejected_at`, and increments `rejection_count`. The seller receives a `new_message` notification titled "Message Request Declined"; no message is inserted into the thread. The seller may retry with a new opening message; after three rejections the seller is blocked for 24 hours and the notification says so.

### GET /api/conversations/{id}/messages/

List messages in a conversation. Sorted by creation time ascending.

Authentication: Required. Must be buyer or seller.

Pagination: page 1 contains the latest messages; later pages contain older history. `page_size` is accepted up to 500. For live polling, pass `after_id` with the largest message id already loaded. To load older history on demand, pass `before_id` with the smallest loaded message id. The response contains only messages newer or older than that cursor (returned oldest-to-newest). `after_id` and `before_id` cannot be used together. Invalid or non-positive cursor values return `400`.

Reading messages is not gated by seller contact access; an expired seller can still open the thread.

While status is `pending`, the buyer receives the seller's opening message as a locked placeholder: `content` is empty and `attachment` is `null`. After `active` or `rejected`, the buyer sees the real content.

Each message includes `is_read`:
- `true` when the message was sent by the viewer and the other participant's read timestamp has passed it.
- `false` when the viewer sent it but the other participant has not read it yet.
- `null` for messages sent by the other participant.

Fetching this endpoint advances the viewer's conversation read timestamp, which also resets the unread count. The exception is a buyer opening a `pending` request: the timestamp is not advanced, so the seller does not see the opening message as read before the buyer accepts.

### POST /api/conversations/{id}/messages/

Send a message in a conversation.

Authentication: Required. Must be buyer or seller.

Request:
```json
{
  "content": "Hello, is this still available?"
}
```

With attachment (multipart/form-data):
```
content: Hello, here are the photos
attachment: <file>
```

Rules:
- **Seller**: may send one opening message while `pending`, any message while `active`, and a fresh retry opening message while `rejected` (unless the 24h block after three rejections is still active). A retry reopens the conversation as `pending`; opening messages from earlier attempts do not block it.
- **Buyer**: can only send when `active`. A rejected conversation cannot be reopened by the buyer.
- **Blocked retry**: while the 24h penalty after three rejections is active, the seller receives `400` and the conversation stays `rejected` (the stored status is never mutated by a failed send).
- **Expired contact access**: a seller whose paid contact access has expired receives `403` with `{"detail": "...", "code": "contact_access_expired"}`. The client should offer the wallet renewal flow. Reading remains available.
- **Content or attachment required**: an empty/whitespace-only `content` with no attachment returns `400`.
- **Attachment**: max 2MB, and the MIME type must be `image/*`, `video/*`, or `audio/*`. Other file types are rejected with `400`.
- **Private attachment URLs**: message responses (including the POST response) return a short-lived signed link such as `/api/messages/attachments/{id}/?token=...`, never a public `/media/message_attachments/` URL. The link is bound to the participant it was issued for.

Notifies the other participant.

## Voice and Video Calls

Calls are available only in an authenticated, active buyer/seller conversation.
They use WebRTC media with the existing API and authenticated WebSocket for
signaling; media is peer-to-peer or relayed by the configured TURN server.
Call media is not recorded; call metadata is retained for call history and
administrative monitoring. Calls are not metered or charged separately.
Starting or answering a call requires valid contact access for the
buyer-seller relationship. Access uses the existing account-wide buyer/seller
contact-fee grants: one valid grant paid by either participant is sufficient.
The existing ₦500 contact-fee and wallet flows remain the only contact-access
payment mechanism.

The seller is the only party allowed to make the first call. A buyer may call
back only after the seller initiated a call in the same conversation. Call
access and account restrictions are always rechecked by the backend; client
controls and the `can_initiate` status value are not authorization.

Call lifecycle and ICE/SDP signaling events are also delivered over the
authenticated Channels WebSocket at `/ws/calls/`. WebSockets carry signaling
only; audio/video media is exchanged by WebRTC. The REST endpoints below remain
authoritative for authorization, persisted call state, candidate history, and
call creation/answer/end. The frontend keeps REST polling as a recovery path.

The browser calling interface is available from the active conversation in
`/chat`. Browsers require HTTPS (except localhost) to request camera and
microphone access. Production deployments should configure a TURN service:
STUN-only connections cannot traverse every NAT or corporate firewall. See
`CALL_STUN_URLS`, `CALL_TURN_URLS`, and `CALL_TURN_SHARED_SECRET` in
`.env.example`. Production requires a TURN service configured with
`use-auth-secret` and the same high-entropy secret as
`CALL_TURN_SHARED_SECRET`. Configure both UDP and TLS/TCP relay endpoints, for
example:

```dotenv
CALL_STUN_URLS=["stun:turn.example.com:3478"]
CALL_TURN_URLS=turn:turn.example.com:3478?transport=udp,turns:turn.example.com:5349?transport=tcp
CALL_TURN_SHARED_SECRET=<deployment-only-turn-secret>
```

Open the TURN listener and its configured UDP relay port range in the network
firewall. The TURN shared secret stays on the server; clients receive
per-user credentials that expire after one hour. Never put the shared secret
in browser or mobile configuration.

### WebSocket `/ws/calls/`

Connect using the existing JWT access token as a WebSocket subprotocol (never
as a URL query parameter):

```js
new WebSocket("wss://api.example.com/ws/calls/", ["jwt", accessToken])
```

The server accepts the `jwt` subprotocol and validates the token, account
status, and token expiry. Unauthenticated connections close with code `4401`.
Messages use the common envelope:

```json
{ "event": "call:incoming", "payload": { "call": { "id": 17 } } }
```

Client events are validated against the persisted call and authenticated
participant. They cannot create, accept, decline, or end calls: seller-first
initiation, buyer callbacks, contact-fee validity, conversation state, blocks,
calling restrictions, and account eligibility are checked by the backend.
Create, accept, decline, mark busy, and end calls through their REST endpoints;
the resulting lifecycle events are published by the server. Client
`call:failed` reports a terminal signaling failure and is persisted. Client
ICE candidates can be submitted by WebSocket or REST and are persisted for
short-lived signaling/recovery. SDP and ICE payloads are only sent to call
participants. The socket accepts text JSON messages up to 256 KiB, limits each
user to 120 signaling messages per minute and 90 ICE candidates per minute,
and rejects repeated SDP/ICE payloads from the same participant for 60
seconds. Lifecycle events emitted by REST are server-only and cannot be
replayed by a client.

Supported event names are:

| Event | Direction | Payload |
|---|---|---|
| `call:initiate` | server → caller | `{ "call": { "id": 17, "conversation_id": 9, "mode": "audio", "status": "ringing", "initiated_by_me": true, ... } }` |
| `call:incoming` | server → recipient | `{ "call": { "id": 17, "conversation_id": 9, "mode": "audio", "status": "ringing", "initiated_by_me": false, ... }, "initiator_name": "Seller" }` |
| `call:ringing` | server → caller | Same metadata-only call object as `call:initiate`. |
| `call:accept` | server → both participants | `{ "call_id": 17, "conversation_id": 9, "status": "connected" }` |
| `call:decline` | server → participants | `{ "call_id": 17, "conversation_id": 9, "status": "declined", "end_reason": "declined", "duration_seconds": 0 }` |
| `call:busy` | server → participants | `{ "call_id": 17, "conversation_id": 9, "status": "busy", "end_reason": "busy", "duration_seconds": 0 }` |
| `call:unavailable` | server → requesting user | `{ "code": "contact_access_expired", "detail": "..." }`; sent for an expired contact-access rejection. Other signaling failures use `call:failed`. |
| `call:offer` | server → recipient; client → other participant for renegotiation | `{ "call_id": 17, "offer": { "type": "offer", "sdp": "..." } }` |
| `call:answer` | server → caller; client → other participant for renegotiation | `{ "call_id": 17, "answer": { "type": "answer", "sdp": "..." } }` |
| `call:ice_candidate` | client → server and server → other participant; server acknowledges sender | Sender acknowledgement: `{ "call_id": 17, "signal_id": 24, "accepted": true }`. Peer event: `{ "call_id": 17, "signal_id": 24, "candidate": { ... } }`. |
| `call:end` | server → participants | `{ "call_id": 17, "conversation_id": 9, "status": "ended", "end_reason": "ended", "duration_seconds": 82 }` (or `status: "cancelled"` when cancelled). |
| `call:missed` | server → participants | `{ "call_id": 17, "conversation_id": 9, "status": "missed", "end_reason": "missed", "duration_seconds": 0 }` |
| `call:failed` | client → server to report failure; server → sender for rejection, and server → peer for terminal failure | Client: `{ "call_id": 17, "reason": "connection_failed" }`. Server rejection: `{ "code": "...", "detail": "..." }`. Peer terminal event: `{ "call_id": 17, "conversation_id": 9, "status": "failed", "end_reason": "connection_failed", "duration_seconds": 0 }`. |
| `call:reconnect` | client → server; server → other participant | `{ "call_id": 17 }` |
| `call:status` | client → server; server → requesting user | Request: `{ "call_id": 17 }`. Response: `{ "call": { "id": 17, "status": "connected", ... } }` (metadata only). |

Only `call:offer`, `call:answer`, `call:ice_candidate`, `call:failed`,
`call:reconnect`, and `call:status` are accepted from clients. `call:initiate`,
`call:incoming`, `call:ringing`, `call:accept`, `call:decline`, `call:busy`,
`call:unavailable`, `call:end`, and `call:missed` are server-only events.
Server terminal events include the persisted status, end reason, and duration
as applicable. Server lifecycle events may include the current call object,
but it contains metadata only. SDP is provided only in call-specific
offer/answer events or an authenticated REST call response. A client signaling
message has exactly this envelope shape:

```json
{
  "event": "call:ice_candidate",
  "payload": {
    "call_id": 17,
    "candidate": {
      "candidate": "candidate:...",
      "sdpMid": "0",
      "sdpMLineIndex": 0,
      "usernameFragment": "..."
    }
  }
}
```

Client messages with an unknown event, extra envelope fields, malformed
payloads, invalid call state, or an unauthorized call id are rejected.
Unanswered calls are marked missed by a Celery Beat sweep every 15 seconds
using `CALL_RING_TIMEOUT_SECONDS`; REST and WebSocket access also enforce the
deadline immediately. In production, serve the
application with Daphne (ASGI) and configure `REDIS_URL` for the Channels
Redis layer; local development and tests use the in-memory layer. Restrict
WebSocket origins to the configured frontend origin.

### GET /api/calls/config/

Return the ICE server configuration for the authenticated client.

Authentication: Required.

Response (200):
```json
{
  "enabled": true,
  "ice_servers": [
    { "urls": "stun:stun.l.google.com:19302" },
    {
      "urls": ["turn:turn.example.com:3478"],
      "username": "1796745600:42",
      "credential": "short-lived-HMAC-credential"
    }
  ]
}
```

`enabled` follows the administrator's `calling_enabled` platform setting.
When false, `ice_servers` is empty and starting or answering calls returns
`503`. The TURN server entry is omitted unless both TURN environment settings
are configured. Credentials are scoped to the authenticated user and expire
after one hour.
Administrators can pause calling with the `In-App Voice and Video Calls` toggle
in the existing Platform Settings screen.

### GET /api/calls/incoming/

Poll for unanswered calls addressed to the authenticated user. The web app
checks this endpoint while visible, including when the user is outside the chat
screen, and links incoming calls to `/chat?conversation={conversation_id}`.
The native mobile app polls while foregrounded and opens the corresponding
`/chat/{conversation_id}` conversation.

Authentication: Required.

Response (200):
```json
{
  "calls": [
    {
      "id": 17,
      "conversation_id": 9,
      "mode": "video",
      "status": "ringing",
      "initiator_name": "Seller Name"
    }
  ]
}
```

This lightweight list does not expose SDP or ICE candidates. Expired and
blocked calls are omitted.

### GET /api/calls/history/

List call records where the authenticated user was the initiator or recipient.
The history contains timing and final status, but never SDP or ICE data.

Authentication: Required. Results are scoped to the authenticated user and
follow the configured DRF list pagination.

Response item:
```json
{
  "id": 17,
  "conversation_id": 9,
  "buyer_id": 7,
  "seller_id": 42,
  "buyer_request_id": 31,
  "initiator_id": 42,
  "recipient_id": 7,
  "mode": "video",
  "status": "ended",
  "created_at": "...",
  "answered_at": "...",
  "ended_at": "...",
  "duration_seconds": 82,
  "end_reason": "ended"
}
```

### GET /api/conversations/{id}/calls/

Poll the current call and retrieve call permission/contact-access status for
the conversation. This is the existing status endpoint; there is no separate
call-permission or active-call-status URL.

Authentication: Required. Must be a conversation participant. The conversation
must be active and neither participant may have blocked the other.

Response (200):
```json
{
  "call": {
    "id": 17,
    "conversation_id": 9,
    "initiator_id": 42,
    "recipient_id": 7,
    "mode": "video",
    "status": "ringing",
    "offer": { "type": "offer", "sdp": "..." },
    "answer": null,
    "initiated_by_me": false,
    "created_at": "...",
    "answered_at": null,
    "ended_at": null
  },
  "can_initiate": true,
  "has_contact_access": true,
  "contact_access_expires_at": "2026-12-12T10:00:00Z"
}
```

`can_initiate` indicates whether this participant
may initiate the first seller call or a buyer callback in this conversation.
It is a UI hint only: contact access, account availability, restrictions, and
other permissions are checked again when the call starts.

`call` is `null` when the conversation has no ringing or connected call. If
contact access expires while a call is active, polling may return its newly
ended call record. Polling this endpoint does not renew, charge or require
contact access. An unanswered call expires after
`CALL_RING_TIMEOUT_SECONDS` (60 seconds by default). A non-participant gets
`404`; an inactive conversation returns `400`; blocked, restricted or inactive
accounts are denied with `403`.

### POST /api/conversations/{id}/calls/

Start an audio or video call. The offer must be a WebRTC SDP offer generated by
the client.

Authentication: Required. Must be the buyer or seller in the active
conversation; both accounts must be active and neither may have blocked the
other or have an active call restriction. At most one ringing or connected
call may exist per thread. Call start and answer share a limit of 10 requests
per hour outside tests. Call end actions are limited to 60 requests per minute
outside tests.

The seller may initiate the first call. A buyer may use this same endpoint only
to call back the seller after a call was previously initiated by that seller in
this exact conversation. A buyer cannot use another conversation or a
manipulated request to place a first call.

Request:
```json
{
  "mode": "audio",
  "offer": { "type": "offer", "sdp": "..." }
}
```

Response (201): Call object shown above. A ringing call also creates the
existing `incoming_call` notification for the recipient, linked to the
conversation. Invalid mode/SDP returns `400`; expired contact access returns
`403` with a structured response:

```json
{
  "success": false,
  "code": "contact_access_expired",
  "detail": "Contact access is required or has expired. Pay or renew your existing contact access to continue calling.",
  "message": "Contact access is required or has expired. Pay or renew your existing contact access to continue calling.",
  "amount": "500.00",
  "currency": "NGN",
  "validity_hours": 72,
  "renewal_required": true
}
```

The amount and validity are read from the existing contact-fee settings; the
example shows the default ₦500 fee and 72-hour access. Renew through the
existing buyer or seller flow:
`GET /api/buyer/contact-access/`, `POST /api/buyer/pay-contact-fee/`,
`GET /api/seller/contact-access/`, and
`POST /api/seller/pay-contact-fee/`. Use `conversation_id` to request or renew
relationship access when appropriate. One valid payment by either participant
is sufficient for the relationship; calls add no payment product or
subscription. An existing active call or inactive conversation returns
`400`; a non-participant receives `404`. Invalid, blocked, restricted, or
inactive accounts are denied with `403`. A buyer attempting a first call
receives `403` with `code: "callback_not_allowed"`. Calls disabled by the
administrator return `503`; exceeding the configured rate limit returns
`429`.

### GET /api/calls/{id}/

Fetch call state and ICE candidates sent by the other participant since the
provided cursor. The client polls while a call is ringing or connected. The
answer SDP is included only when `include_answer=true` is supplied, so routine
polls do not repeatedly transfer large session descriptions.

Authentication: Required. Must be one of the two call participants.

Query parameter: `after_id` (optional non-negative ICE signal id; defaults to
`0`).

Response (200):
```json
{
  "call": { "id": 17, "status": "connected", "answer": { "type": "answer", "sdp": "..." } },
  "signals": [
    {
      "id": 24,
      "candidate": {
        "candidate": "candidate:...",
        "sdpMid": "0",
        "sdpMLineIndex": 0,
        "usernameFragment": "..."
      },
      "created_at": "..."
    }
  ]
}
```

Signals from the requesting participant are never returned. Candidate payloads
are limited in size and shape. A connected call ends automatically if neither
participant polls for `CALL_ACTIVE_TIMEOUT_SECONDS` (120 seconds by default).

### POST /api/calls/{id}/answer/

Accept an incoming call with a WebRTC SDP answer.

Authentication: Required. Only the recipient of a ringing call may answer;
the call's conversation must remain active, both accounts must remain
available, neither party may be blocked or restricted, and contact access
must still be current. This endpoint accepts the buyer accepting a seller's
call and also supports the seller accepting a buyer callback.

Request:
```json
{ "answer": { "type": "answer", "sdp": "..." } }
```

Response (200): Updated call object with `status: "connected"` and the saved
answer. Invalid answer SDP returns `400`; expired, declined or already answered
calls return `400`. Expired contact access or account/relationship restrictions
return `403`; calling disabled returns `503`.

### POST /api/calls/{id}/signals/

Submit one local WebRTC ICE candidate.

Authentication: Required. Must be a call participant. The initiator may send
candidates while ringing; either participant may send candidates once
connected. Limited to 120 signaling requests per minute outside tests.

Request:
```json
{
  "candidate": {
    "candidate": "candidate:...",
    "sdpMid": "0",
    "sdpMLineIndex": 0,
    "usernameFragment": "..."
  }
}
```

Response (201): The saved candidate and its signal id. ICE candidates are
deleted when the call ends, and SDP offer/answer data is cleared when a call
connects or ends. Call records retain operational status and timing, not media.

### POST /api/calls/{id}/end/

Cancel an unanswered outgoing call, decline an unanswered incoming call, or
end a connected call.

Authentication: Required. Must be a call participant.

Request:
```json
{ "action": "end" }
```

`action` is `cancel` (caller while ringing), `decline` (recipient while
ringing), `busy` (recipient while ringing), `failed` (either participant
while ringing or connected), or `end` (either party while connected). A
decline is therefore performed with `POST` to this endpoint using
`{"action":"decline"}`; there is no separate decline URL. Response (200):
Updated call object. A non-participant is denied; invalid action/state
combinations return `400`. Terminal calls cannot be reopened; a later call
creates a new record. Call sessions are visible read-only in Django admin for
operational review.

### Admin call monitoring and restrictions

These endpoints reuse the existing staff authentication and permission system.
All require an authenticated staff user with the named staff permission;
superusers bypass staff-profile checks. `view_calls` permits monitoring and
restriction-list reads. `manage_call_restrictions` is additionally required
for applying or lifting a restriction. The staff-role migration grants
`view_calls` to super admins, moderators, support agents, and trust & safety;
only super admins, moderators, and trust & safety receive
`manage_call_restrictions` by default. A staff account without the required
permission receives `403`.

The admin API returns call metadata, payment references and permission audit
events, but never returns stored SDP offers/answers or ICE candidates. Payment
references are read from the existing transaction/contact-access records; no
payment record is created by these endpoints.

#### GET /api/admin/calls/overview/

Return call KPIs and daily activity.

Authentication: Required. Staff permission: `view_calls`.

Query parameter: `days` is `7`, `30` (default), `90`, or `all`; other values
return `400`.

Response (200):
```json
{
  "days": "30",
  "can_manage_restrictions": true,
  "summary": {
    "total_calls": 120,
    "voice_calls": 85,
    "video_calls": 35,
    "completed_calls": 78,
    "missed_calls": 22,
    "failed_calls": 4,
    "average_duration_seconds": 132.4,
    "active_calls": 1,
    "contact_access_rejections": 9,
    "users_with_call_restrictions": 2
  },
  "activity_by_date": [
    {
      "date": "2026-12-08",
      "calls": 6,
      "voice_calls": 4,
      "video_calls": 2,
      "completed_calls": 4,
      "missed_calls": 1,
      "failed_calls": 0,
      "contact_access_rejections": 1
    }
  ]
}
```

#### GET /api/admin/calls/

List call metadata, newest first. Staff permission: `view_calls`.

Query parameters: `page` (default `1`), `page_size` (default `25`, maximum
`100`), `mode` (`audio` or `video`), `status` (`ringing`, `connected`,
`ended`, `declined`, `busy`, `cancelled`, `missed`, or `failed`),
`conversation_id` (positive integer), and `search` (up to 100 characters;
searches participant email/name and numeric call/conversation IDs). Invalid
filter values return `400`.

Response (200): Standard paginated response. Each result contains `id`,
`conversation_id`, `buyer`, `seller`, `demand`, `initiator`, `recipient`,
`mode`, `status`, `created_at`, `answered_at`, `ended_at`,
`duration_seconds`, and `end_reason`. Participant objects contain `id`,
`name`, `email`, `role`, and `account_status`. Demand is `{ "id": ..., "title":
"..." }` or `null`. SDP and ICE data are omitted.

#### GET /api/admin/calls/{id}/

Retrieve one call's metadata, associated buyer/seller/demand, contact-payment
references, and up to 50 permission audit events. Staff permission:
`view_calls`.

Response (200): The call-list fields, plus:

```json
{
  "contact_payment_references": [
    {
      "payer": { "id": 42, "name": "Seller", "email": "seller@example.com", "role": "seller", "account_status": "active" },
      "reference": "CONTACT_FEE_42_...",
      "payment_status": "completed",
      "amount": "500.00",
      "activated_at": "...",
      "expires_at": "...",
      "invalidated_at": null,
      "verified": true,
      "valid_at_call": true
    }
  ],
  "permission_events": [
    {
      "id": 81,
      "actor": "seller@example.com",
      "status": "success",
      "action": "seller_initiation",
      "code": "",
      "reason": "",
      "created_at": "..."
    }
  ]
}
```

Only existing buyer/seller contact-fee records applicable to the call are
listed. An empty list means no matching payment reference was found. A
nonexistent call returns `404`; no signalling payload is returned.

#### GET /api/admin/calls/restrictions/

List active, unexpired calling restrictions. Staff permission: `view_calls`.
Supports standard pagination (`page_size` defaults to `25`, max `100`) and
optional `search` over user name/email.

Response (200): Paginated restriction records containing `id`, `user_id`,
`user_name`, `user_email`, `reason`, `imposed_by_email`, `created_at`,
`expires_at`, `is_active`, `is_current`, `lifted_at`, and `lifted_by_email`.

#### POST /api/admin/calls/restrictions/

Restrict a buyer or seller from calling. Staff permission:
`manage_call_restrictions`.

Request:
```json
{
  "user_id": 42,
  "reason": "Repeated abusive call attempts",
  "expires_at": "2026-12-12T10:00:00Z"
}
```

`expires_at` is optional or `null` for a restriction with no scheduled expiry;
when supplied it must be a future timestamp. `reason` must contain at least
four non-whitespace characters and be at most 2,000 characters. Staff accounts,
non-buyer/seller accounts, and the acting staff member cannot be restricted.
Response (201): Restriction record as described above. Applying a restriction
ends any active calls for that user and writes an audit log entry. Invalid
input, unknown user, or an already active restriction returns `400`.

#### POST /api/admin/calls/restrictions/{id}/lift/

Lift a restriction. Staff permission: `manage_call_restrictions`. No request
body is required. Response (200): Updated restriction record, including
`is_active: false`, `lifted_at`, and `lifted_by_email`. A nonexistent
restriction returns `404`. Repeating the request for an already lifted
restriction returns its current record.

### Auto-creation on Offer Accept

When an offer is accepted, the existing conversation (if any) between the seller and buyer is updated:
- `order` is set to the new order
- `status` is set to `active`

If no conversation existed, one is created with status `active`.

---

## Follows

Follows are user-to-user relationships used by demand discovery (relationship
ranking and the "Following" feed tab). They never grant offer eligibility —
matching and offer permissions remain authoritative.

### POST /api/follows/toggle/

Toggle follow/unfollow a user.

Authentication: Required. Throttle: `60/minute`.

Sellers may follow only buyers they have **completed an order** with — an
active (pending/in-progress) order is not enough (`400` otherwise). Buyers may
only follow back: a buyer's follow request succeeds only when the target seller
already follows the buyer (`400` otherwise). Unfollowing is always allowed.

Request:
```json
{
  "user_id": 42
}
```

Responses:

- Not previously following — `201`:
  ```json
  { "following": true }
  ```
  Creates the follow and a `new_follower` notification for the followed user
  (`reference_id` = follower's user id).
- Already following — `200`:
  ```json
  { "following": false }
  ```
  Removes the follow. No notification is sent.

Errors:

| Status | Condition |
|---|---|
| `400` | `user_id` missing/invalid, following yourself, target account not active, a block exists in either direction, a seller follows someone who is not a buyer or has no completed order with them, or a buyer tries to follow a seller who does not already follow them |
| `404` | `user_id` does not exist |
| `401` | Not authenticated |

### GET /api/follows/followers/

List users following the authenticated user, newest follow first.

Authentication: Required. Paginated (`?page`, `?page_size`).

Each result:
```json
{
  "id": 7,
  "name": "Ada Obi",
  "avatar": "http://localhost:8000/media/avatars/user_7/a.png",
  "is_buyer": true,
  "is_seller": false,
  "is_verified": true,
  "is_following": false
}
```

`is_following` is `true` when the authenticated user already follows that
person (always `true` on the following list).

### GET /api/follows/following/

List users the authenticated user follows, newest follow first.

Authentication: Required. Paginated, same payload as followers.

### GET /api/buyers/<pk>/followers/

List sellers following the buyer (`pk` = buyer's user id), newest follow first.
Used by the public buyer profile to show the seller-follower count and the
follow-back list.

Authentication: None. Paginated, same payload as followers plus:

```json
{ "is_following": false }
```

`is_following` is `true` when the authenticated viewer already follows that
seller (it is `false` for anonymous requests). The public buyer profile
(`GET /api/buyers/<pk>/profile/`) includes `follower_count` (sellers following
the buyer).

### GET /api/sellers/<pk>/followers/

List buyers following the seller (`pk` = seller's user id), newest follow
first. These are buyers who followed back after the seller followed them.

Authentication: None. Paginated, same payload as followers (including
`is_following` for the signed-in viewer).

The public seller profile (`GET /api/sellers/<pk>/profile/`) includes
`follower_count` (buyers following the seller).

### Feed flags

`GET /api/buyer-requests/`, `/api/buyer-requests/<pk>`, discovery endpoints and
`/api/demands/search/` include two booleans on each demand:

- `buyer_is_following` — the viewer already follows this buyer.
- `buyer_can_follow` — the viewer is a seller who may follow this buyer
  (already following, or has a completed order with the buyer). Always `false`
  for buyers and anonymous requests. Clients should hide the Follow action
  when this is `false`.

---

## Subscriptions

Subscription statuses: `active`, `expired`, `cancelled`.

### GET /api/plans/

List available subscription plans.

Authentication: None.

Response:
```json
{
  "count": 2,
  "results": [
    {
      "id": 1,
      "name": "Basic",
      "slug": "basic",
      "price": "9.99",
      "duration_days": 30,
      "description": "Basic seller plan",
      "features": { "offers_per_month": 10 },
      "created_at": "...",
      "updated_at": "..."
    }
  ]
}
```

### POST /api/subscriptions/

Subscribe the authenticated seller to a plan.

Authentication: Required.

Request:
```json
{
  "plan": 1,
  "start_date": "2026-06-25T00:00:00Z"
}
```

`end_date` is auto-computed from `plan.duration_days` + `start_date`.

### GET /api/subscriptions/

List the authenticated seller's subscriptions.

Authentication: Required.

Response:
```json
{
  "count": 1,
  "results": [
    {
      "id": 1,
      "seller": "seller@example.com",
      "plan": 1,
      "plan_detail": { "id": 1, "name": "Basic", ... },
      "start_date": "2026-06-25T00:00:00Z",
      "end_date": "2026-07-25T00:00:00Z",
      "status": "active",
      "created_at": "...",
      "updated_at": "..."
    }
  ]
}
```

---

## Disputes

Dispute statuses: `open`, `reviewing`, `resolved`, `rejected`.

Only one open or reviewing dispute can exist per order at a time. Both buyer and seller can raise a dispute. Only admins can update the status.

When a dispute is opened, the order's escrow is automatically set to `disputed`.

### POST /api/disputes/

Create a dispute.

Authentication: Required. Must be buyer or seller of the order.

Request:
```json
{
  "order": 1,
  "reason": "Item not as described",
  "description": "The product received does not match the listing details."
}
```

Validations:
- Order must not be completed or cancelled.
- No open/reviewing dispute may already exist for this order.

On creation: escrow status is set to `disputed` and the other party is notified.

### GET /api/disputes/

List disputes the authenticated user is involved in (as buyer, seller, or raiser).

Authentication: Required.

### GET /api/disputes/{id}/

Retrieve a dispute with full evidence list.

Authentication: Required. Must be a participant.

### PATCH /api/disputes/{id}/

Update dispute status.

Authentication: Required. Admin only.

Request:
```json
{
  "status": "resolved"
}
```

Allowed status transitions:
- `open` → `reviewing`
- `open` → `resolved`
- `open` → `rejected`
- `reviewing` → `resolved`
- `reviewing` → `rejected`

Escrow effects:
- `resolved`: escrow released to seller (net of $1.00 commission), order completed.
- `rejected`: escrow refunded to buyer, order cancelled.

### Admin dispute actions

Base: `/api/admin/disputes/`. Authentication: staff with the
`manage_disputes` permission (superusers pass).

| Endpoint | Method | Description |
|---|---|---|
| `/api/admin/disputes/` | GET | List disputes (`search`, `status`, `priority`) |
| `/api/admin/disputes/{id}/` | GET | Dispute detail |
| `/api/admin/disputes/analytics/` | GET | Status and priority counts |
| `/api/admin/disputes/{id}/release/` | POST | Release escrow to the seller |
| `/api/admin/disputes/{id}/refund/` | POST | Refund escrow to the buyer |
| `/api/admin/disputes/{id}/partial-refund/` | POST | Split escrow between buyer and seller |
| `/api/admin/disputes/{id}/escalate/` | POST | Move the dispute to senior review |

Every action requires a `note` of at least 10 characters. The action is
selected by the URL, so an `action` field in the body is optional.

Partial refund request:
```json
{
  "note": "Buyer received a partial refund after review.",
  "partial_refund_buyer": "40.00",
  "partial_refund_seller": "60.00"
}
```

`partial_refund_buyer + partial_refund_seller` must equal the escrow amount.
The buyer is credited the buyer amount; the seller is credited the seller
amount minus the platform commission. The escrow becomes `settled`, the
dispute becomes `resolved` with `resolution_type: split`, and the order
becomes `completed`.

Dispute financial actions (`release`, `refund`, `partial-refund`) require the
escrow to be `disputed` or `under_review`. Once the escrow is finalised
(`refunded`, `released`, `settled`, `cancelled`) those actions return
`400 {"detail": "Escrow status '...' does not allow this action."}`. The
admin dispute UI hides the action buttons in that state.

### Admin escrow actions

Base: `/api/admin/escrows/`. Authentication: staff with the `manage_escrows`
permission. Every action requires a `reason` of at least 10 characters.

| Endpoint | Method | Description |
|---|---|---|
| `/api/admin/escrows/{id}/release/` | POST | Release the escrow to the seller |
| `/api/admin/escrows/{id}/refund/` | POST | Refund the escrow to the buyer |
| `/api/admin/escrows/{id}/freeze/` | POST | Move the escrow to `under_review` |
| `/api/admin/escrows/{id}/cancel/` | POST | Cancel an unfunded escrow |
| `/api/admin/escrows/{id}/escalate/` | POST | Escalate a disputed escrow |

`refund` and `release` also resolve any `open` / `reviewing` dispute on the
same order (`full_refund` / `full_release`) so the dispute cannot be stranded
after the escrow is finalised.

Historical rows can be repaired with the idempotent management command:

```bash
python manage.py reconcile_disputes --dry-run
python manage.py reconcile_disputes
```

It resolves open/reviewing disputes whose escrow is already `refunded`,
`released`, `settled`, or `cancelled`.

### POST /api/disputes/{id}/evidence/

Upload evidence file.

Authentication: Required. The dispute raiser, the order's buyer, or the
order's seller. Maximum 5 files per user per dispute; uploads are rejected
once the dispute is resolved or rejected.

Files must be 2 MB or smaller. Allowed extensions: `.jpg`, `.jpeg`, `.png`,
`.webp`, `.gif`, `.heic`, `.pdf`, `.doc`, `.docx`, `.txt`. Anything else
returns `400` with an `Unsupported file type` message.

Request: `multipart/form-data` with `file` field and optional `description`.

Response (201) — `file` is a signed, expiring API URL (24 hours) because
evidence is private. `filename` is the original stored file name for display.

```json
{
  "id": 7,
  "dispute": 3,
  "submitted_by": "buyer@example.com",
  "file": "/api/dispute-evidence/7/download/?token=...",
  "filename": "receipt.png",
  "description": "Proof of damage",
  "created_at": "...",
  "updated_at": "..."
}
```

`GET /api/dispute-evidence/{id}/download/?token=...` serves the file. It needs
no Authorization header (browsers cannot attach one to `<img>`/`<a>`), so the
link itself is the credential. Invalid or expired links return `403`.
Evidence is never served from `/media/dispute_evidence/`.

### DELETE /api/dispute-evidence/{id}/

Delete an evidence file.

Authentication: Required. Only the user who uploaded the file. Deletion is
rejected once the dispute is resolved or rejected.

---

## Trust Scores

Trust scores are auto-calculated and read-only. The score updates automatically when orders are completed, cancelled, or disputes are opened.

Formula: `min(completed_orders × 5, 50) - disputes_count × 20 - cancellations_count × 10`, clamped 0–100.

### GET /api/trust-score/

Get the authenticated user's trust score.

Authentication: Required.

Response:
```json
{
  "user": 1,
  "score": "45.00",
  "completed_orders": 10,
  "disputes_count": 0,
  "cancellations_count": 1,
  "updated_at": "..."
}
```

Auto-creates a trust score record on first access.

### GET /api/trust-score/{user_id}/

Get any user's public trust score.

Authentication: Optional.

---

## Procurement Requests

Procurement requests allow businesses to post B2B purchasing needs. Statuses: `open`, `awarded`, `closed`, `cancelled`.

Offers on procurement requests use the same Offer model as buyer requests, linked via `procurement_request` instead of `buyer_request`.

### GET /api/procurement-requests/

List open procurement requests.

Authentication: Optional (read-only for public).

### POST /api/procurement-requests/

Create a procurement request.

Authentication: Required. Buyer accounts only (`403` otherwise).

Request:
```json
{
  "title": "Bulk office supplies",
  "description": "Need 500 units of A4 paper",
  "budget": "5000.00",
  "quantity": 500,
  "deadline": "2026-08-01T00:00:00Z"
}
```

### GET /api/procurement-requests/{id}/

Retrieve a procurement request. Owner sees all statuses; others see only open.

### PATCH /api/procurement-requests/{id}/

Update a procurement request. Owner only.

### DELETE /api/procurement-requests/{id}/

Delete a procurement request. Owner only.

### GET /api/procurement-requests/{id}/offers/

List offers for a procurement request.

Authentication: Required.
- Buyer (owner): sees all offers.
- Seller: sees only their own offer.

### POST /api/procurement-requests/{id}/offers/

Not available yet. Procurement requests have no award/order flow, so accepting
an offer would be impossible. The endpoint returns
`400 {"detail": "Procurement offers are not available yet. Submit offers on buyer requests instead."}`.
Use `/api/buyer-requests/{id}/offers/` to submit offers.

---

## Live Sessions

Live sessions allow sellers to broadcast to buyers in real time (streaming not yet implemented — just data layer).

Statuses: `scheduled`, `live`, `ended`.

### POST /api/live-sessions/

Create a live session.

Authentication: Required. Seller accounts only (`403` otherwise).

Request:
```json
{
  "title": "Product showcase - iPhone 15",
  "description": "Live demo of the latest iPhone features"
}
```

`status` defaults to `scheduled`.

### GET /api/live-sessions/

List live sessions.

Authentication: Optional.

Public users see `live` and `scheduled` sessions. Sellers see their own sessions regardless of status.

### GET /api/live-sessions/{id}/

Retrieve a live session.

Authentication: Optional.

Response:
```json
{
  "id": 1,
  "seller": "seller@example.com",
  "title": "Product showcase - iPhone 15",
  "description": "Live demo of the latest iPhone features",
  "status": "scheduled",
  "started_at": null,
  "ended_at": null,
  "created_at": "...",
  "updated_at": "..."
}
```

---

## Matching Engine

The matching engine recommends sellers for a published buyer demand, scores them with a deterministic weighted formula plus AI semantic similarity, and notifies them in progressive threshold waves. Matching pauses automatically when an offer arrives (negotiation) and resumes if all offers are withdrawn or rejected.

### Scoring model

Supplier recommendation score (0–100):

```
score = similarity_weight * AI_similarity
      + (1 - similarity_weight) * Σ (w_i / Σw_i) * factor_i
```

* `AI_similarity` – semantic similarity between the demand text and the seller profile (DeepSeek / sentence-transformers → TF-IDF → token fallback). AI never overrides eligibility or thresholds.
* `factor_i` – deterministic 0–100 components:

| Factor | Config weight | Description |
|---|---|---|
| Trust | `weight_trust` | Canonical trust score (reviews, disputes, cancellations, verification) |
| Feedback | `weight_feedback` | Average review rating normalized to 0–100 |
| Delivery | `weight_delivery` | On-time delivery rate |
| Response | `weight_response` | Conversation response rate |
| Subscription | `weight_subscription` | Active subscription tier |
| Category fit | `weight_category_fit` | Declared specialization > category history > none (100 / 60 / 0) |
| Location fit | `weight_location` | Demand location in seller's delivery coverage or business location (100 / 0) |
| Budget fit | `weight_budget` | Demand budget vs. seller's historical offers in the category (neutral 50 with no history; 100 at or under budget, 0 at 2× budget) |
| Completion | `weight_completion` | Successful order completion rate (neutral 50 with no history) |
| Workload | `weight_workload` | Fulfilment capacity headroom vs. `max_concurrent_orders` (100 = no declared cap) |

With the shipped defaults (`similarity_weight = 0.40`, five legacy factors at `0.12` each, all newer factors `0.00`) the formula is exactly the legacy even split — rankings do not change until an administrator raises the newer factor weights in the admin configuration endpoint.

### Eligibility rules (deterministic, never weight-tunable)

1. Active, verified sellers with offers or completed orders in the demand's category.
2. Not the buyer, not banned, not suspended/banned in the matching engine (whitelisted sellers exempt).
3. Not opted out of new-order matching (`SellerProfile.is_accepting_orders = false`).
4. Not capacity-saturated (active orders ≥ `SellerProfile.max_concurrent_orders` when set).

Rules 3–4 are re-checked when a pending notification wave is dispatched.

### Phase 9 — matching event notifications

Every notification reuses the platform's existing infrastructure: the in-app
notification centre (`Notification`), the user channel preferences, the email
templates, and the real push pipeline (Web Push device tokens via
`PushSubscription`). There is no separate notification centre.

**Seller opportunity message** (sent when a match wave targets the seller) contains:
demand title, category, quantity (where meaningful), delivery location, the
buyer budget **only when the existing demand-visibility rules permit it**
(published + moderation-approved), the match opportunity link
(`FRONTEND_URL/buyer-requests/{id}`), the expiration time (delivery deadline)
and the match score.

**Buyer message** (when sellers are matched): *"We have identified suppliers
who match your requirements. They have been notified and may submit offers."*

**Events implemented** (each delivered in-app + push + email per user/channel
preferences and the admin notification controls):

| Event | Trigger | Recipients |
|---|---|---|
| New matching opportunity (`new_match_found`) | Notification wave dispatch | Matched sellers |
| Suppliers matched (`sellers_matched`) | Matching pipeline found suppliers | Buyer |
| Opportunity expiring (`opportunity_expiring`) | Beat task every 3h, delivery deadline within 24h | Buyer + notified sellers |
| Matching wave expanded (`matching_wave_expanded`) | Threshold expansion task | Buyer |
| Offer received (`offer_received`) | An offer arrives | Buyer |
| Negotiation started (`negotiation_started`) | Matching pauses into NEGOTIATING | Notified sellers |
| Opportunity paused (`demand_paused`) | MATCHING → PAUSED | Buyer + notified sellers |
| Negotiation failed (`negotiation_failed`) | All offers withdrawn/rejected | Buyer + notified sellers |
| Matching resumed (`demand_resumed`) | NEGOTIATING → MATCHING or admin resume | Buyer + notified sellers |
| Offer accepted (`offer_accepted`) | Offer accepted (existing platform notification, now push-dispatched through the pipeline) | Seller (+ buyer flow) |
| Demand closed (`demand_closed`) | Demand cancelled or order completed | Buyer + notified sellers |
| Seller opportunity cancelled (`opportunity_cancelled_admin`) | Admin activates suspend/ban that excludes the seller from open matching | Affected seller |

**Reliability guarantees**

- **Background dispatch** — all event composition runs in Celery tasks
  (`dispatch_demand_event_task`, `notify_expiring_opportunities_task`,
  `notify_admin_restriction_task`; pull delivery runs in
  `marketplace.tasks.deliver_notification_push_task`).
- **Duplicate prevention** — `matching_engine.NotificationDispatch` stores one
  row per (event, recipient, demand, episode); a retried task short-circuits
  instead of re-sending. Recurring events (paused/resumed/failed → reopened)
  count episodes via `DemandStateLog` so distinct occurrences still notify.
- **Push delivery status** — every `Notification` records
  `push_dispatched_at` (atomic claim, so repeated/retried pushes are
  impossible), `push_status` (`sent` / `partial` / `failed` / `skipped`)
  and `push_detail` (e.g. `3/3 delivered; 1 invalid token(s) removed`).
- **Invalid device tokens** — HTTP 410/403 responses delete the
  subscription permanently.
- **Transient failures** — retried per device token with short backoff, and
  the delivery task itself retries infrastructural failures; retries can
  never duplicate a notification because of the atomic claim.
- **Consistency** — the notification centre, the seller dashboard and push
  delivery are all driven from the same `Notification` row created by the
  matching state machine, so they cannot disagree with matching state.

### Seller profile matching fields

Set via `PUT /api/auth/profile/seller/` (Seller profile): `location`, `delivery_coverage` (comma-separated areas served), `specializations` (category IDs), `max_concurrent_orders`, `is_accepting_orders`.

### Consumer endpoints

Base: `/api/matching/`. Authentication: buyer (owner of the demand).

| Endpoint | Method | Description |
|---|---|---|
| `/api/matching/start/` | POST | Start matching for a demand the buyer owns |
| `/api/matching/pause/` | POST | Pause matching for a demand |
| `/api/matching/resume/` | POST | Resume matching for a demand |
| `/api/matching/status/{demand_id}/` | GET | Current match state, threshold, cycles, wave summary, plus Phase 11 additive `history` (last 10 demand state events: `event`, `detail`, `created_at`) |
| `/api/matching/offers/{demand_id}/` | GET | Offers received for the demand |
| `/api/matching/state/{demand_id}/` | GET | Detailed demand-match-state record |

#### Seller-owned endpoints (Phase 11)

Base: `/api/matching/me/`. Authentication: authenticated seller, throttled.

| Endpoint | Method | Description |
|---|---|---|
| `/api/matching/me/trust-score/` | GET | The seller's own latest trust snapshot (`{"score": null}` when none yet). No scoring formulas are exposed |
| `/api/matching/me/notification-logs/` | GET | The seller's own match notification logs. Base `MatchNotificationLogSerializer` fields are preserved; Phase 11 additive fields on each row: `demand_title`, `demand_budget`, `buyer_name` (public display name), `offer_status` (from match offer tracking), `expires_at` + `expires_in_hours` (sent_at + configured `wave_interval_hours`; null for non-`sent` status), `response_window_hours` |
| `/api/matching/me/offer-tracking/` | GET | The seller's own offer tracking rows. Base `MatchOfferTrackingSerializer` fields are preserved; Phase 11 additive: `demand_title` |

### Admin endpoints

Base: `/api/admin/matching/`. Authentication: staff (`IsAdminUser`), throttled.

| Endpoint | Method | Description |
|---|---|---|
| `/api/admin/matching/settings/` | GET, PUT | Get / update scoring weights, wave, trust and notification controls (includes the ten `weight_*` factors) |
| `/api/admin/matching/rules/` | GET, POST | List / create per-metric scoring rules |
| `/api/admin/matching/rules/{id}/` | GET, PUT, PATCH, DELETE | Manage a rule |
| `/api/admin/matching/scores/` | GET | All score records (`rule_scores` includes per-factor components) |
| `/api/admin/matching/waves/` | GET, POST | Notification waves |
| `/api/admin/matching/wave-logs/` | GET | Per-seller wave delivery logs |
| `/api/admin/matching/trust/` | GET | Trust snapshots |
| `/api/admin/matching/trust/recalculate/` | POST | Recompute trust for all scored sellers |
| `/api/admin/matching/seller/trust/` | GET | Canonical per-seller trust scores |
| `/api/admin/matching/seller-status/` | GET, POST | Seller matching status (suspend / ban / whitelist) |

#### Admin matching control centre (Phase 10)

Same base and auth. Permissions are separated (superusers pass all):

- `view_matching_analytics` — read-only monitoring, inspection, audit logs.
- `configure_matching` — change configuration and use global controls.
- `override_matching` — sensitive overrides (restarts, thresholds,
  exclusions, trust edits, embedding regeneration, interventions).

| Endpoint | Method | Description |
|---|---|---|
| `/api/admin/matching/settings/` | GET, PATCH | Matching configuration. Server-side validation: enabled `weight_*` + `similarity_weight` must total 1.00 (100%); `threshold_min ≤ threshold_default`; `threshold_reduction` (fraction, 0.05 = 5pp) must fit the threshold gap; embedding model must be supported. Requires `configure_matching` |
| `/api/admin/matching/enable/{enable\|disable}/` | POST | Global matching switch. Requires `configure_matching`. Body: `{"reason": "..."}` |
| `/api/admin/matching/monitor/` | GET | Live monitoring snapshot: active demands, negotiation state, current wave/threshold, eligible sellers, notified sellers, offers, next scheduled wave, failed matching jobs (24h), notification failures. Requires any analytics permission |
| `/api/admin/matching/seller-inspection/` | GET | Per-seller aggregates: trust score, best/latest match score, availability, capacity, delivery coverage, opportunities received, response rate, successful transaction rate, exclusion reasons. Optional `?seller_id=` repeatable |
| `/api/admin/matching/demands/{id}/inspection/` | GET | Full demand inspection: original demand, extracted requirements, matching state, current threshold, history, participating sellers, offers, notifications, waves, admin exclusions, errors. Requires any analytics permission |
| `/api/admin/matching/demands/{id}/exclude-seller/` | POST | Hard per-demand seller exclusion. Body: `{"seller_id": 12, "reason": "required"}`. Requires `override_matching`. Logged |
| `/api/admin/matching/demands/{id}/reevaluate-eligibility/` | POST | Re-run the eligibility engine over the demand's scored sellers and return current exclusion reasons. Requires `override_matching`. Logged |
| `/api/admin/matching/demands/{id}/force-restart/` ⁄ `pause/` ⁄ `resume/` ⁄ `override-threshold/` | POST | Per-demand interventions. Require `override_matching`. Body may include `reason` |
| `/api/admin/matching/admin-action-logs/` | GET | Audit trail of every administrative matching action (admin identity, action, target, reason, timestamp). Optional `?action=` / `?target_type=` filters. Read-only |
| `/api/admin/matching/ai/config/` | GET | AI matching info: enabled flags, current embedding model, supported models, provider availability. Never includes provider secrets |
| `/api/admin/matching/ai/errors/` | GET | Recent embedding generation failures (max 100). Read-only |
| `/api/admin/matching/ai/regenerate/` | POST | Queue a safe embedding regeneration for all demands in `MATCHING`. Body: `{"reason": "required"}`. Requires `override_matching`. Logged |
| `/api/admin/matching/trust/recalculate/{seller_id?}/` | POST | Recompute trust snapshot(s). Requires `override_matching` |

---

## Discovery (Explore)

> Architecture, ranking formulas, configuration, testing and deployment for
> this section are explained in [`../DISCOVERY.md`](../DISCOVERY.md). Keep the
> two documents in sync when an endpoint or algorithm changes.

Explore is a read-only discovery surface over the existing buyer demands. It
never changes offer eligibility: the matching engine remains authoritative.
Only demands with `status=open`, `is_public=true` and
`moderation_status=approved` can appear in any section.

Discovery configuration lives in `DiscoveryConfig` (Django admin →
Discovery configuration, and the staff API below), separate from
`MatchingConfig`. Every ranking weight group, the recent/growth windows,
freshness half-lives, diversity, feature toggles, reel upload limits and
visibility rules are editable there. Stored weights are normalised at scoring
time and each group falls back to its defaults key by key, so an invalid or
partial stored value can never break a public endpoint. Ranked id orders are
cached briefly per surface (see "Performance and caching" below) and change
immediately when the config is saved.

Diversity protection lives in the same config so personalisation cannot
collapse into one interest:

| Field | Default | Meaning |
|---|---|---|
| `diversity_enabled` | `true` | Master switch for the soft cap and the `diverse` mix |
| `diversity_soft_cap` | `2` | Demands from one category allowed before the feed applies a penalty |
| `diversity_penalty` | `4.0` | Ranking points removed per demand beyond the soft cap |
| `diversity_exploration_ratio` | `0.5` | Share of `diverse` slots reserved for categories the user has not explored |

Discovery notifications are configured alongside them (Section 12):

| Field | Default | Meaning |
|---|---|---|
| `notifications_enabled` | `true` | Master switch for all discovery notifications |
| `notification_daily_cap` | `3` | Max discovery notifications per recipient per day |
| `notification_recipient_limit` | `50` | Max recipients fanned out per demand/story/reel |
| `notify_new_demand` | `true` | Notify followers when a buyer's demand goes live |
| `notify_new_story` | `true` | Notify for new live Stories |
| `notify_new_reel` | `true` | Notify for new live Reels |
| `notify_demand_activity` | `true` | View-milestone updates for demand owners |
| `notify_demand_updates` | `true` | Meaningful edits to live demands with offers |

Raw signal history is retained in bounded form (Section 17):

| Field | Default | Meaning |
|---|---|---|
| `interaction_retention_days` | `90` | Days of `DemandInteraction` rows kept (minimum 31) |
| `event_retention_days` | `90` | Days of `DiscoveryEvent` rows kept (minimum 31) |

A nightly beat task (`purge-discovery-history`, `04:45`, calls
`discovery.tasks.purge_discovery_history_task`) deletes over-limit rows in
batches of 2,000. The 31-day floor sits outside the 30-day window ranking
reads, so retention can never change a recommendation. Per-actor daily
deduplication already caps how fast either table can grow.

Changing any value changes the cache keys through the config timestamp, so the
next request uses the new configuration without waiting for a TTL.

### Performance and caching

Ranking caches **order, never objects**:

| Surface | Cached value | TTL |
|---|---|---|
| Feed (`for-you`, `following`, `nearby`) | ordered demand ids | 120 s |
| Explore `diverse` | ordered demand ids | 120 s |
| Explore `trending` | scored ids with metadata | 300 s |
| Stories | ordered story ids | 60 s |
| Reels | reel id + rank score | 60 s |

Every cache hit re-queries the live eligibility filters and hydrates only rows
that still pass them. A fulfilled, withdrawn, private or suspended demand (or
Story/Reel) therefore disappears immediately even while its id is still
cached — a cached recommendation can never keep a closed opportunity open.
Config edits change cache keys through `updated_at`, so a settings change
takes effect on the next request rather than after the TTL. Empty orders are
never cached, so a newly approved demand or a Story the viewer unhides appears
immediately instead of after the TTL.

Query shape:

- The Explore overview asks the database only for the rows it displays
  (`LIMIT 10` per section); the `diverse` score runs over a lightweight,
  capped pool before full cards are loaded.
- Demand cards use `select_related`/`prefetch_related` and a single
  `offer_count` annotation; Story and Reel counts are annotated or batched,
  never queried per card.
- Reels rank from one candidate query with eager demand/category loading, and
  interaction totals are aggregated per table for the whole page.
- Time-window columns have indexes (`user, created_at`, `created_at`), so
  trending, preference and retention queries stay selective.
- Page-number pagination is kept because clients need stable page links; it
  is safe because the cached id order is disjoint and stable between pages.
  Cursor pagination is not needed at this traffic profile and adds client
  complexity without a measured benefit.

### GET /api/discovery/feed/

Public, paginated (`page`, `page_size`), throttled at 120/minute. The single
role-aware demand feed used by the clients. `tab` selects the view:

| `tab` | Buyer experience | Seller experience |
|---|---|---|
| `for-you` (default) | interests, follows, nearby activity, freshness, demand activity | category fit, service area, delivery coverage, budget fit, specialisations, availability, freshness |
| `following` | demands from buyers the viewer follows (empty when none) | same |
| `nearby` | demands matching `?location=` or the viewer's own area | demands matching the seller's declared operating area |
| `latest` | chronological; optional `ordering=created_at` or `-offer_count` | same |

Filters: `?category=<id>`, `?location=<text>`, `?budget=low|mid|high`,
`?search=<text>` (title, description and tags).

Anonymous guests may send `?shuffle=<seed>` on `for-you` or `nearby`. The seed
must contain 8-64 letters, numbers, underscores or hyphens and should stay the
same for one visit so page-number pagination remains stable. This mode orders
the complete eligible public demand set deterministically, rather than only the
300 candidates used by ranked feeds. The shuffled id order is cached for two
minutes, live visibility and filters are rechecked, and only the requested page
of demand records is loaded. Signed-in viewers ignore `shuffle` and keep their
role-aware ranking; `latest` always ignores it and keeps its chronological or
explicitly requested sort.

Only `status=open`, `is_public=true` demands with
`moderation_status=approved` appear. The viewer's own demands and buyers in a
block relationship are excluded. Demands the viewer already offered on remain
visible; submission still enforces the seller's attempt limit and the current
round's capacity. Ranked
tabs cache their id order for two minutes, so page-number pagination stays
stable while the underlying data changes. The response adds `viewer_role`
(`buyer`, `seller` or `anonymous`), `tab`, `feed_enabled` and `ranking_mode`
(`ranked`, `chronological` or `shuffled`) to the standard pagination envelope. When
`feed_enabled` is off the endpoint returns `200` with
`count: 0`, empty `results` and `feed_enabled: false`; discovery endpoints stay
available and never error because of a configuration value. When
`ranking_enabled` is off (or the viewer is outside the configured rollout
share) `ranking_mode` is `chronological` and the tab keeps its filters but
returns the original newest-first order, so the pre-ranking behaviour stays
recoverable.

Role-aware ranking only orders what is already discoverable. It never calls
or changes matching eligibility: every demand opens the existing detail page
and offer workflow, where permissions and eligibility still decide whether an
offer may be submitted. A new buyer with no affinity yet receives a neutral
freshness/activity ordering rather than invented personalisation.

`viewer_role` is capability-based: an account with both buyer and seller
capabilities is ranked as a seller (business fit). Its buyer surfaces (own
demands, follows, offer comparison) are unaffected by that precedence.

### GET /api/discovery/status/

Public, unauthenticated, and deliberately minimal. Clients use it to hide or
safely disable a surface without calling the staff-only settings endpoint.
Only booleans and the caller's own resolved feed mode are returned — ranking
weights, visibility limits, moderation settings, rollout shares and every
other administrative value stay on `/api/admin/discovery/settings/`.

```json
{
  "feed_enabled": true,
  "ranking_enabled": true,
  "ranking_mode": "ranked",
  "explore_enabled": true,
  "stories_enabled": true,
  "reels_enabled": true,
  "behavioural_personalisation_enabled": true,
  "trending_demands_enabled": true
}
```

`ranking_mode` is `ranked` or `chronological` for the calling viewer, so a
client cannot infer another viewer's rollout bucket. Endpoints keep their own
permission checks regardless of this payload; the flags are informational and
never grant access.

### GET /api/discovery/explore/

Public. Returns the Explore landing page in one request. Optional
`?location=Ikeja` (falls back to the signed-in seller's profile location).
Each demand section holds up to 10 serialized demands using the standard
buyer-request payload. `enabled` mirrors `explore_enabled`; when `false` every
section, location and category list is empty.

```json
{
  "enabled": true,
  "sections": {"trending": "Trending Demands", "near-you": "Demands Near You", "...": "..."},
  "location": "Lagos",
  "locations": [{"name": "Lagos, NG", "count": 12}],
  "categories": [{"id": 3, "name": "Electronics", "slug": "electronics", "parent": null, "count": 8}],
  "trending": [], "near_you": [], "recommended": [], "recent": [], "diverse": []
}
```

### GET /api/discovery/explore/{section}/

Public, paginated (`page`, `page_size`), throttled at 120/minute. `section` is
one of `trending`, `near-you`, `recommended`, `recent`, `diverse`. Optional
`?category=<id>` filters every section to one category. `near-you` also takes
`?location=`; without a location it returns an empty page. With
`explore_enabled` off every section returns an empty page.

- `trending` — RecentEngagement × 0.25 + UniqueInterest × 0.20 +
  OfferActivity × 0.20 + EngagementGrowth × 0.20 + Freshness × 0.15.
  Components are normalised 0–100; offers are shown as activity only and never
  imply fulfilment. Demands need engagement inside the recent window.
- `recommended` — role-aware: buyers get interest/follow/location/freshness
  ordering; sellers get category, service-area, delivery, budget,
  specialisation and availability fit. Excludes the viewer's own demands but
  keeps demands they already offered on visible. Clients lead sellers with this
  section and label it as business-fit opportunities; it inherits the feed's
  rule that ranking never grants offer eligibility.
- `recent` — chronological, newest first.
- `diverse` — deliberate exploration, never random. Eligible demands are
  scored on interest (0.30), trending (0.25), freshness (0.20) and location
  (0.25), then interleaved across categories: the relevance order is merged
  with a group drawn from categories the user has not explored recently at
  `diversity_exploration_ratio`. With `diversity_enabled` off it falls back to
  newest-first. The feed keeps the same protection as a soft cap instead of
  interleaving.

### GET /api/discovery/categories/

Public. Active categories with a count of currently discoverable demands.

### GET /api/discovery/locations/

Public. Up to 20 existing demand locations, busiest first, for the location
selector.

### POST /api/discovery/interactions/

Public, throttled at 120/minute. Records one meaningful interaction per
actor/kind/demand/day. Storefronts call this for saves, shares and enquiries;
detail views and offers are recorded server-side automatically.

```json
{"demand": 42, "kind": "save"}
```

`kind` must be one of `detail_view`, `save`, `share`, `enquiry` (`offer` is
server-only). `save`, `share` and `enquiry` imply a signed-in user and return
`401` anonymously so a caller cannot manufacture market signals it never
performed; `detail_view` stays public. Response: `{"recorded": true}`; repeats
and the demand owner's own interactions return `{"recorded": false}`.

### POST /api/discovery/events/

Public, throttled at 120/minute. Records the signals the server cannot observe
itself: a demand card becoming visible (impression), Story impressions and
completions, Reel impressions and replays. Everything else is already recorded
by its own module — detail views, saves, shares and enquiries
(`DemandInteraction`), offers, follows, Story views, Reel views/saves/shares —
and is **not** accepted here, so one behaviour never creates two event records.

```json
{
  "events": [
    {"event": "demand_impression", "object": "demand", "id": 42, "surface": "diverse"},
    {"event": "reel_replay", "object": "reel", "id": 7}
  ]
}
```

A single event object is also accepted. Up to 50 events per request.

`demand_impression` accepts an optional `surface`: `feed`, `explore`, `diverse`
or `search`. Unrecognised values are ignored rather than rejected; the
impression is still recorded without a surface. The surface is part of the
daily dedupe key, so the same demand seen on two surfaces counts once per
surface — that is what makes the diversity report's comparison possible.

| `event` | Required `object` | Accepted when |
|---------|-------------------|---------------|
| `demand_impression` | `demand` | demand is publicly discoverable and not the actor's own |
| `story_impression`, `story_completion` | `story` | signed in; Story is live (approved, not deleted, not expired) and not the actor's |
| `reel_impression`, `reel_replay` | `reel` | signed in; Reel is visible and its demand still active, and not the actor's |

Anonymous Story and Reel events are dropped (the response still returns `200`
with them uncounted) because those surfaces require authentication anyway and
their own view/share records are authoritative. Anonymous `demand_impression`
is still accepted: Explore and public search are guest-accessible.

Response: `{"recorded": <n>}`. Each event is deduplicated per actor per day
(hash of event, object, actor, local date and — for impressions — surface), so
refreshes and repeated renders cannot inflate engagement. Anonymous actors are
keyed by a hash of
client address and user agent — the raw address is never stored. Sending only what the client
actually rendered keeps impressions distinct from views: a card in a feed is an
impression, opening the demand is a detail view.

`category_selection` and `search` events are recorded server-side from
`/api/discovery/explore/{section}/?category=` and `/api/demands/search/?q=`
respectively, once per actor per day; clients must not send them.

### GET /api/discovery/analytics/

Staff only (`is_staff`). Read-only comparison of demands discovered through the
`diverse` surface against every other surface, over the last
`?days=<1..365>` (default 30). A non-integer or out-of-range `days` returns
400.

```json
{
  "window_days": 30,
  "since": "2026-10-22T09:00:00+00:00",
  "diverse": {
    "impressions": 120,
    "demands": 40,
    "engaged_demands": 18,
    "engagement_rate": 45.0,
    "interactions": {"detail_view": 12, "save": 3, "share": 1, "enquiry": 2},
    "offers": 6,
    "offer_rate": 15.0,
    "completed_orders": 2,
    "completion_rate": 5.0
  },
  "other": {"...": "same shape"},
  "comparison": {
    "engagement_rate_delta": 8.0,
    "offer_rate_delta": -2.0,
    "completion_rate_delta": 1.0
  }
}
```

A demand impressed through `diverse` is counted there; everything else is the
baseline. Engagement uses meaningful interactions only (detail views, saves,
shares, enquiries) and all rates are percentages of the group's demands. Offers
and completed orders are attributed to the demands each group exposed inside the
window. Deltas are `null` when the baseline group is empty. This is an
attribution view — the two groups are not randomised — so treat the deltas as
a signal about whether exploration pays off, not proof of causation. Nothing
private is read: the report uses only event metadata, interactions, offers and
order status.

This endpoint is the diversity comparator only. The consolidated discovery
performance report (Feed/Explore impressions, Story and Reel views, saves and
shares, demand-to-offer conversion, offer acceptance, completed orders, and
category/location breakdowns) is served by
`GET /api/admin/discovery/analytics/`.

### Personalisation

Category affinity drives `recommended` and `diverse` ordering and blends into
Reels relevance. It is learned from:

- demands the user posted (weight 2.0),
- detail views, saves, shares, enquiries (per-kind weights, as trending),
- offers the user sent (3.0),
- discovery events: category selection 2.0, search 1.5, Story completion 1.5,
  Reel replay 1.0, Story/Reel impressions 0.2/0.3, demand impressions 0.2.

Every signal is time-decayed with a 14-day half-life and only the last 30 days
count, so recent behaviour outweighs old behaviour and no single action
permanently classifies a user. Follows add a bounded ranking hint to a followed
buyer's demands (10 points in buyer ranking, 5 in seller ranking); they never
enter the affinity itself. The matching engine is unaffected.

### GET /api/discovery/preferences/

Authenticated. Returns what the learner currently believes, for a settings
screen:

```json
{
  "personalisation_enabled": true,
  "reset_at": null,
  "window_days": 30,
  "half_life_days": 14,
  "interests": [{"category_id": 3, "name": "Electronics", "score": 6.4}],
  "signals": {
    "detail_views": 4, "saves": 1, "offers": 0,
    "category_selections": 2, "searches": 3
  }
}
```

`interests` holds up to five decayed category scores. With personalisation
disabled, `interests` is empty and Explore/Reels use neutral ordering; stored
activity is kept until an explicit reset.

### PATCH /api/discovery/preferences/

Authenticated. `{"personalisation_enabled": false}` turns learning off (or back
on) and returns the same shape as `GET`.

### POST /api/discovery/preferences/reset/

Authenticated, throttled at 120/minute. Deletes the signed-in user's
`DemandInteraction` rows and `DiscoveryEvent` rows, sets `reset_at`, and
returns the summary. Follows, offers, orders and every marketplace fact are
kept — only recommendation inputs are cleared, and the window start moves to
the reset time so earlier rows cannot leak back in.

### Administrative discovery controls (Section 13)

Staff-only REST endpoints under `/api/admin/discovery/`. They reuse the staff
permission system, the immutable audit log and the existing Story/Reel
moderation models. Nothing here changes matching eligibility, offer permissions
or the matching engine's calculations.

| Endpoint | Method | Permission | Purpose |
|---|---|---|---|
| `/api/admin/discovery/settings/` | GET, PATCH | `manage_discovery` | Read or update all discovery configuration |
| `/api/admin/discovery/analytics/` | GET | `view_reports` | Discovery performance report (`?days=1..365`, default 30) |
| `/api/admin/discovery/ranking/comparison/` | GET | `view_reports` | Read-only old-vs-new Feed order comparison (`?tab=for-you\|following\|nearby\|latest`, `?limit=1..100`, optional `?category=<id>&budget=low\|mid\|high`) |
| `/api/admin/discovery/moderation/reports/` | GET | `moderate_content` | Reported Stories/Reels (`?content=all\|story\|reel`, `?status=pending\|reviewed\|actioned`; newest 200) |
| `/api/admin/discovery/moderation/reports/{content}/{id}/` | POST | `moderate_content` | Review one report |
| `/api/admin/discovery/moderation/content/{content}/{id}/` | POST | `moderate_content` | Suspend, restore or remove a Story/Reel |
| `/api/admin/discovery/moderation/unavailable/` | GET | `moderate_content` | Promoted content whose linked demand is no longer a current opportunity (newest 100 per type) |
| `/api/admin/discovery/moderation/suspicious-engagement/` | GET | `moderate_content` | Flag-only engagement review signals (`?days=1..365`) |

#### GET / PATCH /api/admin/discovery/settings/

`GET` returns every `DiscoveryConfig` field plus `story_expiry_hours` (read
from the existing `PlatformSetting`). Weight groups are returned normalised to
1.0 so the UI shows the effective values:

```json
{
  "feed_enabled": true,
  "explore_enabled": true,
  "stories_enabled": true,
  "reels_enabled": true,
  "ranking_enabled": true,
  "ranking_rollout_percent": 100,
  "behavioural_personalisation_enabled": true,
  "trending_demands_enabled": true,
  "feed_buyer_weights": {"interest": 0.30, "freshness": 0.18, "engagement": 0.15, "location": 0.12, "balance": 0.10, "relationship": 0.10},
  "explore_weights": {"interest": 0.3, "trending": 0.25, "freshness": 0.2, "location": 0.25},
  "story_weights": {"followed": 0.35, "recency": 0.3, "relevance": 0.2, "location": 0.15},
  "reel_weights": {"relevance": 0.25, "watch_time": 0.15, "completion": 0.15, "share_rate": 0.15, "save_rate": 0.1, "freshness": 0.1, "demand_activity": 0.1},
  "recent_window_hours": 48,
  "growth_window_hours": 168,
  "freshness_half_life_hours": 24,
  "story_expiry_hours": 24,
  "reel_max_upload_mb": 50,
  "reel_max_duration_seconds": 60,
  "reel_allowed_video_formats": ["mp4", "webm", "mov"],
  "visibility_min_budget": 0,
  "visibility_max_demand_age_days": 0,
  "interaction_retention_days": 90,
  "event_retention_days": 90,
  "updated_at": "2026-11-21T09:00:00Z"
}
```

`PATCH` accepts any subset of those fields (except `updated_at`). Validation:

- Unknown fields are rejected with `400`.
- Every weight group must include **all** of its factors; each value must be a
  finite number ≥ 0 and the group total must be > 0. Valid groups are
  normalised to sum to 1.0 (rounded to 6 decimals). The five trending weights
  are normalised the same way when any of them is supplied.
- `reel_allowed_video_formats` must be a non-empty subset of
  `mp4`, `webm`, `mov` (duplicates removed).
- `story_expiry_hours` must be between 1 and 168; it is written to the existing
  `PlatformSetting`, not duplicated.
- `ranking_rollout_percent` must be a whole number from 0 to 100. `0` serves
  the original newest-first order to every viewer and `100` serves ranked order
  to every viewer; intermediate values are bucketed deterministically per
  viewer so a viewer's Feed does not flip between requests.
- Windows, caps, limits and visibility rules must be whole numbers ≥ 0.
- `interaction_retention_days` and `event_retention_days` must be ≥ 31 (the
  ranking window is 30 days).

Changes are written only when values differ, and one audit record
(`discovery_settings_updated`, group `staff`) records the diff. A `PATCH` with
no recognised changes returns the current settings. Invalid stored JSON is
never fatal: public ranking merges stored values over defaults per key and
normalises at use time.

Feature flags follow one rule: disabling a surface hides it in the clients and
makes its endpoints return an empty or permission-denied result according to
that endpoint's own contract. Feed and matching keep working, and no rows are
deleted — switching a flag back on restores the same data on the next request.

| Flag | Effect when `false` |
|---|---|
| `feed_enabled` | `/api/discovery/feed/` returns `200` with `feed_enabled: false` and no results |
| `ranking_enabled` | Feed stays available but uses the original newest-first order (`ranking_mode: chronological`) |
| `ranking_rollout_percent` | Not a flag; controls what share of viewers receive ranked order while ranking is enabled |
| `explore_enabled` | `/api/discovery/explore/` returns `enabled: false` with empty sections; section endpoints return empty pages |
| `stories_enabled` | Story feed returns `enabled: false` and no rows; detail, view, reaction, hide, report and media requests are refused (`403`, media `404`); creating a Story is denied. The creator's `mine` history and delete stay available |
| `reels_enabled` | Reel feed reports `enabled: false` and serves no rows; detail, interaction and media requests are refused (`403`, media `404`); creating a Reel is denied. The creator's `mine` history and delete stay available |
| `behavioural_personalisation_enabled` | Ranking ignores stored interaction history and uses neutral ordering; stored activity is retained |
| `trending_demands_enabled` | Trending sections return an empty list; the underlying interaction history is retained and reconstructed when re-enabled |

These flags are global configuration, not per-user grants. Staff permissions
still decide who may change them, and no flag exposes or widens access to
private buyer information or demands.

#### GET /api/admin/discovery/ranking/comparison/

Staff-only, read-only, and permissioned by `view_reports`. Returns the same
live candidates for one Feed tab twice — in the original newest-first order
(`legacy`) and through the current ranking configuration (`ranked`) — so an
administrator can review the effect of ranking before raising the rollout
share. The endpoint writes nothing, caches nothing, and is never served to
ordinary buyers or sellers. It never changes matching eligibility or creates
offers; it only orders demands that are already discoverable.

Query parameters: `tab` (`for-you`, default; `following`, `nearby` or
`latest`), `limit` (1–100, default 25), optional `category` (id) and `budget`
(`low`, `mid` or `high`). Invalid values return `400`.

```json
{
  "viewer_role": "anonymous",
  "tab": "for-you",
  "served_mode": "ranked",
  "ranking_enabled": true,
  "rollout_percent": 100,
  "candidate_count": 12,
  "limit": 10,
  "metrics": {
    "shared": 10,
    "overlap_at_10": 0.7,
    "overlap_at_25": 0.7,
    "rank_changed": 4
  },
  "legacy": [{"id": 42, "title": "Office chairs"}],
  "ranked": [{"id": 42, "title": "Office chairs"}]
}
```

`served_mode` is the mode this staff viewer would receive in the real Feed, and
`metrics` is descriptive only — overlap and rank changes are not a quality
judgement and carry no causal claim about orders.

#### GET /api/admin/discovery/analytics/

Returns performance for every discovery surface over the window:
`active_buyer_demands`, `impressions` (`total`, `by_surface`, `feed`,
`explore`, `search`), `demand_detail_views`, `explore_engagement`,
`story_views`, `reel_views`, `saves`, `shares`, `demand_to_offer`
(`demands_impressed`, `demands_with_offers`, `conversion_rate`, `offers`),
`offer_acceptance`, `completed_orders` (`on_impressed_demands`,
`impression_before_completion`), `by_category` and `by_location`. Group rows
carry `demands`, `impressions`, `interactions`, `offers`, `engagement_rate`,
`offer_rate` and `completed_orders`, limited to the top 15 groups by
impressions.

Every conversion and completion block carries an `attribution` note. The
report is correlational: an impression, offer and completed order on the same
demand inside the window is not proof that discovery caused the order.

#### Moderation

`POST /api/admin/discovery/moderation/reports/{story|reel}/{id}/` body:
`{"action": "dismiss" | "remove", "note": "optional ≤ 500 chars"}`.
`dismiss` marks the report `reviewed`; `remove` marks it `actioned` and sets
the Story/Reel `moderation_status=suspended` (media stays stored for review and
appeals). Both stamp `reviewed_by`, `reviewed_at` and `resolution_note`. A
dismiss on an already-reviewed report returns `400`.

`POST /api/admin/discovery/moderation/content/{story|reel}/{id}/` body:
`{"action": "suspend" | "restore" | "remove", "note": "optional"}`.
`remove` also soft-deletes the row (`is_deleted=true`, `deleted_at` set).
Both endpoints write a moderation audit record.

Suspicious engagement is flag-only: Reels with ≥ 20 views are flagged for
`views_without_completion` (< 5% completed), `views_without_watch_time`
(< 1 000 ms average) or `high_views_no_interactions`; Stories with ≥ 50 views
and no reactions get `high_views_no_reactions`. Flags are review signals, not
proof of manipulation.

---

## Demand Stories

Stories are temporary **buyer-demand updates**, not seller advertising:

- Only accounts with buyer permissions can create a Story.
- Every Story references an existing `BuyerRequest` owned by its creator. No
  second demand record is ever created; the Story is an overlay on the demand.
- Sellers (and any authenticated user) may view Stories and use the linked
  demand normally. There is no seller Story type.
- Expiry is enforced by the backend on every read; clients never decide whether
  a Story is live.

Active Stories (visible to anyone but the creator):

| Condition | Requirement |
|-----------|-------------|
| Story | `is_deleted=false`, `moderation_status=approved`, `expires_at > now` |
| Creator | `is_buyer=true`, `account_status=active` |
| Linked demand | owned by the creator, `is_public=true`, `moderation_status=approved` |
| Viewer | has not blocked / been blocked by the creator |

The creator's own Stories stay in their feed until they expire (deleted and
expired-beyond-history Stories do not). Once expired, a Story disappears from
every feed and from other viewers, but the creator can still read their own
approved Story through `GET /api/stories/{id}/` and `GET /api/stories/mine/`
as history.

### Expiry

`story_expiry_hours` (platform setting, default `24`, clamped to `1–168`) is
seeded by `manage.py seed_settings` and editable via
`GET/PUT /api/admin/settings/`. Creation stamps `expires_at`; every queryset
filters `expires_at > now`, so no client timer or scheduled job is required for
correctness.

Housekeeping is optional: Celery beat runs `stories.tasks.purge_expired_stories_task`
every 6 hours (`:15`) and deletes Stories expired for more than 30 days plus
their media. Without Celery, run `manage.py purge_stories --days 30`. Neither
path affects Story visibility — expiry is already lazy.

### Ranking

The feed prioritises, in order: followed buyers (0.35), recency with a 6-hour
half-life (0.30), demand-category relevance from the viewer's affinity (0.20)
and matching demand location (0.15). Users with no affinity history drop
relevance and renormalise the rest. Both the weights and the half-life are
configurable in `DiscoveryConfig` (`story_weights`,
`story_freshness_half_life_hours`). Own Stories sort first.
Viewed, hidden, expired and blocked-creator Stories are excluded server-side,
so already-viewed Stories are not repeated.

### GET /api/stories/

Authenticated, paginated (`page`, `page_size`). Returns the ranked feed plus
`expiry_hours` and `enabled` (mirrors `stories_enabled`). When `enabled` is
false the feed returns `200` with an empty page; creation returns `403`.

```json
{
  "count": 2,
  "next": null,
  "previous": null,
  "enabled": true,
  "expiry_hours": 24,
  "results": [{
    "id": 7,
    "creator": {"id": 3, "name": "Ada Obi"},
    "creator_id": 3,
    "creator_name": "Ada Obi",
    "creator_avatar": null,
    "creator_is_following": true,
    "body": "I have updated my budget.",
    "media": [{"id": 4, "media_type": "image", "url": "http://.../api/stories/media/4/?token=..."}],
    "demand": {
      "id": 42, "title": "Used office chairs", "status": "open",
      "status_display": "Open", "is_open": true,
      "is_available_for_offers": true, "action_label": "View demand",
      "location": "Lagos", "category_name": "Office Furniture"
    },
    "created_at": "2026-11-20T10:00:00Z",
    "updated_at": "2026-11-20T10:00:00Z",
    "expires_at": "2026-11-21T10:00:00Z",
    "view_count": 12,
    "reaction_count": 3,
    "my_reaction": null,
    "is_viewed": false,
    "is_hidden": false,
    "is_mine": false,
    "is_expired": false,
    "moderation_status": "approved"
  }]
}
```

`is_viewed` / `is_hidden` reflect the requesting viewer. `creator_is_following`
is only meaningful for sellers (buyer follow rules still apply).

### POST /api/stories/

Buyer-only, throttled at 20/hour. Accepts JSON or `multipart/form-data`.
`demand` (or `demand_id`) must be one of the caller's approved demands
(`404` otherwise). Body text is optional when media is present.

| Field | Rules |
|-------|-------|
| `demand` | Required; own `BuyerRequest`, `moderation_status=approved` |
| `body` | Optional, ≤ 500 characters |
| `media` (or `media[]`, `file`) | Up to 4 files; JPEG/PNG/WebP/GIF ≤ 8 MB, MP4/WebM/MOV ≤ 25 MB |

Sellers receive `403`, as does anyone while `stories_enabled` is off
("Stories are temporarily unavailable."). Returns the serialized Story with
`201`.

### GET /api/stories/mine/

The caller's own 100 most recent Stories, including expired ones, with
`expiry_hours`. Used for history only; expired Stories are not active.

### GET /api/stories/{id}/

Returns one Story the viewer is allowed to see (`404` otherwise).

### DELETE /api/stories/{id}/

Soft-deletes the Story for the owner (or staff) and returns `204`.

### GET /api/stories/media/{media_id}/

Serves Story media from a signed, expiring link (`?token=` on the URLs returned
by the serializers). Tokens are bound to the media id and the serializing
viewer and last 24 hours. No authentication header is needed — media elements
cannot send one — but the link is only issued for a viewer who could already
see the Story, and the live visibility rules are re-checked on every request:
deleted, expired, suspended, hidden or otherwise unavailable Stories return
`404`, and a tampered or expired token returns `403`. Files under
`/media/stories/` are not served directly.

> **Deployment:** if a reverse proxy, CDN or object store serves `/media/`
> before Django, it must exclude `stories/` and `reels/` (together with
> `message_attachments/` and `dispute_evidence/`). The Django media view
> already refuses those prefixes, but a proxy that bypasses Django would
> defeat it.

### POST /api/stories/{id}/view/

Records one view per viewer (the creator's own views are not recorded) and
returns `{"viewed": true, "view_count": n}`. Throttled at 240/hour.

### POST / DELETE /api/stories/{id}/react/

`{"reaction": "like"}` where `reaction` is `like`, `interested` or
`celebrate`; omitting it defaults to `like`. Re-reacting updates the existing
reaction, `DELETE` removes it. Reactions on your own Story return `400`.
Response: `{"my_reaction": ..., "reaction_count": n}`. Throttled at 240/hour.

### POST / DELETE /api/stories/{id}/hide/

Hides the Story for the caller (`201` on first hide, `200` afterwards), which
also removes it from future feeds. `DELETE` unhides. Hiding your own Story
returns `400`. Throttled at 240/hour.

### POST /api/stories/{id}/report/

Throttled at 10/hour.

```json
{"reason": "spam", "details": "Repeated advertising."}
```

`reason` is required and must be `spam`, `misleading`, `harassment`,
`inappropriate` or `other`; `details` is optional (≤ 500 characters). Duplicate
reports by the same user return `400`; reporting your own Story returns `400`.
Returns `201` with `{id, reason, details, status, created_at}`.

### Story-to-demand status

The Story never claims a demand is active when it is not. The serializer
derives the linked-demand presentation from its live status:

| Demand status | `action_label` | `is_open` | `is_available_for_offers` |
|---------------|----------------|-----------|---------------------------|
| `open` | View demand | true | true |
| `matched` | Demand matched | false | false |
| `accepted` | Demand accepted | false | false |
| `completed` | Demand fulfilled | false | false |
| `cancelled` | Demand withdrawn | false | false |

Web and mobile viewers disable the demand action whenever `is_open` is false and
show "no longer accepting offers", so fulfilled, withdrawn or unavailable
demands are never promoted as active. Engagement (offers, messaging) continues
to go through the existing demand/offer flow and permissions — Stories add no
new contact path, and replies are not part of this phase.

Web renders the Story tray on All Demands; mobile renders it on the dashboard.

---

## Reels

Buyer Reels are short videos explaining one of the creator's own approved
`BuyerRequest`s. Seller Reels are standalone showcase videos with a caption and
video; they do not represent a buyer demand or create a product listing.

- Buyers can post linked-demand Reels without a Reel posting fee.
- Sellers pay ₦200 from their active wallet for each showcase Reel. It is
  visible to buyers for 24 hours; sellers continue to see buyer Reels about
  active demands in their feed.
- Buyers see seller showcases and eligible buyer Reels; sellers see eligible
  buyer Reels. A creator's own Reels are available under `mine`.
- Commenting on buyer Reels requires one ₦200 wallet purchase that grants
  commenting access across buyer Reels for 24 hours. Commenting on seller
  showcases, liking, saving and sharing are free.
- Buyer Reel demand data remains the sole source of truth for budget, quantity,
  specifications, location, status, offers and the transaction workflow.

### Media handling

Reels reuse the project's existing media infrastructure (`MEDIA_ROOT` /
`FileSystemStorage`) and the per-record upload layout:

```text
reels/<reel id>/<video file>
reels/<reel id>/poster_<image file>
```

Only the file path is stored in the database; video bytes never live in a
database column.

| Concern | Current behaviour |
|---------|-------------------|
| Formats | MP4, WebM, MOV (`video/mp4`, `video/webm`, `video/quicktime`) |
| Maximum size | 50 MB per video |
| Maximum duration | 60 seconds |
| Upload validation | Content type, extension **and** file signature (MP4/MOV `ftyp`, WebM/MKV EBML header) checked server-side |
| Duration | Read from the MP4/MOV `moov/mvhd` or WebM `Segment/Info` header and enforced at 1–60 s. An unreadable header falls back to the creator-reported `duration_ms`, which must also be 1–60 s |
| Poster / thumbnail | Optional JPEG/PNG/WebP ≤ 2 MB, signature-checked, generated by the uploader and attached via `POST /api/reels/{id}/thumbnail/` |
| Compression / transcoding | **Not performed.** The platform has no ffmpeg/Pillow-video pipeline, so the client is responsible for uploading a web-friendly H.264/AAC MP4 |
| Streaming | Signed, expiring URLs (`GET /api/reels/media/{id}/{video|thumbnail}/?token=...`); clients should request byte ranges and preload only the active/next Reel |
| Content moderation | `moderation_status` (`approved` / `suspended` / `rejected`) plus the Reel report queue in admin |

Duration probing reads only the container headers — enough to reject an
over-long or mislabelled upload without an ffmpeg worker. Transcoding and
server-side thumbnail extraction remain out of scope; the client uploads a
web-friendly MP4 and its poster. No external media service is introduced.

### Visibility and exclusions

A Reel can appear in discovery only when **all** of the following hold:

| Condition | Requirement |
|-----------|-------------|
| Reel | `is_deleted=false`, `moderation_status=approved` |
| Creator | Buyer Reel: `is_buyer=true`; seller showcase: `is_seller=true`; both active |
| Linked demand | Buyer Reel: owned by creator, open, public and approved; seller showcase: no linked demand and `expires_at` is in the future |
| Viewer | has not blocked / been blocked by the creator; is not the creator |

Reels whose demand is fulfilled, withdrawn (cancelled), matched/accepted, not
public, awaiting moderation, hidden or removed never appear in the feed. The
buyer creators keep historical access to their own approved Reels through
`GET /api/reels/mine/` and `GET /api/reels/{id}/`, where the linked demand is
shown with its real status and the demand action is disabled when it is no
longer open. Seller showcases leave buyer feeds after 24 hours. Seller-only
accounts can view buyer Reels only.

### Ranking

`ReelScore` follows Section 8.4. Every component is normalised to 0–100 before
weighting. Defaults are shown below; `DiscoveryConfig.reel_weights` and
`reel_freshness_half_life_hours` override them and are normalised at scoring
time:

| Signal | Weight | Source |
|--------|--------|--------|
| Relevance | 0.25 | Viewing user's category affinity (existing discovery profile) blended 50/50 with a matching demand location |
| WatchTime | 0.15 | Average reported `watched_ms` ÷ `duration_ms`; opens without playback count as ~0 |
| CompletionRate | 0.15 | Completed views ÷ views |
| ShareRate | 0.15 | Shares ÷ views, normalised against the best candidate in the batch |
| SaveRate | 0.10 | Saves ÷ views, normalised against the best candidate in the batch |
| Freshness | 0.10 | Exponential decay with a 72-hour half-life |
| DemandActivity | 0.10 | Recent offers (×2, 14-day window) + recorded demand interactions (7-day window), normalised against the best candidate |

Watching is recorded explicitly: `POST /api/reels/{id}/view/` accepts the actual
`watched_ms` and `completed` flag reported by the player. Values only grow, are
capped at the video duration, and the creator's own playback is ignored.

### GET /api/reels/

Authenticated, paginated (`page`, `page_size`). Returns the ranked feed plus
upload limits, legacy seller-post metadata (`seller_post_fee`,
`seller_reel_duration_hours`), and comment-pass pricing (`comment_access_fee`,
`comment_access_hours`). Seller posting remains disabled and returns `403`.
When `enabled` is false the feed returns `200` with an empty page; creation
returns `403`.

```json
{
  "count": 1,
  "next": null,
  "previous": null,
  "enabled": true,
  "max_duration_ms": 60000,
  "max_video_bytes": 52428800,
  "allowed_video_formats": ["mp4", "webm", "mov"],
  "results": [{
    "id": 9,
    "creator": {"id": 3, "name": "Ada Obi"},
    "creator_id": 3,
    "creator_name": "Ada Obi",
    "creator_avatar": null,
    "creator_is_following": true,
    "creator_is_seller": false,
    "caption": "This is the generator capacity I need.",
    "video_url": "http://.../api/reels/media/9/video/?token=...",
    "thumbnail_url": "http://.../api/reels/media/9/thumbnail/?token=...",
    "duration_ms": 24000,
    "demand": {
      "id": 42, "title": "100kVA diesel generator", "status": "open",
      "status_display": "Open", "is_open": true,
      "is_available_for_offers": true, "action_label": "View demand",
      "location": "Lagos", "category_name": "Industrial Supplies"
    },
    "view_count": 40,
    "like_count": 6,
    "save_count": 3,
    "share_count": 2,
    "comment_count": 3,
    "my_like": false,
    "my_save": false,
    "is_mine": false,
    "rank_score": 57.31,
    "expires_at": null,
    "created_at": "2026-11-20T09:00:00Z",
    "updated_at": "2026-11-20T09:00:00Z",
    "moderation_status": "approved"
  }]
}
```

### POST /api/reels/

Buyer accounts may create Reels; seller accounts receive `403` and can only
view buyer Reels. Requests are throttled at 10/hour.
`multipart/form-data`.

| Field | Rules |
|-------|-------|
| `demand` (or `demand_id`) | Required; must be the buyer's own approved `BuyerRequest` |
| `video` (or `file`) | Required; one of the configured `reel_allowed_video_formats` (default MP4/WebM/MOV), ≤ `reel_max_upload_mb` (default 50 MB) |
| `duration_ms` | Required; integer 1 000–`reel_max_duration_seconds`×1000 (default 60 000) |
| `caption` | Optional, ≤ 300 characters |

Buyer Reels expire according to the configured Reel duration. Posting fees do
not apply to buyers. Anyone receives `403` while `reels_enabled` is off
("Reels are temporarily unavailable."). Returns the serialized Reel with
`201`.

### POST /api/reels/{id}/thumbnail/

Owner-only. `multipart/form-data` with `thumbnail` (or `image` / `file`):
JPEG/PNG/WebP ≤ 2 MB. Replaces the stored poster and returns the serialized
Reel. Throttled at 240/hour.

### GET /api/reels/mine/

The buyer's own 100 most recent Reels, including Reels whose demand is no
longer open, with `count` and `results`. Seller-only accounts receive `403`.

### GET / DELETE /api/reels/{id}/

`GET` returns one Reel the viewer may see (`404` otherwise; buyers can view
their own approved Reels). Seller-only accounts cannot access seller Reels.
`DELETE` soft-deletes it for the owner (or staff) and returns `204`.

### GET /api/reels/media/{id}/{kind}/

`kind` is `video` or `thumbnail`. Serves the file from a signed, expiring link
(`?token=` on `video_url` / `thumbnail_url`). Tokens are bound to the Reel id,
the kind and the serializing viewer and last 24 hours, so `<video>` can load
them without an Authorization header. Visibility is re-checked on every
request: deleted, suspended, blocked, expired-demand, expired seller showcase
or otherwise invisible Reels return `404`, and a tampered or expired token
returns `403`. Files under
`/media/reels/` are not served directly.

> **Deployment:** a proxy/CDN serving `/media/` must exclude `reels/` (and
> `stories/`) as described under the Story media endpoint.

### POST /api/reels/{id}/view/

```json
{"watched_ms": 18500, "completed": false}
```

Records playback progress for the viewer (the creator's own playback is not
recorded). `watched_ms` is capped at the Reel duration and never decreases;
`completed` only turns on. A first report under 1000 ms is not a view and
returns
`{"recorded": false, "reason": "too_short", "view_count": 41}`, which stops
generated zero-length plays from inflating WatchTime, CompletionRate and the
displayed view count. Once the same viewer has a real view, later reports
still update progress. Returns
`{"recorded": true, "view_count": 41, "watched_ms": 18500, "completed": false}`.
Throttled at 240/hour.

### POST / DELETE /api/reels/{id}/like/

Likes (`{"liked": true, "like_count": n}`) or removes the like for the caller.
Liking your own Reel returns `400`. Throttled at 240/hour.

### POST / DELETE /api/reels/{id}/save/

Saves or unsaves the Reel for the caller. Response:
`{"saved": true, "save_count": n}`. Throttled at 240/hour.

### POST /api/reels/{id}/share/

Records at most one share per viewer per day (the creator's own shares are
ignored) and returns `{"recorded": true, "share_count": n}`. Repeating the tap
returns `recorded: false` with the unchanged count, so the 0.15 ShareRate signal
cannot be inflated by a loop. Throttled at 240/hour.

### GET /api/reels/comment-access/

Returns the caller's buyer-Reel comment pass, fee (`200.00`), duration
(`24` hours) and wallet balance. An active pass has `has_access: true` and
`expires_at`; otherwise `has_access` is false.

### POST /api/reels/comment-access/

Buys or reuses one 24-hour pass to comment on any buyer Reel. Charges ₦200
from the user's active wallet and credits the configured platform wallet;
repeat purchases during an active window are not charged again. Insufficient
funds return `402`; a missing platform wallet returns `503`.

### GET /api/reels/{id}/comments/

Returns the Reel's comment count and up to 100 most recent comments. The caller
must be able to view the Reel.

### POST /api/reels/{id}/comments/

```json
{"content": "Can you share the size details?"}
```

Creates a comment (1–1000 non-whitespace characters). Commenting on a buyer
Reel requires an active 24-hour pass; otherwise the API returns `402` with
`code: "reel_comment_access_required"`. Comments on seller showcases are free.
Returns the created comment and updated `comment_count` with `201`.

### POST /api/reels/{id}/report/

Throttled at 10/hour.

```json
{"reason": "spam", "details": "Repeated advertising."}
```

`reason` is required and must be `spam`, `misleading`, `harassment`,
`inappropriate` or `other`; `details` is optional (≤ 500 characters). Duplicate
reports by the same user return `400`; reporting your own Reel returns `400`.
Returns `201` with `{id, reason, details, status, created_at}`.

### Client playback behaviour

Web (`/reels`) and mobile (`/reels` route, opened from the drawer and dashboard)
render a vertical, snapping video feed with a LinkedIn-inspired action rail for
like, comment, save and share. Only the active Reel plays; at most the nearest
neighbour is mounted for preloading, and items further away fall back to their
poster image or a placeholder. Playback is muted by default, tap toggles
play/pause, and leaving an item sends its accumulated `watched_ms` (completion
is reported at ≥ 90% progress). The creator sees the same interactions minus
like/report on their own Reel, plus a delete action in their history.

---

## CORS

Cross-Origin Resource Sharing is enabled during development:
- All origins allowed (`CORS_ALLOW_ALL_ORIGINS = True`).
- Credentials permitted.
- For production, restrict `CORS_ALLOWED_ORIGINS` to your frontend domain.
