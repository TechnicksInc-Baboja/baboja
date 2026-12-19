# BabOja Mobile (Expo / React Native)

React Native mobile app for the BabOja reverse e-commerce platform. Built with
[Expo](https://docs.expo.dev/) (SDK 58) and [Expo Router](https://docs.expo.dev/router/introduction/)
using **JavaScript + JSX** (no TypeScript app source).

> **Status: connected to the Django REST backend.** Sign-in, marketplace
> discovery, buyer requests, seller offers, offer acceptance, the full order
> and escrow lifecycle, conversations/chat (messages + attachments),
> seller-initiated voice/video calls with buyer callbacks and call history,
> notifications, wallet funding/withdrawal, disputes (open a dispute,
> upload/delete evidence, read status), profile avatars, request photos and
> offer attachments now use the live API documented in `backend/api_docs.md`.
>
> The order screen drives the escrow state machine from the API's own responses:
> verify → fund → lock → ship → deliver → release → seller-confirm. Actions are
> gated by role and current state, and a success notice is only shown after the
> backend returned the updated order. An insufficient wallet balance is shown
> from the backend's structured shortfall payload, with a link to the wallet.
>
> Still **not implemented**: dispute resolution (admin-only) and password
> reset. Carrier/tracking fields are not exposed by the order serializer, so
> the UI omits them.
>
> Wallet deposits open the Paystack checkout in an auth session and return to
> the app through a deep link, then are confirmed through
> `POST /wallet/verify/`; withdrawals call `POST /wallet/withdraw/`. See
> **Wallet funding and withdrawals**.

## Requirements

- Node.js 24+ (current dev machine uses Node 24.19)
- npm 11+
- A phone with [Expo Go](https://expo.dev/go) for non-calling features, or an
  Android emulator / iOS simulator
- The Django backend running on the same network (see **API configuration**)
- For Google sign-in on a device: a development build (Android Studio / Android
  SDK, or Xcode) — Expo Go cannot complete Google sign-in

## Install

```bash
npm install
```

Dependencies are already declared in `package.json` (including
`expo-linear-gradient` and `expo-secure-store`).

## Start the app

```bash
npm run start
```

This runs `expo start` and prints a QR code plus keyboard shortcuts. Then:

- Press `a` to open on an Android emulator/device
- Press `i` to open on an iOS simulator
- Press `w` to open in a web browser
- Scan the QR code with Expo Go to run non-calling features on a physical
  device. Native calls and Google sign-in need a custom development build.

Platform shortcuts:

```bash
npm run android   # expo start --android
npm run ios       # expo start --ios
npm run web       # expo start --web
```

For a previously installed custom development build, start Metro in development
client mode with `npm run start:dev-client`.

## API configuration

The base URL is resolved in `src/services/api/baseConfig.js` in this order:

1. `EXPO_PUBLIC_API_BASE_URL` — explicit override, always wins.
2. The Expo dev-server host (`Constants.expoConfig.hostUri`), using port `8000`.
   This lets a physical phone on the same Wi-Fi reach the development machine.
3. `http://localhost:8000/api` — Android emulator / web preview fallback.

For a physical device, copy `.env.example` to `.env.local` and set the
machine's LAN address:

```bash
EXPO_PUBLIC_API_BASE_URL=http://192.168.1.114:8000/api
```

`.env*.local` is gitignored, so machine-specific addresses stay local. Restart
`expo start` after changing it.

Start Django so it listens on the network:

```bash
# backend/
python manage.py runserver 0.0.0.0:8000
```

The backend appends `*` to `ALLOWED_HOSTS` when `DEBUG` is on, so LAN requests
from Expo Go are accepted in development. Production hosts must still be listed
explicitly.

### Google sign-in configuration

`src/services/googleAuth.js` holds the public Google OAuth client IDs used by
`login` / `register`. The web client defaults to the website's client (the same
public ID that ships in the web bundle), because the implicit token flow needs
no client secret.

```bash
EXPO_PUBLIC_GOOGLE_CLIENT_ID=...          # web client (defaults to the website's)
EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID=...      # native iOS client
EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID=...  # native Android client
EXPO_PUBLIC_GOOGLE_REDIRECT_URI=...       # exact redirect URI registered on that client
```

Google validates both the client **type** and the redirect URI, so the two
platforms need different setup:

- **Web** works with the default web client once the page origin (e.g.
  `http://localhost:8081` for `npm run web`) is an authorised JavaScript
  origin. `expo-auth-session` opens a popup and returns `#access_token=…`.
- **Native** needs a **development build** plus an OAuth client of the matching
  type — a web client cannot be used from an app. Set a stable
  `ios.bundleIdentifier` / `android.package` first (the first
  `npx expo run:*` prompts for one), because the OAuth clients are registered
  against those identifiers:
  - **iOS:** create an iOS OAuth client for that bundle ID and set
    `EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID`.
  - **Android:** create an Android OAuth client with the package name and
    signing SHA-1 and set `EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID`.
  - The redirect URI is derived from the platform client ID as
    `com.googleusercontent.apps.<id>:/oauthredirect`. Override it with
    `EXPO_PUBLIC_GOOGLE_REDIRECT_URI` if the client is registered differently.
  - `app.config.js` adds each configured client's reversed ID
    (`com.googleusercontent.apps.<id>`) to `expo.scheme` automatically, so the
    OS hands the redirect back to the app and no manual `app.json` edit is
    needed. Restart `expo start` after changing the client IDs so the config is
    re-evaluated. For EAS builds put the IDs in `eas.json`
    (`build.<profile>.env`) or EAS environment variables — `.env.local` is
    gitignored and is not uploaded.
  - Build with `npx expo run:android` / `npx expo run:ios` (or an EAS
    development build) — Expo Go is not enough.
- **Expo Go cannot complete Google sign-in** because the redirect would return
  to Expo Go's own `host.exp.Exponent` scheme, which cannot be registered on
  your OAuth client. `useGoogleSignIn` detects Expo Go through
  `Constants.appOwnership === 'expo'` and shows that message instead of opening
  a browser that would end on Google's `redirect_uri_mismatch` page. (Note:
  `executionEnvironment === 'storeClient'` and `expoGoConfig != null` are **not**
  Expo Go indicators — both are also truthy inside development builds.) The
  same message appears when a native build has no platform client ID
  configured.

