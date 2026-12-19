# bAboja Voice and Video Calling — Phase 0 Audit

## Summary

The backend already provides authenticated REST APIs for conversations and calls; browser calling is present in the current workspace. The mobile app supports marketplace chat and wallet/contact-fee flows, but does not contain native voice/video calling. Django Channels/WebSockets are not configured, so the current chat and call experiences use HTTP polling.

The ₦500 contact fee is not a separate Paystack checkout. Paystack funds a user's wallet; the contact-access endpoint then debits that wallet and records access. Calling should continue to reuse that access and must not introduce a separate call payment.

This phase was read-only with respect to implementation code. This report is the only file created.

## Existing architecture

- **Backend:** Django REST Framework project in [`backend/_reverse_ecommerce/settings.py`](./backend/_reverse_ecommerce/settings.py). Installed local apps include `common`, `accounts`, `marketplace`, `transactions`, `messaging`, `subscriptions`, `disputes`, `trust`, `procurement`, `live`, `platform_settings`, `apps.matching_engine`, `discovery`, `stories`, and `reels`; third-party apps include DRF, SimpleJWT, CORS headers, and Django filters. DRF uses JWT authentication through the account-status-aware authentication class. The custom user model has buyer/seller role flags and active/suspended/banned status. Protected endpoints specify authentication and role checks.
- **Realtime:** The ASGI entrypoint in [`backend/_reverse_ecommerce/asgi.py`](./backend/_reverse_ecommerce/asgi.py) is Django's plain ASGI application. Channels and a WebSocket routing layer are not configured. Chat and call updates use REST polling.
- **Web app:** Vite/React with React Router; API requests use the shared service in [`frontend/src/services/api.js`](./frontend/src/services/api.js).
- **Mobile app:** Expo/React Native with Expo Router. It calls the same Django REST API; API base URL configuration is in [`mobile/src/services/api/baseConfig.js`](./mobile/src/services/api/baseConfig.js).
- **Marketplace relationship:** A `Conversation` associates a buyer, seller, and buyer request. Offers also associate sellers with buyer requests. Calls are tied to an active conversation, preserving the existing marketplace relationship rather than creating a separate contact relationship.
- **Database/deployment:** The backend reads a `DATABASE_URL` with a local SQLite fallback and can use `REDIS_URL` for shared cache/Celery services. Django settings and [`backend/.env.example`](./backend/.env.example) describe environment-based integrations, including Paystack and Redis/Celery. Celery Beat schedules existing jobs. No root-level deployment manifest was identified during this audit. Actual secret-bearing environment files were not opened.
- **Dashboards/admin:** Web and Expo Router provide separate marketplace user surfaces, including chat, wallet, and notifications. Admin REST settings are in `platform_settings`; reads are limited to staff with wallet-management permission and updates require a superuser. The calling enable/disable flag follows this existing settings pattern.

## Existing ₦500 contact-fee and payment flow

1. A user funds their wallet through `POST /api/wallet/deposit/` in [`backend/transactions/views.py`](./backend/transactions/views.py). The backend initializes Paystack and records a pending deposit transaction tied to the user's wallet, including the Paystack reference.
2. Payment completion is confirmed through the callback, authenticated verification endpoint, or signed webhook. The backend verifies with Paystack; the webhook also checks Paystack's signature. A conditional pending-to-completed transition inside a database transaction prevents duplicate wallet credits. The authenticated verification path binds a stored reference to its owner and checks the Paystack customer email when recovering an unrecorded reference.
3. Contact access is then purchased from the wallet through the contact-access endpoints. [`backend/transactions/utils.py`](./backend/transactions/utils.py) performs the wallet debit and platform credit atomically and creates the access/ledger record. There is no separate Paystack charge for the contact fee.
4. Seller access is stored in `SellerContactAccess` with its paid time, expiry, and amount. Buyer access is derived from completed contact-fee debit transactions and their expiry, with `BuyerContactAccessGrant` for no-charge grants. These records are account-wide, not scoped to one conversation or buyer request.
5. Seller and buyer fee/duration settings are separately configurable; both default to **₦500 for 3 days**. Expiry is checked against the stored timestamp. Web prompts users to confirm payment and offers wallet funding when needed. Mobile uses a confirmation/banner flow, but its insufficient-funds experience is less complete than web's wallet-funding route.
6. Sending messages and initiating/answering calls require current contact access; conversation and message history remain readable after expiry. This lets the UI show a renewal prompt without hiding existing chats. The authorization is enforced by backend endpoints, not just by UI.

