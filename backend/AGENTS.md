# AGENTS.md

# Reverse E-Commerce Platform API

## Project Overview

This project is a production-grade Reverse E-Commerce REST API built with:

* Python
* Django
* Django REST Framework (DRF)
* PostgreSQL (preferred)
* SQLite (development only)
* JWT Authentication (Simple JWT)

The platform enables buyers to post purchase requests and allows sellers to compete to fulfill those requests. The system includes buyer demand matching, seller offers, escrow payments, wallets, transactions, subscriptions, messaging, notifications, trust scoring, disputes, social features, procurement requests, and live commerce support.

The business requirements are advanced, but the codebase should remain clean, readable, and easy to maintain.

---

# Core Philosophy

Build sophisticated features using simple and maintainable code.

Avoid unnecessary complexity.

Prefer readability over cleverness.

Use Django and DRF built-in functionality whenever possible.

Write code that another developer can understand quickly.

---

# Before Making Changes

Always inspect the existing codebase before implementing anything.

Review:

* Models
* Serializers
* Views
* URLs
* Services
* Signals
* Documentation

Before creating anything new:

* Check whether it already exists.
* Reuse existing components.
* Avoid duplicate models.
* Avoid duplicate endpoints.
* Avoid duplicate business logic.

Follow the existing project structure.

---

# Database Rules

## Money Fields

Never use:

```python
FloatField
```

Always use:

```python
DecimalField
```

Examples:

```python
budget = models.DecimalField(max_digits=12, decimal_places=2)
price = models.DecimalField(max_digits=12, decimal_places=2)
amount = models.DecimalField(max_digits=12, decimal_places=2)
balance = models.DecimalField(max_digits=12, decimal_places=2)
```

All prices, wallet balances, commissions, fees, escrow amounts, subscriptions, and transaction values must use DecimalField.

---

## Relationships

Use proper ForeignKey relationships.

Always define meaningful related_name values.

Example:

```python
buyer = models.ForeignKey(
    User,
    on_delete=models.CASCADE,
    related_name="buyer_requests"
)
```

Avoid generic related names.

---

## Timestamps

Add timestamps whenever useful.

Preferred fields:

```python
created_at = models.DateTimeField(auto_now_add=True)
updated_at = models.DateTimeField(auto_now=True)
```

Core transactional models should include timestamps.

---

# Suggested Core Models

Examples include:

* User
* Category
* BuyerRequest
* BuyerRequestImage
* Offer
* OfferAttachment
* Order
* Escrow
* Wallet
* WalletTransaction
* SubscriptionPlan
* SellerSubscription
* Notification
* Conversation
* Message
* SellerProfile
* BuyerProfile
* Follow
* TrustScore
* Dispute
* DisputeEvidence
* ProcurementRequest
* LiveSession

Do not create duplicate models that solve the same problem.

---

# Category Rules

Suggested fields:

```python
name
slug
description
created_at
```

Requirements:

* slug must be unique
* slug should be indexed

---

# Authentication

Use JWT authentication.

Preferred package:

```text
djangorestframework-simplejwt
```

Examples:

* Register
* Login
* Refresh Token
* Logout

Protect authenticated endpoints appropriately.

Avoid custom authentication systems unless required.

---

# API Design

Use clear RESTful URLs.

Examples:

```text
/api/auth/
/api/categories/
/api/buyer-requests/
/api/offers/
/api/orders/
/api/wallet/
/api/transactions/
/api/subscriptions/
/api/disputes/
/api/messages/
/api/notifications/
/api/follows/
/api/live-sessions/
```

Use meaningful endpoint names.

Keep URL patterns predictable.

---

# Views

Preferred order:

1. Function-Based Views for simple endpoints.
2. Generic DRF Views when useful.
3. ViewSets only when they improve consistency.

Avoid unnecessary abstraction layers.

Avoid large view functions.

Move reusable business logic into services when it becomes substantial.