Native Google sign-in has **not** been verified in this environment (no device
or emulator available); the web flow has.

### Voice and video calls

Calling uses `react-native-webrtc` for media and the authenticated Django
Channels WebSocket only for signaling. The existing contact-access payment
remains the only payment flow; one valid payment by either participant covers
the relationship. Buyers see callback controls only after the seller has
initiated a call in that conversation. Mobile call controls, incoming-call
alerts while the app is foregrounded, and call history are available from the
conversation screen.

`react-native-webrtc` and `react-native-incall-manager` require native code and
are **not available in Expo Go**. Build and install a development client after
installing dependencies:

```bash
npx expo run:android
npx expo run:ios
```

The WebRTC config plugin adds the camera and microphone permission strings and
Android permissions. The app asks the operating system for microphone access
for voice calls and camera access for video calls when the user starts or
answers a call. During a call, mobile controls mute/unmute the microphone,
toggle the camera, switch between front and rear cameras when supported, route
audio to the speaker or earpiece, show call duration and connection state, and
attempt an ICE restart if the media connection drops. Device permissions and
camera availability are reported in the call panel.

WebRTC signaling/media requires a reachable HTTPS/WSS API origin in production
and configured STUN/TURN servers on the backend. Set `CALL_TURN_URLS` and the
server-only `CALL_TURN_SHARED_SECRET` as described in
`../backend/api_docs.md`; never put TURN credentials in the mobile bundle. The
separate browser frontend also uses WebRTC, provides speaker selection when the
browser exposes `setSinkId`, and requires HTTPS (except localhost). Mobile
incoming call alerts poll while the app is active; OS-level incoming-call
notifications while the app is backgrounded or terminated require a push
notification service and are not provided by this polling flow.

### Wallet funding and withdrawals

The wallet screen (`src/app/wallet.jsx`) uses the live endpoints:

| Action | Endpoint |
| --- | --- |
| Balance + history | `GET /wallet/`, `GET /transactions/` |
| Add money | `POST /wallet/deposit/`, then `POST /wallet/verify/` |
| Withdraw | `POST /wallet/withdraw/` |

- **Deposits.** *Add money* creates a pending deposit and sends the app's return
  URL (`return_url`: `mobile://wallet` in a native build, the
  `exp://<host>/--/wallet` link in Expo Go). The API validates it, stores it on
  the pending transaction and gives Paystack its own
  `/api/paystack/callback/` as the callback, because Paystack cannot redirect to
  a custom scheme. The app opens `authorization_url` with
  `WebBrowser.openAuthSessionAsync(url, returnUrl)`, so the browser closes by
  itself once Paystack redirects back. The callback credits the wallet and then
  forwards the browser to the stored deep link with
  `?deposit=success&reference=…`; the app reads that reference and calls
  `POST /wallet/verify/`. `deposit=pending` (Paystack has not settled the
  payment yet, e.g. `ongoing` or `abandoned`) and `deposit=failed` (terminal:
  `failed`/`reversed`) are handled separately — a pending checkout keeps the
  retry card, a terminal failure drops it because that reference can never be
  credited. `abandoned` is **not** terminal: Paystack keeps the checkout URL
  payable, so failing the row would make the `charge.success` webhook ignore a
  later payment. The handoff is an HTTP `302` for
  iOS (`ASWebAuthenticationSession` ignores script/metadata redirects to a
  custom scheme) and an HTML page with a script redirect plus a manual
  "Return to app" link on Android. The link is also handled when it cold-starts
  the app (`Linking.getInitialURL`). A redirect is only a signal to
  verify — the sheet says "Deposit confirmed" **only** after the API verified and
  credited the wallet. On web the sheet only reports that checkout opened and
  the user taps **Check payment status** instead. A verification Paystack has not
  settled yet returns 400 and leaves the deposit `pending`, so the
  `charge.success` webhook can still credit it — the screen then keeps a "Deposit
  not confirmed yet" card with the reference and **Check payment status** /
  **Open checkout** / **Dismiss**.