Relevant implementation: [`backend/transactions/models.py`](./backend/transactions/models.py), [`backend/transactions/views.py`](./backend/transactions/views.py), [`backend/transactions/utils.py`](./backend/transactions/utils.py), [`frontend/src/components/ContactFeeGate/`](./frontend/src/components/ContactFeeGate/), and [`mobile/src/utils/contactAccess.js`](./mobile/src/utils/contactAccess.js).

## Notifications

Notifications are persisted in the marketplace `Notification` model, with user preferences and push-subscription support. The backend dispatches push work through its existing signal/Celery flow; the web app has notification routes and Web Push support.

The Celery Beat schedule runs `notify_contact_expiry_task` daily at 08:00. That task sends seller expiry/expired notices; it does not send the equivalent buyer expiry notices. The web notification route maps `incoming_call` to chat. The mobile route mapper in [`mobile/src/utils/notifications.js`](./mobile/src/utils/notifications.js) does not currently map `incoming_call`, and native call notification handling is absent.

## Calling integration points and database changes

The current workspace already contains:

- Call session and signaling models/migration in [`backend/messaging/models.py`](./backend/messaging/models.py) and [`backend/messaging/migrations/0010_callsession_callsignal_and_more.py`](./backend/messaging/migrations/0010_callsession_callsignal_and_more.py).
- Authenticated REST call endpoints in [`backend/messaging/call_views.py`](./backend/messaging/call_views.py), tied to active conversations and existing contact-access checks.
- An `incoming_call` notification type, a staff-controlled `calling_enabled` setting, and browser UI in [`frontend/src/pages/ChatApp/CallPanel.jsx`](./frontend/src/pages/ChatApp/CallPanel.jsx).

These call paths reuse existing wallet/contact access and do not add a call charge. The associated call/settings/notification migrations already exist in the workspace. **No additional database tables or payment records are needed just to add mobile calling**, provided the mobile client uses these same call APIs and the existing conversation/access model.

## Mobile gap and compatibility risks

- The Expo app has no native WebRTC package, call screen, incoming-call alert, or mobile route for `incoming_call`. Its current camera/microphone permission text is for recording Story/Reel media, not calls. Native calling will require a compatible native WebRTC implementation, explicit call permissions, and development/production native builds; it is not just a web UI port.
- No production TURN service credentials are present in the environment template. WebRTC may work on a local network and still fail across restrictive networks without a deployed TURN relay. Production calls also require HTTPS and correctly configured origins.
- REST polling is simpler to integrate with the current architecture but adds signaling delay and request load. Introducing WebSockets would be a separate infrastructure change, not something already available in this project.
- Buyer and seller access are represented differently in the database. Any extension must preserve the existing checks and settings rather than creating a new call-specific billing/access system.
- Native mobile push/call notification behavior and buyer contact-expiry reminders are not currently equivalent to the web experience.

## Recommended implementation sequence (after approval)

1. Extend the existing conversation/call APIs and access rules rather than adding payment or contact-access models.
2. Add native WebRTC support to the Expo app, configure microphone/camera permissions and native builds, then implement outgoing/incoming call screens and lifecycle states.
3. Map incoming-call notifications to the correct mobile chat/call route and provide a foreground notification strategy.
4. Keep wallet/contact-fee prompts consistent on web and mobile, including a clear path to fund an insufficient wallet.
5. Configure and verify production HTTPS/TURN and required Celery/Redis services; test calls between real browser and Android/iOS devices, including restricted networks and expired contact access.
6. Roll out behind the existing admin calling setting and retain the existing wallet/payment flow unchanged.

## Key files

- Backend/auth/settings: [`backend/_reverse_ecommerce/settings.py`](./backend/_reverse_ecommerce/settings.py), [`backend/accounts/models.py`](./backend/accounts/models.py)
- Wallet/contact access: [`backend/transactions/views.py`](./backend/transactions/views.py), [`backend/transactions/utils.py`](./backend/transactions/utils.py), [`backend/transactions/models.py`](./backend/transactions/models.py)
- Conversations/calls: [`backend/messaging/models.py`](./backend/messaging/models.py), [`backend/messaging/views.py`](./backend/messaging/views.py), [`backend/messaging/call_views.py`](./backend/messaging/call_views.py)
- Expiry notifications: [`backend/apps/matching_engine/tasks.py`](./backend/apps/matching_engine/tasks.py)
- Web calling: [`frontend/src/pages/ChatApp/CallPanel.jsx`](./frontend/src/pages/ChatApp/CallPanel.jsx)
- Mobile chat/contact access: [`mobile/src/app/chat/`](./mobile/src/app/chat/), [`mobile/src/utils/contactAccess.js`](./mobile/src/utils/contactAccess.js)