---

# Serializers

Keep serializers explicit.

Prefer:

```python
class OfferSerializer(serializers.ModelSerializer):
```

Over highly dynamic serializer logic.

Avoid excessive nesting.

Expose only required fields.

Use meaningful serializer names.

Examples:

* CategorySerializer
* BuyerRequestSerializer
* OfferSerializer
* WalletSerializer
* OrderSerializer
* DisputeSerializer

---

# Permissions

Use DRF built-in permissions whenever possible.

Examples:

```python
AllowAny
IsAuthenticated
IsAdminUser
```

Avoid complex custom permissions unless business requirements demand them.

Keep authorization rules easy to follow.

---

# Notifications

The platform supports event-driven notifications.

Examples:

* New buyer request
* New offer
* Offer accepted
* Escrow funded
* Order completed
* New follower
* Live session started
* Subscription expiring

Notification logic should be reusable and centralized.

---

# Wallet & Escrow Rules

Wallet balances must never become negative.

All wallet movements must create transaction records.

Escrow funds must remain locked until:

* Buyer confirms delivery
* Automatic release condition is met
* Dispute resolution is completed

All monetary operations should be atomic.

Use database transactions where appropriate.

---

# Trust Score Rules

Trust scores may be calculated using:

* Completed orders
* Disputes
* Cancellation rates
* Response speed
* Verification status

Store scores in a structured and maintainable way.

Avoid embedding trust calculations inside views.

---

# Messaging System

Support:

* Conversations
* Messages
* Attachments

Keep message retrieval efficient.

Do not expose private user information unnecessarily.

---

# Dispute System

Support:

* Dispute creation
* Evidence uploads
* Admin review
* Resolution tracking

Dispute data must remain auditable.

Avoid deleting dispute records.

---

# Documentation

Every API endpoint must be documented.

Documentation file:

```text
api_docs.md
```

Each endpoint must include:

* Endpoint URL
* Method
* Description
* Authentication
* Request Example
* Response Example
* Validation Rules

Whenever an endpoint changes:

Update api_docs.md.

Discovery architecture, Feed/Explore/Story/Reel ranking, configuration, testing
and deployment are documented in [`../DISCOVERY.md`](../DISCOVERY.md). Update it
when a ranking formula, weight group, feature flag or discovery lifecycle
changes.

Documentation is part of the task.

---

# Code Style

Use:

* Meaningful variable names
* Prefer simple function based view unless the project already uses another style consistently
* Clear serializer definitions
* Readable queries
* Consistent naming
* Use clear url patterns

Avoid:

* Overly clever code
* Deep nesting
* Unnecessary abstractions
* Premature optimization

Favor maintainability.

---

# Performance

Use:

```python
select_related()
prefetch_related()
```

When appropriate.

Optimize obvious N+1 queries.

Do not optimize prematurely.

Measure first.

---

# Migrations

Before creating migrations:

* Review existing models.
* Confirm changes are necessary.
* Avoid duplicate fields.

Keep migrations clean and focused.

---

# Media Storage

All file fields use the `upload_to` callables in `common/uploads.py`, which
store each file under the record that owns it:

```text
avatars/user_<id>/<file>
buyer_requests/<request id>/<file>
offer_attachments/<offer id>/<file>
dispute_evidence/<dispute id>/<file>
message_attachments/<conversation id>/<file>
```

Never use a flat `upload_to="folder/"` string for new file fields. Add a
callable next to the existing ones instead. Run
`python manage.py organize_media` after changing the layout; it moves existing
files, updates the stored paths, and quarantines unreferenced files in
`<folder>/_orphans/`.

---

# Goal

Build a scalable Reverse E-Commerce platform that supports buyer demand discovery, seller competition, escrow-protected transactions, subscriptions, messaging, trust scoring, notifications, procurement requests, and marketplace growth while maintaining a clean, readable, and maintainable Django REST Framework codebase.