- **Withdrawals.** `amount`, `bank_code` (from `src/constants/banks.js`, the same
  list the website uses), `account_number` (10 digits) and `account_name` are
  posted to `/wallet/withdraw/`. The backend reserves the amount before calling
  Paystack and releases it if Paystack definitively rejects the transfer.
- **Wallet state.** `GET /wallet/` now exposes `status`
  (`active`/`locked`/`frozen`/`withdrawals_suspended`). The screen shows the
  restriction and disables **Withdraw** unless the wallet is `active`, so the
  user is not sent into a request the backend will reject.
- **Recovery after an app restart.** Backend amounts are unsigned, so the UI
  derives the `+`/`-` direction from the transaction type and shows
  `pending`/`failed` transaction statuses. Any `pending` deposit left in
  `/transactions/` is restored as the "Deposit not confirmed yet" card when the
  screen loads, so a checkout closed before verification can be checked later
  without starting a second payment.
- **Paystack keys.** Money movement uses the backend's `PAYSTACK_SK` /
  `PAYSTACK_PK`. With the checked-in test keys, deposits open a test checkout
  and withdrawals only succeed if the test account has balance. No Paystack key
  is stored in the app.
- Amounts stay decimal strings end-to-end; the client only validates the format
  and the available balance, the backend is authoritative.

### Disputes and evidence

Dispute screens (`src/app/disputes.jsx`, `disputes/new.jsx`, `disputes/[id].jsx`)
and the order detail entry point use the live endpoints:

| Action | Endpoint |
| --- | --- |
| List / detail | `GET /disputes/`, `GET /disputes/{id}/` |
| Open a dispute | `POST /disputes/` (`order`, `reason`, `description`) |
| Add evidence | `POST /disputes/{id}/evidence/` (multipart `file`, optional `description`) |
| Delete own evidence | `DELETE /dispute-evidence/{id}/` |

- **Eligibility is mirrored, not enforced.** `src/constants/disputes.js` repeats
  the server rules (`DisputeListCreateView`): a dispute needs escrow
  `verification_pending`, `funded` or `locked` and an order that is not
  `completed`, `cancelled` or `refunded`. `fetchDisputableOrders` filters the
  order list the same way so the picker never offers an order the API will
  reject. The backend re-checks membership, duplicates and state.
- **Evidence.** `expo-image-picker` (camera or library) and
  `expo-document-picker` (PDF, DOC/DOCX, TXT) feed a `multipart/form-data`
  upload; web sends a real `File`, while native `file://` assets stream through
  `expo-file-system` (`nativeUpload.js`). Limits are the website's: 5 files per
  participant and 2 MB per file. Evidence is added from the dispute detail
  page, not the creation form, so a failed upload never leaves a half-created
  dispute. Mistakes can be removed through an in-app confirmation modal.
- **Read-only when resolved.** A `resolved`/`rejected` dispute hides the upload
  and delete controls; the label/status come from
  `colors.disputeStatus`. Nothing in the app can release or refund escrow.

## Checks

```bash
npm run lint      # expo lint (ESLint via eslint-config-expo)
```

At the time of writing `npm run lint` reports **26 errors, all of them the same
`react-hooks/set-state-in-effect` pattern** in screens that load data from an
effect (`browse`, `search`, `disputes`, `disputes/new`, `disputes/[id]`,
`messages`, `orders`, `offers`, `sellers`, `buyers`) and `SideMenu`, plus one
duplicate `flex` key in `offers/create.jsx`. This is a pre-existing convention,
not something introduced by the dispute work; fix the pattern project-wide when
the screens are next touched. Run a targeted check while iterating:

```bash
npx eslint src/app/wallet.jsx src/app/disputes.jsx src/app/disputes/new.jsx "src/app/disputes/[id].jsx" src/components/wallet src/components/marketplace/WalletTransactionRow.jsx src/constants/disputes.js src/utils/wallet.js src/constants/banks.js src/services/api/handlers.js
```

There is **no test script** configured. For an offline bundle sanity check you
can bundle the app directly with the local Expo CLI:

```bash
node_modules/.bin/expo export --platform android --output-dir dist
```

> On some Windows installs `npm run lint` fails before linting any file with
> "Cannot find native binding" from `unrs-resolver` (an optional native
> dependency of `eslint-import-resolver-typescript`). That is an environment/
> `node_modules` problem, not a code error. Reinstalling dependencies
> (`npm install` after removing `node_modules`) fixes it. The Android export
> above is the fallback verification that all imports resolve and every screen
> compiles.

## Project structure

```
mobile/
├── app.json            # Expo app config (name, slug, icons, plugins)
├── package.json        # Expo entry point: "expo-router/entry"
└── src/
    ├── app/            # Expo Router file-based routes
    │   ├── _layout.jsx # Root layout (providers + Stack navigator)
    │   ├── +not-found.jsx
    │   ├── (tabs)/     # Bottom-tab group (Dashboard, Wallet, Notifications, Chat, Profile)
    │   ├── login.jsx / register.jsx
    │   ├── forgot-password.jsx / reset-password.jsx
    │   ├── browse.jsx / search.jsx
    │   ├── disputes.jsx / disputes/new.jsx / disputes/[id].jsx
    │   ├── orders/[id].jsx
    │   ├── buyer-requests/create.jsx / buyer-requests/[id].jsx
    │   ├── offers/create.jsx / offers/compare.jsx / offers/[id].jsx
    │   ├── messages/[id].jsx
    │   ├── chat/[id].jsx
    │   └── sellers/[id].jsx / buyers/[id].jsx
    ├── components/
    │   ├── index.js                # barrel: import everything from '../components'
    │   ├── common/                 # Card, Avatar, PriceText, StatusBadge, StatusBreakdown, SummaryStatCard, SearchBar, RatingStars, ReviewCard, ScoreBar, ConfirmDialog, AuthLayout, AuthSocial, DemoNotice
    │   ├── forms/                  # AppButton, AppTextInput, FormField, PasswordInput
    │   ├── feedback/               # LoadingView, ErrorView, EmptyState, RequestCardSkeleton
    │   ├── marketplace/            # RequestCard, OfferCard, SubmittedOfferCard, OwnerPostCard, OrderCard, OrderStatusTimeline, DisputeCard, WalletTransactionRow, CategoryChips, FilterSheet
    │   ├── messaging/              # ConversationListItem, MessageBubble, AttachmentPreview
    │   ├── chat/                   # ChatConversationRow, ChatBubble, ChatSearch, ChatStatusPill, PresenceDot, PresenceLabel, TypingIndicator
    │   ├── notifications/          # NotificationListItem, NotificationDetailModal
    │   ├── profile/                # ProfileView (buyer/seller profile screen body)
    │   ├── wallet/                 # Sheet (bottom-sheet shell), DepositSheet, WithdrawSheet
    │   └── layout/
    │       ├── ScreenContainer.jsx    # SafeArea + padding + optional scroll
    │       ├── PlaceholderScreen.jsx  # shared "not built yet" screen
    │       └── BottomTabBar.jsx       # role-aware bottom tab bar
    ├── context/
    │   └── SessionContext.jsx         # live JWT session + buyer/seller role
    ├── hooks/
    │   └── useGoogleSignIn.js         # Google OAuth prompt → access token
    ├── navigation/
    │   └── tabs.js                    # bottom-tab configuration (shared by both roles)
    ├── services/
    │   ├── index.js                   # facade exposing `api` + demo-only `mock`
    │   ├── types.js                   # JSDoc contract types
    │   ├── utils.js                   # service environment helpers
    │   ├── utils/normalize.js         # API → canonical request/offer/order shapes
    │   ├── googleAuth.js              # Google OAuth client ID / scope config
    │   ├── api/
    │   │   ├── baseConfig.js          # base URL resolution, API_ENABLED, storage keys
    │   │   ├── client.js              # fetch wrapper, auth header, refresh, pagination
    │   │   ├── auth.js                # register/login/google/refresh/logout/profile
    │   │   ├── tokenStore.js          # JWT persistence (expo-secure-store)
    │   │   ├── currentUser.js         # signed-in user bridge for handlers
    │   │   ├── handlers.js            # marketplace/wallet/notification/dispute/profile API
    │   │   ├── chatHandlers.js        # conversation/message API
    │   │   ├── uploads.js             # picker normalisation, MIME, media URLs
    │   │   └── nativeUpload.js        # expo-file-system multipart uploader
    │   └── mock/
    │       ├── mockData.js            # DEMO fixtures kept for local reference
    │       ├── mockHandlers.js        # former local handlers (not used by screens)
    │       ├── chatData.js            # demo chat copy/presence seeds
    │       ├── chatHandlers.js        # former local chat handlers
    │       └── mockAuth.js            # password-reset demo copy only
    ├── utils/format.js                # formatCurrency, timeAgo, initials, …
    ├── utils/orders.js                # role/state-gated escrow action rules
    ├── utils/chat.js                  # chat rejection/time helpers
    ├── utils/validation.js            # field-validation helpers for auth + forms
    ├── utils/notifications.js         # notification-type → route mapping
    ├── constants/banks.js             # Nigerian bank codes for withdrawals
    └── theme/                         # design tokens from the website
```

## Navigation

- The app opens on the **Dashboard** tab, which is **role-aware**: it shows the
  active role's dashboards (overview counts, status summaries, quick actions,
  and the role's primary list). Buyer: "Your Demands" → request detail. Seller:
  "Matching Opportunities" → request detail / submit offer.
- Discovery lives on **Browse** (`/browse`) and **Search** (`/search`), both
  reachable from the dashboard quick actions.
- The signed-in side rail is hidden by default. The header menu toggles the
  compact icon rail, and its logo toggles between compact icons and the full
  labeled navigation; choosing a destination hides the rail.
- **Reels** is available from the compact and expanded side rail for buyers and sellers.
  The feed shows other buyers' Reels while their linked demands are open,
  public and approved; buyers also see seller showcase Reels during their
  paid 24-hour visibility window. A creator's history stays in **My Reels**.
  Buyers can publish a Reel linked to an approved demand, and sellers can
  publish a standalone showcase Reel for ₦200. Sellers can open a buyer Reel's
  linked demand to message the buyer or submit an offer. Likes, saves and
  shares are free; commenting on buyer Reels requires a ₦200 pass that lasts
  24 hours across buyer Reels. Native playback starts with sound; web autoplay
  starts muted because browsers block audible autoplay, so tap the speaker to
  unmute. A single tap pauses or resumes playback, a double-tap likes, and a
  triple-tap toggles full-screen mode; swiping up/down in full screen moves to
  the next/previous Reel.
- From the dashboard: demand cards push `buyer-requests/[id]`; seller
  opportunity cards push `buyer-requests/[id]` and their **Offer** action opens
  `/offers/create?buyer_request=…`.
- The bottom tab bar is the app's primary navigation and has five evenly spaced
  slots for both roles.
  - **Seller:** Dashboard · Wallet · Notifications · Chat · Profile.
  - **Buyer:** Dashboard · Wallet · **+** · Notifications · Chat, where the
    centre **+** (`POST_DEMAND_ACTION` in `src/navigation/tabs.js`) opens
    `/buyer-requests/create`. It is an action, not a tab, so it never shows an
    active state. Buyers reach **Profile** from the drawer (Settings).
  - The bar navigates by `href` (not by navigator screen name), so a tab keeps
    working even when the navigator state is restoring and a hidden route can
    still be opened from the drawer.
- The role-specific destinations that used to be tabs — **My Posts**, **My
  Offers**, **Orders** and the legacy **Messages** list — are still registered
  (`href: null`) and are reachable from the drawer and existing links; they no
  longer take up space in the bar.
- Signed-in navigation is a compact rail that can expand to show labels;
guests use the hamburger drawer (`src/components/layout/SideMenu.jsx`) and
only see **All Demands** and **Sign in**. `Stack.Protected` removes account
  routes, so linking to them would land on `+not-found`.
- Detail, create, dispute and conversation screens push onto the root **Stack**,
  so they hide the tab bar and have a native back button.
- The Profile tab also links to **All Demands**, **Search**, **Disputes** and
  the legacy Messages screen.
- `login` / `register` are reachable from the Profile tab and call the live
  authentication endpoints. `forgot-password` / `reset-password` remain UI-only
  (the backend documents no password-reset endpoint).

## Authentication (live JWT)

`SessionContext` (`src/context/SessionContext.jsx`) owns the session:

- **Sign in** posts to `/auth/login/` (email + password) and stores the
  `access`/`refresh` tokens through `tokenStore` (**expo-secure-store**, never
  `localStorage`).
- **Create account** posts to `/auth/register/`, stores the returned tokens and
  hydrates the profile from `/auth/profile/`.
- **Continue with Google** runs Google's implicit OAuth flow through
  `expo-auth-session` (`src/hooks/useGoogleSignIn.js`) and posts the returned
  Google access token to `/auth/google/`. On Register the selected buyer/seller
  role is sent along; the backend only applies it when it creates a new account
  for that email. The button is disabled until the auth request is prepared.
- **Restore session** on launch hydrates the tokens and refreshes the profile;
  an expired access token is refreshed automatically by `client.js` and a failed
  refresh signs the user out.
- **Sign out** calls `/auth/logout/` with the refresh token (best effort) and
  clears secure storage.
- The active buyer/seller role is derived from the account's `is_buyer` /
  `is_seller` flags. Accounts with both roles can switch in the Profile tab.
- Errors from the API are surfaced in the forms; passwords and tokens are never
  logged.

`API_ENABLED = true` in `baseConfig.js`; there is no offline mock mode left for
marketplace data.

## Reusable components

All components import from the barrel (`../components`), are presentation-only
(no navigation, API calls, or business rules inside), and use native React
Native components + the `src/theme/` tokens.

| Component | Purpose | Key props |
| --- | --- | --- |
| `ScreenContainer` | SafeArea + gray-50 page bg + 24px padding | `scroll`, `padded`, `edges`, `contentContainerStyle` |
| `Card` | White bordered surface (site `.bd-card`) | `onPress`, `padded`, `style` |
| `Avatar` | Gradient-initials / photo circle | `name`, `uri`, `size` |
| `PriceText` | Naira amount via `Intl 'en-NG' NGN` | `amount`, `decimals`, `size`, `color`, `suffix` |
| `StatusBadge` | Coloured pill / tag | `label`/`status`, `type`, `bg`, `color`, `size` ('sm'\|'md'), `uppercase` |
| `SummaryStatCard` | Dashboard count tile (icon + value + label) | `icon`, `label`, `value`, `color`, `bg` |
| `StatusBreakdown` | Compact status→count summary list (hides zero rows) | `items` (`{ label, count, bg, color }[]`) |
| `AppButton` | Primary/secondary/outline/ghost/danger/success | `title`, `onPress`, `variant`, `size`, `disabled`, `loading`, `icon`, `fullWidth` |
| `AppTextInput` | Labelled field with error/helper/prefix | `label`, `value`, `onChangeText`, `error`, `required`, `prefix`, `multiline`, `secureTextEntry` |
| `FormField` | Generic label + error wrapper for any control | `label`, `required`, `error`, `helper`, `children` |
| `PasswordInput` | Password field with show/hide eye toggle | `label`, `value`, `onChangeText`, `error`, `helper`, `textContentType`, `required` |
| `LoadingView` | Centred spinner + label | `label`, `style` |
| `ErrorView` | Danger message + optional ghost retry | `message`, `onRetry`, `retryLabel` |
| `EmptyState` | Icon circle + title + description + CTA | `icon`, `title`, `description`, `actionLabel`, `onAction` |
| `RequestCard` | Buyer request in the demands feed | `request`, `onPress`, `onAction`, `actionLabel`, `onSave`, `saved` |
| `OfferCard` | Seller offer on a request, optional accepted state | `offer`, `onPress`, `onAccept`, `showAccept`, `selected`, `acceptLabel` |
| `SubmittedOfferCard` | Seller's own offer (My Offers) w/ status + actions | `offer`, `index`, `onPress`, `onViewListing`, `onWithdraw`, `withdrawing` |
| `OwnerPostCard` | Owner's request card w/ listing status + actions | `post`, `index`, `onPress`, `onEdit`, `onDelete`, `onTogglePause`, `onOffers`, `toggling`, `deleteDisabled` |
| `OrderCard` | Order list card (read-only) | `order`, `onPress` |
| `OrderDetailsSheet` | Buyer delivery address + notes (`pending_payment` only) | `visible`, `order`, `onClose`, `onSaved` |
| `OrderStatusTimeline` | Live order lifecycle + escrow dates | `order` |
| `DisputeCard` | Dispute summary row (status badge + reason) | `dispute`, `onPress` |
| `WalletTransactionRow` | Wallet transaction row (read-only display) | `tx` |
| `Sheet` | Bottom-sheet shell (overlay, safe area, keyboard) | `visible`, `title`, `subtitle`, `onClose`, `children`, `footer`, `closeDisabled` |
| `DepositSheet` | Wallet *Add money* form → Paystack handoff | `visible`, `onClose`, `onSubmit(amount)` |
| `WithdrawSheet` | Wallet withdrawal form + in-sheet bank picker | `visible`, `onClose`, `balance`, `onSubmit({ amount, bankCode, accountNumber, accountName })` |
| `ConversationListItem` | Conversation row with unread badge | `conversation`, `onPress` |
| `MessageBubble` | Chat bubble (own vs other alignment) | `message`, `isOwn` |
| `AttachmentPreview` | Attachment chip or image preview (pending picks and sent chat files) | `attachment`, `pending`, `removable`, `onRemove` |
| `NotificationListItem` | Notification row with read state | `notification`, `onPress`, `onMarkRead` |
| `NotificationDetailModal` | Notification detail sheet + actions | `notification`, `visible`, `route`, `onClose`, `onMarkRead`, `onDelete` |
| `ProfileView` | Buyer/seller profile screen body (stats, reviews) | `kind`, `profile`, `reviews`, `loading`, `error`, `onRetry` |
| `RatingStars` / `ScoreBar` / `ReviewCard` | Trust / review presentation | see component files |
| `ConfirmDialog` | Modal confirm with danger/primary variants | `visible`, `title`, `message`, `confirmLabel`, `variant`, `loading`, `error`, `onConfirm`, `onCancel` |
| `SearchBar` | Rounded search field with icon + clear | `value`, `onChangeText`, `onSubmit`, `onClear`, `placeholder`, `autoFocus` |
| `CategoryChips` | Horizontal category shortcuts (site right-panel) | `categories`, `onSelect`, `selected`, `onViewAll` |
| `FilterSheet` | Bottom-sheet filter modal | `visible`, `onClose`, `filters`, `onChange`, `onClear`, `categories` |
| `RequestCardSkeleton` | Static skeleton cards while the feed loads | `count` |
| `AuthLayout` | Centered auth card shell (`KAV` + scroll) | `icon`, `title`, `subtitle`, `footer`, `children` |
| `AuthSocial` | Google button + "or" divider | `onGoogle`, `loading`, `disabled` |
| `DemoNotice` | Informational/limitation banner; the "Demo" tag only renders when `API_ENABLED` is off | `text` |

Badge colours come from theme maps in `src/theme/colors.js` —
`colors.urgency`, `colors.requestStatus`, `colors.category`,
`colors.offerStatus`, `colors.ownerStatus`, `colors.orderStatus`,
`colors.escrowStatus`.

## API layer

All network access goes through `src/services/api/`. Screens import handler
functions directly; components stay presentational.

### `client.js`

- `apiClient.get/post/patch/delete` attach the stored access token and parse
  JSON. `ApiError` carries `status` and the backend's field errors so screens can
  show them.
- `apiClient.upload(path, { field, file, parameters })` posts one picked file as
  `multipart/form-data`. On a phone, `file://` assets are streamed by
  `expo-file-system` (`nativeUpload.js`) instead of React Native's FormData/XHR
  bridge, which rejected them on Android; web and `content://` URIs keep using
  FormData + `fetch`.
- A `401` triggers one refresh via `/auth/token/refresh/` and retries the
  request; a failed refresh clears the session.
- `getAllPages(path)` follows DRF `next` links so paginated lists (global
  `PAGE_SIZE = 20`) load completely. `unwrapPagination` handles
  `{ count, next, previous, results }` responses.
- Base URL comes from `baseConfig.js` (see **API configuration**).

### `handlers.js` (marketplace, wallet, notifications, disputes, profiles)

| Area | Functions |
| --- | --- |
| Categories | `fetchCategories` (cached) |
| Discovery | `fetchRequests(filters)`, `searchRequests(query, filters)`, `fetchRequestById` |
| Buyer requests | `fetchMyRequests`, `createMyRequest`, `updateMyRequest`, `deleteMyRequest`, `toggleMyRequestPause`, `returnToMarketplace` |
| Offers | `fetchOffersForRequest`, `fetchMyOffers`, `fetchOfferById`, `fetchOfferDetail`, `createOffer`, `updateOffer`, `withdrawOffer`, `acceptOffer` |
| Dashboard | `fetchDashboardSummary` (derives breakdowns from the live requests/offers, merged with `/dashboard/stats/`) |
| Orders | `fetchOrders`, `fetchOrderDetail`, `runOrderAction`, `updateOrderDetails` |
| Reviews | `submitOrderReview` (buyer → seller at `/reviews/`, seller → buyer at `/buyer-reviews/`) |
| Notifications | `fetchNotifications`, `fetchNotificationById`, `markNotificationRead`, `markAllNotificationsRead`, `deleteNotification`, `fetchUnreadNotificationCount` |
| Wallet | `fetchWallet`, `fetchWalletTransactions`, `initializeWalletDeposit`, `verifyWalletDeposit`, `withdrawFromWallet` |
| Disputes | `fetchDisputes`, `fetchDisputeById`, `fetchDisputableOrders`, `createDispute`, `uploadDisputeEvidence`, `deleteDisputeEvidence` |
| Profiles | `fetchSellerProfile`, `fetchBuyerProfile`, `fetchProfileReviews(id, kind)` |

Presentation-only fields are derived in the service layer, never in screens:
`offers_count` (API `offer_count`), offer `seller_id`/`seller_name`,
`viewer_role`, and flattened order `total_amount`/`escrow_status` from the
nested escrow object.

Category filters arrive from the UI as names/slugs and are resolved to numeric
ids against `/categories/` because the backend filter is a `NumberFilter` on
`category_id`.

### `chatHandlers.js` (conversations & messages)

`fetchChatConversations`, `fetchChatConversation`, `fetchChatMessages`,
`fetchChatUnreadCount`, `createChatConversation(buyerRequestId)`,
`sendChatMessage`, `acceptChatConversation`, `rejectChatConversation`,
`setChatTyping`, plus the aliases used by `messages/[id]`
(`fetchConversations`, `fetchConversationById`, `fetchMessages`, `sendMessage`,
`acceptConversation`, `rejectConversation`, `fetchUnreadMessageCount`).

Conversation `buyer`/`seller` are email strings in the API; the handler adds
`viewer_role` from the signed-in user's email and maps both sides to stable
display ids so the chat UI can tell "own" from "other". Text messages go out as
JSON; a picked file switches the request to `multipart/form-data` under
`attachment`. The serializer returns a short-lived signed *relative* path
(`/api/messages/attachments/<id>/?token=…`), which `decorateMessage` resolves to
an absolute URL so native image/video/audio previews and "open file" links work.

### `currentUser.js`

`SessionContext` writes the signed-in user into `currentUser.js` on every
profile load/refresh. Handlers read it only to derive presentation fields
(`viewer_role`, ownership checks, which side of a conversation is "me"). The
backend remains the authorization source of truth; hiding a button is not
security.

### `services/utils/normalize.js`

Normalizes API payloads into the canonical `request` / `offer` / `order` shapes
the screens were built against (ids stay numeric; comparisons use
`String(id)`).

## What works against the live API

- **Auth:** register, login, Google sign-in, logout, session restore, token
  refresh, profile.
- **Discovery:** categories, demand feed, search + filters + ordering, request
  detail, request images (read).
- **Buyer requests:** create, edit, delete, pause/unpause (`is_public`),
  return-to-marketplace, and add photos (camera or library) through
  `POST /buyer-requests/{id}/images/`.
- **Offers:** submit, edit, withdraw, compare, and **accept**. Accepting calls
  `/offers/{id}/accept/`, which creates the order + escrow, withdraws the other
  pending offers and notifies both parties. The detail screen re-fetches the
  linked request and returns `{ offer, buyerRequest }`.
- **Orders & escrow:** list, detail, buyer delivery details
  (`PATCH /orders/{id}/update/`, allowed while `pending_payment`), and the live
  escrow lifecycle:
  - buyer/seller **verify** (`POST /orders/{id}/verify-escrow/`);
  - buyer **fund** from the wallet (`fund-escrow/`) — an insufficient balance
    returns `{ balance, required, shortfall }`, which the screen shows verbatim
    with an "Add money to wallet" link;
  - seller **lock** (`lock-escrow/`) then **ship** (`ship/`);
  - buyer **confirm delivery** (`deliver/`) then **release** (`release-escrow/`);
  - seller **confirm receipt** (`seller-confirm-release/`);
  - buyer **cancel** before verification (`cancel-escrow/`) and **refund**
    while the escrow is funded (`refund-escrow/`).

  Each action replaces the local order with the API response, so the badges,
  timeline and next-step hint always reflect server state. The primary action
  and any secondary destructive action come from `src/utils/orders.js`, which
  mirrors the backend state machine for presentation only.
- **Messaging/Chat:** conversation list, unread counts, text messages and
  image/video/audio attachments (2 MB max), accept/reject pending
  conversations, and starting/reopening a conversation from a request.
- **Notifications:** list, detail, mark one/all read, delete, unread count.
- **Wallet:** balance and transaction history, **Add money** (Paystack checkout
  + `wallet/verify/`) and **Withdraw** to a Nigerian bank account.
- **Disputes:** list, detail, **open a dispute** on an eligible order, and
  add/remove evidence (camera, photo library or PDF/DOC/TXT document). See
  **Disputes and evidence**.
- **Reviews:** the order screen offers **Write a review** (buyer) or **Review
  buyer** (seller) once the order is completed and the escrow is finalised.
  All six ratings and a title are required; the API allows one review per order
  and the order response's `has_review` / `has_buyer_review` flags hide the
  action afterwards. Submitting reloads the order so the state stays honest.
- **Profiles:** buyer/seller public profiles and their review lists.
- **Dashboards:** counts and breakdowns derived from live requests/offers,
  merged with `/dashboard/stats/`.

## Not implemented (shows honest notices)

- **Dispute resolution:** a dispute can be opened and evidence added from the
  app, but **no resolution action exists** (releasing, refunding or splitting
  escrow). Resolution is admin-only and the dispute page stays read-only once
  resolved.
- **Carrier / tracking:** the order serializer does not expose `carrier`,
  `tracking_number` or per-step timestamps, so the timeline only dates the
  escrow events the API provides.
- **Password reset:** `forgot-password` / `reset-password` remain UI previews;
  no reset endpoint is documented in `backend/api_docs.md`.

## Backend notes

- The backend is the source of truth for endpoints, payloads, permissions and
  business rules; `backend/api_docs.md` and the DRF serializers/urls were used
  to build this layer. No endpoint is invented in the app.
- DRF list endpoints are paginated (`PAGE_SIZE = 20`); the client walks all
  pages. Only conversation pagination honours a custom `page_size`.
- `api_docs.md` does not document a few fields the screens wanted (per-step
  order timestamps, `carrier`/`tracking_number` in the order serializer). The UI
  omits them rather than faking them.
- Backend changes made for mobile development: the dev-only `ALLOWED_HOSTS`
  wildcard when `DEBUG` is true, so a phone can reach `runserver 0.0.0.0:8000`
  by LAN IP; a wallet verification fix in `transactions/views.py` — an
  inconclusive Paystack status (`ongoing`/`pending`/…) now leaves a deposit
  `pending` instead of marking it `failed`, because the `charge.success` webhook
  only credits pending rows (covered by
  `transactions/tests/test_deposit_verification.py`); and the mobile checkout
  return flow — `POST /wallet/deposit/` accepts a validated `return_url`
  (migration `transactions.0009` adds `Transaction.mobile_return_url`), Paystack
  calls this API back, and `/api/paystack/callback/` forwards the browser to the
  stored app deep link. Covered by
  `transactions/tests/test_mobile_checkout_redirect.py`.
- Run `python manage.py migrate` after pulling: the mobile return flow adds
  migration `transactions.0009_transaction_mobile_return_url`. Schemes allowed
  in `return_url` can be tuned with `MOBILE_APP_URL_SCHEMES`; set
  `PAYSTACK_API_CALLBACK` when the API's public callback URL cannot be derived
  from the request host (for example behind a proxy).

## Known limitations

- **Money movement is wallet-only.** Deposits open the real Paystack checkout and
  withdrawals call the real transfer API, so they move real (test-key) money
  once configured. Escrow funding and release now call the documented order
  endpoints, so every balance change comes from the backend; the app never
  calculates fees, refunds or payouts.
- **The escrow actions have not been exercised on a running app.** There is no
  device/emulator or browser automation here, so the interactive path (verify →
  fund → shortfall → wallet top-up → retry → lock → ship → deliver → release →
  confirm) has only been verified by lint, the Android bundle export and the
  backend test suite. The handlers call the same documented endpoints the tests
  cover.
- **The Paystack round trip has not been run end-to-end on a device.** There is
  no device/emulator here, so the checkout handoff, the automated
  post-browser verification and the payout are untested against a real account;
  only the wiring was verified (lint + Android bundle export).
- **Uploads and video playback are untested on a device.** Avatars, request
  photos, offer attachments, dispute evidence, chat attachments and Reel videos
  are wired to the documented endpoints. The existing upload paths were
  verified in the web build (a real avatar round-trip plus a corrupt-image
  error from Django); Reels passed Expo web export, but native Reel upload and
  playback still need a device pass. Native uploads now
  bypass React Native's FormData/XHR bridge — which failed on Android with
  "Network request failed" for picked `file://` assets — by streaming the file
  with `expo-file-system`'s native multipart uploader. That path still needs a
  physical-device pass. Chat attachments (images/video/audio, 2 MB) use the
  signed, expiring API URL resolved to an absolute URL by `decorateMessage`.
- **No post-acceptance workflow outside the escrow actions.** Dispute resolution
  stays admin-only; carrier/tracking data is not exposed by the order
  serializer.
- **Password reset is a UI preview.**
- `npm run lint` still reports 25 errors in older screens (see **Checks**); no
  wallet file contributes an error or warning.
