# AGENTS.md

## React Frontend — Reverse Ecommerce Marketplace (Backend-Aligned)

---

## 1. Mission

Build a production-ready React frontend that strictly consumes and reflects a Django REST Framework Reverse Ecommerce API.

This frontend must accurately represent:

- Buyer Request System
- Seller Offer System
- Escrow Wallet Flow
- Messaging System
- Trust Score System
- Dispute System
- Notifications System
- Seller Subscriptions
- Social Follow System

The UI must mirror backend entities exactly.

---

## 2. Backend Contract Awareness (CRITICAL)

The frontend is tightly coupled to these backend resources:

### Core API Entities

- User
- BuyerRequest
- Offer
- Order
- Escrow
- Wallet
- WalletTransaction
- Message / Conversation
- Notification
- Dispute
- Follow
- SellerProfile
- BuyerProfile
- Category
- SubscriptionPlan

---

## 3. Core Marketplace Flow (MUST MATCH BACKEND)

Buyer Flow:

1. Create BuyerRequest
2. View Offers (Offer[])
3. Compare Offers
4. Accept Offer → creates Order
5. Fund Escrow (Wallet → Escrow)
6. Track Order
7. Confirm Delivery
8. Release Escrow

Seller Flow:

1. View BuyerRequests feed
2. Submit Offer
3. Track Offer status
4. Fulfill Order
5. Receive Escrow payout

---

## 4. API Integration Rules

### Required Structure

All API calls must go through:
