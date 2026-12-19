# Reverse E-Commerce Mobile App — React Native Development Instructions

## 1. Project Identity

You are building the native mobile application for **Reverse E-Commerce**, a Nigeria-focused marketplace where buyers publish what they need, sellers compete by submitting offers, and buyers compare offers before selecting a seller.

The mobile application must be developed inside the existing project's `mobile/` directory.

The existing React website is the primary visual and functional reference. The mobile application must reproduce its mobile experience as faithfully as practical while using proper React Native components and platform conventions.

### Primary objectives

1. Inspect and understand the existing React website before implementing mobile screens.
2. Reproduce the website's mobile visual identity, page layouts, colors, typography, spacing, navigation, cards, buttons, forms, and marketplace workflows.
3. Build a well-organized React Native application using JavaScript.
4. Connect the mobile screens to the Django REST Framework backend (the integration phase is active; see §27).
5. Keep a clean service and hook architecture for API access.
6. Keep the implementation simple, readable, maintainable, secure, accessible, and easy to extend.
7. Avoid unnecessary libraries, duplicated logic, speculative features, and premature architecture.

**Current development stage: backend integration. The API is live; do not reintroduce mock marketplace data.**

---

## 2. Mandatory Rules

These requirements take priority over assumptions made during implementation.

* Use React Native with JavaScript, not TypeScript.
* Work inside `mobile/` unless explicitly instructed otherwise.
* Do not replace, restructure, or damage the existing React website.
* Do not modify the Django backend as part of mobile tasks unless explicitly requested (the only integration-phase exception so far is the documented dev-only `ALLOWED_HOSTS` fix).
* Use only endpoints documented in `backend/api_docs.md` / the DRF serializers and urls.
* Do not invent backend endpoints, response structures, authentication behavior, or business rules.
* Do not introduce fake API success responses that could be mistaken for real transactions.
* Keep any remaining demonstration copy clearly identified; never mix demo records with live API records.
* Do not use web-only HTML elements such as `div`, `span`, `button`, or `input` in React Native screens.
* Do not use browser-specific APIs such as `localStorage`, `document`, or `window` for mobile functionality.
* Do not install a library before checking the existing dependencies and determining that the library is needed.
* Do not rebuild existing screens or components unnecessarily.
* Do not introduce a new visual design when the existing website already establishes one.
* Do not claim that payment, wallet funding, escrow, order placement, messaging, or authentication is functional unless it actually is.
* Do not make unrelated changes to files outside the requested scope.

When a requirement is unclear, inspect the repository and existing implementation first. Ask a focused question only when a material decision cannot reasonably be established from the project.

---

## 3. Repository Inspection Before Coding

Before writing or modifying code, inspect the existing project.

### Required inspection

1. Find and read the root `AGENTS.md`, README, package manifests, and other applicable development instructions.
2. Identify the existing React website's directory and entry points.
3. Inspect its package dependencies, routing, global state, CSS files, design tokens, assets, and reusable components.
4. Identify the website's mobile breakpoints and responsive layouts.
5. Review the main buyer and seller journeys.
6. Inspect available logos, icons, illustrations, product imagery, and fonts.
7. Check whether `mobile/` already contains a React Native project.
8. If a mobile project already exists, preserve its setup and conventions unless a specific problem requires a change.
9. Identify the available scripts for starting, linting, testing, and building the application.
10. Check the repository's Git status before making changes.

### Repository safety

* Never assume the website's directory structure without inspecting it.
* Never overwrite an existing project configuration simply to match a preferred template.
* Never delete user-created files, assets, or configuration without authorization.
* Avoid modifying lockfiles or package versions unnecessarily.
* Do not copy the entire web application's source tree into the mobile project.
* Reuse appropriate assets, written copy, design references, and documented business rules rather than duplicating web-specific implementation code.
* Preserve unrelated working-tree changes.

After inspection, briefly report the existing project structure, what can be reused, and the proposed mobile implementation approach. Then proceed with the requested task.

---

## 4. Technology and Framework Rules

### Required

* React Native.
* JavaScript and JSX.
* Functional components.
* React Hooks.
* React Native's built-in components and styling APIs.
* A clear separation between screens, reusable components, hooks, services, assets, and utilities.
* Consistent error, loading, empty, and success presentation.
* Mobile-friendly layouts that work across common Android screen sizes.

### Framework selection

First determine whether the project uses Expo, React Native Community CLI, or another established React Native setup.

If `mobile/` is not initialized, prefer **Expo with JavaScript** unless the repository, required native capabilities, or explicit project constraints justify a different setup.

Do not initialize a second React Native application inside an already initialized mobile project.

### Dependencies

* Avoid third-party UI component libraries.
* Avoid adding Redux, Zustand, MobX, or another external state-management library.
* Use React's `useState`, `useReducer`, and `useContext` where appropriate.
* Prefer built-in React Native styling over web CSS frameworks.
* Use a navigation library when proper navigation requires one. Prefer an existing compatible navigation setup; if none exists, choose a suitable, maintained option and explain why it is needed.
* Do not add an animation library merely for decorative effects.
* Do not add a form library for simple forms.
* Use maintained, compatible dependencies and verify their compatibility with the project's React Native or Expo version before installation.

Use React Native's `StyleSheet.create` for organized component styles unless an established project convention provides a good reason to do otherwise.

---

## 5. Visual Fidelity to the Existing Website

The existing React website is the source of truth for the mobile app's visual identity.

Do not create a different brand identity for mobile.

### Inspect and reproduce

* Brand logo and wordmark.
* Primary and secondary colors.
* Background colors and surface colors.
* Typography, font weights, and text hierarchy.
* Button appearance, shape, and dimensions.
* Input styling and validation messages.
* Card appearance, borders, shadows, and corner radii.
* Icon style and placement.
* Header, footer, and navigation patterns where applicable.
* Product images and image aspect ratios.
* Empty states, loading indicators, error messages, and notifications.
* Page hierarchy and information density.
* Existing wording and calls to action.
* Mobile-specific spacing, stacking, and responsive behavior.

### Design extraction process

Before building screens:

1. Find the existing design tokens, CSS variables, and shared styles.
2. Identify the actual colors, font choices, spacing conventions, and component patterns.
3. Examine how the website changes at mobile breakpoints.
4. Identify the website's shared components and their visual states.
5. Translate these patterns into reusable React Native components and native styling.
6. Compare the mobile implementation against the website at similar viewport dimensions.

If the website has established design tokens, use them rather than introducing arbitrary replacements.

If no formal tokens exist, extract the current values and centralize them in a mobile theme file.

### Native implementation does not mean visual redesign

React Native does not render ordinary web HTML and CSS. Reproduce the same visual result using native components such as:

* `View`
* `Text`
* `Image`
* `ScrollView`
* `FlatList`
* `Pressable`
* `TextInput`
* `KeyboardAvoidingView`
* `ActivityIndicator`
* `Modal`
* `SafeAreaView` or the safe-area solution already adopted by the project.

Use native equivalents for interactions while maintaining the website's branding.

Do not force desktop website layouts onto small screens. Reproduce the existing website's responsive mobile arrangement.

### Visual acceptance criteria

A screen is not complete simply because it renders.

Check that:

* The layout resembles the corresponding website screen.
* Text wrapping and alignment are appropriate.
* Buttons and cards have consistent dimensions.
* Images maintain their intended proportions.
* Scrollable content is not clipped.
* The keyboard does not obscure important form controls.
* Navigation does not cover the main content.
* Safe areas are respected.
* Loading, error, and empty states fit the same design system.

---

## 6. Recommended Mobile Project Structure

Use this as a target structure, not a reason to reorganize an existing working project unnecessarily.

```text
mobile/
├── App.js
├── app.json                  # If using Expo
├── package.json
├── README.md
├── AGENTS.md
├── assets/
│   ├── images/
│   ├── icons/
│   └── fonts/
├── src/
│   ├── components/
│   │   ├── common/
│   │   ├── forms/
│   │   ├── marketplace/
│   │   ├── navigation/
│   │   └── feedback/
│   ├── screens/
│   │   ├── auth/
│   │   ├── home/
│   │   ├── buyer/
│   │   ├── seller/
│   │   ├── requests/
│   │   ├── offers/
│   │   ├── orders/
│   │   ├── wallet/
│   │   ├── messages/
│   │   ├── notifications/
│   │   ├── profile/
│   │   └── settings/
│   ├── navigation/
│   ├── hooks/
│   ├── services/
│   │   ├── api/
│   │   └── mock/
│   ├── context/
│   ├── theme/
│   ├── utils/
│   └── constants/
└── tests/
```

Adapt the structure to the application's actual needs. Do not create empty files and folders merely to make the project look complete.

### File responsibilities

* `components/`: reusable presentation components.
* `screens/`: complete screens associated with application routes.
* `navigation/`: route definitions, navigators, and navigation helpers.
* `hooks/`: reusable stateful behavior and screen logic.
* `services/api/`: future backend integration contracts and request functions.
* `services/mock/`: explicitly identified demonstration data and local simulation logic.
* `context/`: limited global state, such as theme or application-level notifications.
* `theme/`: colors, spacing, typography, radii, and other design tokens.
* `utils/`: pure utility functions and validation helpers.
* `constants/`: fixed configuration values that are not secrets.
* `tests/`: focused tests for important business and UI behavior.

Keep components focused. Split a component when it has multiple responsibilities or becomes difficult to maintain; do not create abstractions for every trivial line of JSX.

---

## 7. Navigation Architecture

The application should feel like a coherent mobile product, not a collection of disconnected web pages.

Inspect the website's existing navigation and user journeys before defining mobile navigation.

### Navigation principles

* Use native mobile navigation patterns where appropriate.
* Keep the most important destinations easy to reach.
* Use a bottom tab navigator if it matches the existing design and main user journeys.
* Use stack navigation for detailed screens, forms, and multi-step flows.
* Provide clear back navigation.
* Preserve appropriate screen state when moving between related screens.
* Avoid duplicate routes that perform the same function.
* Handle unavailable or unknown routes safely.
* Separate authentication screens from authenticated application screens when authentication is implemented.
* Do not introduce a complex navigation architecture before the number of screens requires it.

Buyer and seller capabilities may differ. Inspect the existing website's account and dashboard model before deciding whether to use separate navigation trees, shared navigation with role-aware screens, or another straightforward approach.

Do not assume that one user must have only one role unless the existing business rules establish that constraint.

---

## 8. Product and Marketplace Scope

Implement the frontend around the established Reverse E-Commerce concept. Do not invent a new business model.

### Core marketplace concept

A buyer publishes a request describing what they need, their budget, location, quantity, and relevant conditions. Sellers discover matching requests and submit offers. Buyers compare available offers and select a suitable seller.

The application will eventually support transactions, communication, trust, subscriptions, and other marketplace functions through the Django backend.

### Expected feature areas

Build the screens in a sensible order based on the existing website and the current task.

#### A. Entry and account experience

* App launch and initial loading experience, if required by the existing design.
* Welcome or landing screen.
* Sign-in screen.
* Registration screen.
* Password recovery screens where supported by the website.
* Buyer and seller onboarding, if established by the product.
* Account profile and settings.

Authentication is live (see §14). Do not fake a successful login or create
tokens the backend did not issue.

#### B. Marketplace discovery

* Home screen.
* Search interface.
* Category browsing.
* Request discovery.
* Request details.
* Product and seller previews.
* Relevant filters and sorting.
* Loading, empty, and error states.

#### C. Buyer experience

* Create a buyer request.
* Enter product details, quantity, budget, location, and urgency.
* Preview a request before submission.
* View published requests.
* View incoming offers.
* Compare offers.
* View offer details.
* Select or simulate selecting an offer.
* View orders and order progress.
* Access messages, notifications, and account settings.

#### D. Seller experience

* Seller dashboard.
* Seller profile and storefront.
* Product listings and product media.
* Matching buyer requests.
* Request details.
* Submit and preview an offer.
* Manage submitted offers.
* View orders and order progress.
* Seller subscription and plan screens, where defined by the website.
* Access relevant trust and account information.

#### E. Transaction and support screens

Prepare the UI for:

* Wallet overview.
* Wallet transaction history.
* Escrow status.
* Order fulfilment and delivery progress.
* Buyer-seller conversations.
* Notifications.
* Disputes and supporting evidence.
* Reviews and trust indicators.
* Procurement requests and group demand, when supported by the established product.
* Live product sessions, if included in the website's current scope.

Do not implement every screen at once simply because it appears in this list. Follow the requested task, the existing website, and the approved development sequence.

### Business-flow integrity

Maintain the conceptual order of operations:

Buyer request → seller offers → buyer compares offers → offer selection → order → applicable payment/escrow workflow → fulfilment → delivery confirmation and applicable release process.

The mobile UI must not imply that funds have been received, held, released, refunded, or transferred unless a real, verified backend response eventually establishes that fact.

---

## 9. Demo Data and the Integration Phase

**The integration phase is active (see §27).** The rules below governed the
earlier UI-only phase; they now apply only to the few demo remnants (password
reset copy, legacy fixtures kept for reference). Live screens must use
`src/services/api/` and must not fall back to mock marketplace data.

Before integration the app ran entirely on demo data, and the following rules
kept that data honest. Keep them in mind for any new mock or preview screen:

### Use explicit demo mode

Demonstration data and simulated behavior must be clearly isolated.

For example:

```text
services/
├── api/
│   ├── client.js
│   ├── authService.js
│   ├── requestService.js
│   ├── offerService.js
│   └── orderService.js
└── mock/
    ├── mockRequests.js
    ├── mockOffers.js
    ├── mockOrders.js
    └── mockHandlers.js
```

Only create service files needed by the implemented features. These names illustrate the intended separation; they do not assert that backend endpoints already exist.

### Mock-data rules

* Use realistic Nigerian marketplace examples when sample content is needed.
* Keep sample data in dedicated mock files.
* Mark simulated actions and demo states clearly in the code and, where appropriate, in the UI.
* Never mix mock records silently with records from a live API.
* Do not scatter hardcoded product arrays across multiple screens.
* Do not present fake payment confirmations or fabricated transaction references as real.
* Do not generate pretend authentication tokens.
* Do not claim that an offer, request, message, or order was persisted remotely.
* Use stable demo IDs and predictable sample states.
* Ensure screens have meaningful empty states when no sample data is available.

### Simulated actions

A frontend demonstration may allow a user to preview a form submission, change a local tab, compare offers, or update a temporary demo state.

When a simulated action is used:

1. Keep its logic separate from presentation.
2. Make it clear that the result is local or simulated.
3. Do not label the result as a completed server transaction.
4. Do not simulate a successful payment or a legally meaningful escrow action.
5. Make it possible to replace the mock implementation with an API service later.

### API service layer (current)

Service functions expose clean, consistent interfaces so screens never contain
network logic. `src/services/api/handlers.js` and `chatHandlers.js` call the
documented backend endpoints; `client.js` owns base URL, auth headers, token
refresh, pagination and error mapping.

`backend/api_docs.md` (plus the DRF serializers/urls) is the source of truth for:

* Endpoint paths.
* HTTP methods.
* Request payloads.
* Response structures.
* Pagination.
* Authentication requirements.
* Error responses.
* Permissions.
* Business rules.

Update the service layer to match the documented API rather than forcing the backend to match speculative mobile assumptions.

---

## 10. API Client

The mobile client talks to the live Django backend. Base URL resolution,
headers, refresh and pagination live in `src/services/api/` (see §27).

### API client requirements

When implementing the client structure:

* Centralize the base URL configuration.
* Keep endpoint definitions out of UI components.
* Centralize common request headers and response handling.
* Use `async`/`await` consistently.
* Handle network failures and invalid responses.
* Keep request and response processing separate from screen rendering.
* Make loading and error states straightforward for screens to consume.
* Support request cancellation or safe handling of requests that finish after a screen unmounts when relevant.
* Avoid redundant requests and unnecessary global state.
* Never place private server secrets in the mobile bundle.

`baseConfig.js` sets `API_ENABLED = true`; live requests are expected. Development
and production hosts are distinguished by `.env.local` and the Expo host
fallback (never hardcode a LAN IP in source).

### Configuration

Use a clear development configuration strategy appropriate to the chosen Expo or React Native setup.

* Store non-secret public configuration separately from application logic.
* Keep development and production configuration distinguishable.
* Do not hardcode a developer's private LAN IP or a temporary tunnel URL throughout the source.
* Explain how a developer should configure the API base URL when integration begins.
* Do not embed backend credentials, payment-provider secret keys, or private signing secrets in the mobile application.

---

## 11. React Hooks and State Management

Use React's built-in state tools by default.

### Local state

Use `useState` for simple state such as:

* Input values.
* Selected tabs.
* Search terms.
* Filters.
* Modal visibility.
* Expanded sections.
* Temporary screen-level data.

Use `useReducer` when a screen has multiple related state transitions that become difficult to manage with separate state variables.

### Shared state

Use React Context only when state genuinely needs to be shared across multiple areas, such as:

* Application theme.
* Application-level notification presentation.
* A simple global UI preference.
* A future authentication session, when implemented.

Do not put every screen's state into global context.

Do not introduce an external state-management library without an explicit requirement and a demonstrated need.

### Custom hooks

Use custom hooks for reusable behavior, for example:

* `useRequests`
* `useOffers`
* `useOrders`
* `useNotifications`
* `useFormValidation`

Create these only when they encapsulate real reusable behavior. Avoid creating empty hooks or hooks that merely rename a single line without adding value.

Keep API operations out of presentation components wherever practical.

---

## 12. Forms and Validation

Forms should be simple to use on small screens and consistent with the existing website.

### Form requirements

* Use controlled inputs when they make the form state clearer.
* Reuse common input, label, button, and error-message components.
* Show required fields and validation errors clearly.
* Validate inputs before running local simulation logic.
* Preserve entered values when a user corrects a validation error.
* Use suitable keyboard types and capitalization settings.
* Use appropriate input masking only where required.
* Prevent the keyboard from obscuring important controls.
* Avoid unnecessarily long forms on one screen.
* Use multiple steps only when the business flow justifies them.
* Make the submission and cancellation paths obvious.

### Marketplace-specific validation

For buyer requests, consider:

* Required product or service description.
* Valid positive quantity.
* Budget range, if applicable.
* Location and delivery details where required.
* Optional product images.
* Urgency and request expiry where supported.

For seller offers, consider:

* Offered price.
* Quantity and availability.
* Delivery terms.
* Offer validity where applicable.
* Relevant notes and product evidence.

These are frontend validation concerns only. The backend must independently enforce all authoritative business rules once connected.

---

## 13. Money, Pricing, Wallets, and Escrow

Financial values require special care.

* Treat monetary values from future APIs as decimal strings.
* Never use JavaScript floating-point arithmetic as the authoritative means of calculating money.
* Do not invent platform fees, tax rules, commission rates, exchange rates, or escrow conditions.
* Keep formatting separate from authoritative financial calculations.
* Display currency according to the product's established rules, using Nigerian naira where appropriate.
* Avoid implying that a displayed wallet balance represents real money during demo mode.
* Label demonstration balances and transactions appropriately.
* Do not process real payments during the frontend-only stage.
* Do not store or expose payment-provider secret credentials.
* Do not implement money transfers or escrow release logic in the mobile client.

For a visual-only prototype, use clearly marked sample amounts. When actual monetary arithmetic is required, use decimal-safe representations or integer minor units where the backend contract supports them, with explicit rules for conversion and rounding.

All authoritative balance changes, transaction validation, escrow decisions, and payment verification belong on the backend.

---

## 14. Authentication and Mobile Security

Authentication is live: Simple JWT via `/auth/login/`, `/auth/register/`,
`/auth/token/refresh/` and `/auth/logout/` (see §27).

### Current implementation

* `SessionContext` owns the session; `auth.js` makes the calls.
* Tokens are persisted with **expo-secure-store** through `tokenStore.js`.
* The client refreshes an expired access token once and retries; a failed
  refresh signs the user out.
* Profile data is hydrated from `/auth/profile/`; the buyer/seller role comes
  from the account's `is_buyer` / `is_seller` flags.
* Google sign-in obtains a Google access token on the device (implicit flow, no
  client secret) and exchanges it at `/auth/google/` for the same JWT pair.
* Keep authorization checks on the backend. Do not assume that hiding a button
  prevents unauthorized access.

### Rules

* Never use browser `localStorage`/`AsyncStorage` as a React Native token store.
* Avoid logging tokens, passwords, personal information, or sensitive API responses.
* Handle expired sessions and authentication failures deliberately.
* Do not store unnecessary sensitive user information on the device.
* Follow secure logout and session cleanup behavior (call logout, clear tokens).

---

## 15. Reusable Components

Build a small, consistent component library based on the existing website.

Possible components include:

* `AppButton`
* `AppTextInput`
* `AppText`
* `ScreenContainer`
* `AppHeader`
* `LoadingView`
* `ErrorView`
* `EmptyState`
* `StatusBadge`
* `PriceText`
* `RequestCard`
* `OfferCard`
* `ProductCard`
* `OrderStatus`
* `FormField`
* `ConfirmDialog`

These are examples, not mandatory files. Create only components used by real screens.

### Component rules

* Components should have one clear purpose.
* Reuse design tokens rather than duplicating style values.
* Prefer explicit props and simple interfaces.
* Use clear, consistent naming.
* Keep business logic outside purely presentational components.
* Avoid oversized components that contain navigation, form logic, API calls, and all layout code together.
* Avoid deeply nested component hierarchies without a clear benefit.
* Avoid unnecessary abstraction and premature generalization.

---

## 16. Styling and Responsive Layout

Use native layout systems.

### Layout rules

* Prefer Flexbox for most layouts.
* Use `StyleSheet.create` and shared theme values.
* Use `SafeAreaView` or the project's established safe-area implementation.
* Respect status bars, notches, and device navigation areas.
* Avoid relying on fixed screen dimensions.
* Use `Dimensions` or window-size hooks only when needed.
* Support narrow and wider phones.
* Allow important content to scroll.
* Keep touch targets comfortably usable.
* Avoid excessive nested scroll containers.
* Use `FlatList` for potentially long lists of requests, offers, messages, and transactions.
* Use `ScrollView` for suitable shorter, non-virtualized screen content.
* Ensure images resize appropriately and have suitable fallbacks.

Do not use ordinary web CSS files, CSS Modules, Tailwind classes, Bootstrap classes, or DOM-specific layout behavior in the React Native implementation.

---

## 17. Images, Product Media, and Assets

Reuse the existing website's appropriate assets when practical.

* Preserve the brand logo and relevant product illustrations.
* Store local assets in a predictable location.
* Use the correct image source format supported by React Native.
* Preserve aspect ratios.
* Provide sensible placeholders for missing product images.
* Handle image-loading errors.
* Avoid downloading random images from the internet as permanent product assets.
* Do not commit unnecessarily large image files.
* Do not introduce fonts or icons that conflict with the website's visual identity.

Future camera, gallery, video upload, and live-streaming functionality must be implemented only when the requested feature and chosen native setup support it. Do not simulate a live broadcast or a successful upload as if it were real.

---

## 18. Loading, Error, Empty, and Success States

Every data-driven screen should account for the states relevant to that screen.

### Loading

* Use appropriate loading indicators.
* Avoid blocking the whole app when only one component is loading.
* Avoid indefinite loading states.
* In demo mode, do not introduce artificial delays merely to imitate a slow server unless the task calls for a specific prototype behavior.

### Errors

* Display clear, user-friendly messages.
* Do not expose stack traces or internal implementation details to users.
* Keep diagnostic information in developer logs only when useful and safe.
* Offer retry actions when retrying makes sense.
* Avoid silently swallowing failures.

### Empty states

Examples include:

* No requests yet.
* No offers received.
* No matching requests.
* No orders.
* No messages.
* No notifications.
* No wallet transactions.

Use the website's tone and visual style, and provide an appropriate next action when useful.

### Success states

A success message must accurately describe what occurred.

A local preview is not a published request. A local state update is not a saved order. A simulated payment is not a confirmed payment.

---

## 19. Accessibility and Usability

* Use readable text sizes and sufficient contrast.
* Give interactive elements meaningful accessibility labels.
* Make icons understandable to screen readers.
* Do not communicate important states using color alone.
* Ensure controls have practical touch areas.
* Support keyboard navigation and focus behavior where relevant to the platform.
* Avoid text clipping and truncated critical information.
* Use clear labels instead of relying entirely on placeholder text.
* Keep forms usable when text size or device settings change.
* Ensure confirmation and error messages are understandable.

Accessibility must be considered during component creation rather than added only at the end.

---

## 20. Code Quality and Maintainability

Write production-minded code that remains easy to understand.

* Prefer clear names over abbreviations.
* Keep functions focused.
* Avoid duplicated validation and formatting logic.
* Keep screen components reasonably small.
* Use constants for repeated fixed values.
* Avoid deeply nested conditional expressions.
* Avoid broad exception handling that hides bugs.
* Avoid unused imports, variables, and dependencies.
* Remove temporary debugging output before completing a task.
* Add comments for non-obvious decisions, not for every line.
* Do not add unnecessary design patterns, factories, repositories, or abstraction layers.
* Do not rewrite working code simply to match personal stylistic preferences.
* Preserve existing project conventions when they are sound.

Never claim that a file has been tested, a build has passed, or a feature works unless the relevant check has actually been performed.

---

## 21. Testing and Verification

Verify each meaningful implementation increment.

### Minimum checks

1. Start the application using the existing project setup.
2. Verify that the app launches without fatal errors.
3. Navigate through each implemented screen.
4. Check the major interactive controls.
5. Test forms with valid and invalid inputs.
6. Check empty, loading, and error states.
7. Verify the layout on at least one narrow phone viewport and another practical screen size.
8. Check keyboard behavior and safe-area spacing.
9. Run available lint and test scripts.
10. Run the appropriate platform build or Expo validation when available.
11. Review changed files and ensure the website has not been unintentionally modified.

### Testing priorities

Focus on:

* Navigation.
* Form validation.
* Request and offer display.
* Buyer/seller role-specific behavior.
* Money formatting.
* Status rendering.
* Mock-versus-API separation.
* Error and empty states.
* Prevention of false financial success states.

Do not add a large testing framework solely for appearance. Use the existing setup or introduce additional testing infrastructure only when justified.

---

## 22. Documentation

Keep the mobile project documented as it evolves.

The mobile `README.md` should explain:

* What the mobile application does.
* The framework and setup used.
* How to install dependencies.
* How to start the application.
* How to run available checks.
* The main source directories.
* How the demo data works.
* Which features are still read-only or not implemented.
* How the live API layer is configured (`baseConfig.js`, `.env.local`).
* Which environment configuration will be needed later.
* Any known limitations.

Maintain this `AGENTS.md` when explicit development rules change.

When the Django backend and `api_docs.md` become available, align the service layer and update the documentation to reference the actual API contract.

Do not duplicate the entire backend API specification in the mobile README.

---

## 23. Implementation Workflow

For each requested feature, follow this workflow.

### Step 1: Inspect

Review the relevant website screen, existing mobile files, reusable components, assets, styles, and project instructions.

### Step 2: Plan

Identify the screen, components, navigation, state, demo data, and files that need to change.

Keep the plan proportionate to the task.

### Step 3: Implement

Build the feature with native React Native components and the existing brand system.

Reuse components where appropriate. Keep mock behavior separate from future API integration.

### Step 4: Verify

Run the applicable checks, launch the screen, test the interaction, and compare the visual result against the website.

### Step 5: Review

Check for:

* Unrequested changes.
* Duplicate code.
* Missing states.
* Inconsistent styling.
* Hardcoded data outside the mock layer.
* Accidental network calls.
* False claims of completed backend functionality.
* Broken navigation or forms.
* Missing documentation.

### Step 6: Report

Summarize:

* What was implemented.
* Which files were added or changed.
* What was tested.
* Any checks that failed or could not be run.
* Any remaining limitations.
* Whether the implementation is still UI-only or has explicitly entered an approved integration phase.

Do not describe an unverified implementation as complete.

---

## 24. Recommended Development Order

Follow the website's actual screens and the agreed project sequence. The following is a suggested order, not permission to build every feature at once.

1. Inspect the website and extract the mobile design system.
2. Initialize or verify the React Native application in `mobile/`.
3. Establish the shared theme and reusable UI components.
4. Implement application entry and navigation.
5. Build the home and marketplace discovery screens.
6. Implement authentication UI.
7. Build buyer request creation and request listing screens.
8. Build seller request discovery and offer submission screens.
9. Build offer comparison and selection UI.
10. Build buyer and seller dashboards.
11. Build order status and fulfilment screens.
12. Build messaging and notification screens.
13. Build wallet and escrow presentation screens in demo mode.
14. Build profile, storefront, subscription, and other approved supporting screens.
15. Prepare and verify the future API service contracts.
16. Test, refine visual consistency, and document the application.

Prioritize a working, visually consistent slice of the marketplace before building many disconnected screens.

---

## 25. Definition of Done

A requested feature is complete only when all applicable criteria are satisfied.

* It is implemented inside the correct mobile project.
* It follows the existing website's visual identity.
* It uses native React Native components.
* It follows the established navigation and architecture.
* It uses shared components and theme values where appropriate.
* Its UI behavior works in frontend-only mode.
* Its mock data and simulated actions are clearly separated from real service logic.
* It does not call undocumented backend endpoints.
* It does not falsely represent a transaction or remote operation as completed.
* It handles relevant loading, empty, validation, and error states.
* It has been tested to the extent possible in the available environment.
* No unrelated files have been changed unnecessarily.
* Documentation is updated when required.
* The final report accurately states what was and was not verified.

---

## 26. Final Instruction to the Coding Agent

Act as a careful React Native engineer working on an existing product, not as an agent creating a new marketplace from scratch.

Inspect before editing. Reuse before rebuilding. Follow the existing website before inventing design decisions. Use native components while preserving the brand. Keep the frontend independent of the Django backend until integration is explicitly authorized.

Prefer the smallest maintainable solution that correctly implements the requested feature.

**The immediate goal is a mobile app that looks and behaves like the mobile experience of the existing Reverse E-Commerce website, with a clean architecture ready for the future Django REST Framework backend.**

---

## 27. Project-Specific Conventions (actual setup)

This section records how *this* `mobile/` project is actually configured. Where
the generic guidance above (e.g. the §6 example tree, or §2's "not TypeScript")
differs from the repository, follow what is written here.

- **Framework:** Expo (SDK 58) with **Expo Router** (file-based routing). The
  entry point is `expo-router/entry` (see `package.json` `main`), not `App.js`.
  There is no `App.js`.
- **Routing root:** routes live under `src/app/`, not `src/screens/`. Each file
  is a route; `_layout.jsx` files define navigators. New screens are added as
  files there and registered in `src/app/_layout.jsx` (`SCREENS`) when they
  need a titled stack header.
- **Language:** application source is **JavaScript + JSX only**. `typescript`,
  `@types/react`, `tsconfig.json` and `expo-env.d.ts` exist only as Expo's
  generated typing scaffold (and for editor tooling); do **not** author `.ts`/
  `.tsx` application code or convert screens to TypeScript.
- **Navigation model:** one root `Stack` (`src/app/_layout.jsx`) plus a
  bottom-tab group under `src/app/(tabs)/`. The custom tab bar is
  `src/components/layout/BottomTabBar.jsx`, driven by `src/navigation/tabs.js`
  (`TABS`). The bar has five evenly spaced slots for both roles: sellers see
  Dashboard, Wallet, Notifications, Chat, Profile; buyers replace the Profile
  slot with the website's centre **+** action (`POST_DEMAND_ACTION`, a raised
  primary circle) that pushes `/buyer-requests/create`, and reach Profile from
  the drawer instead. The bar navigates with `router.navigate(item.href)` (not
  `navigation.navigate(name)`), so it cannot throw when a route is hidden or the
  navigator state is still restoring. The
  older tab routes (My Posts, Offers, Orders, Messages) stay registered with
  `href: null` for the drawer and existing links. Wallet, notifications and the
  chat list live inside `(tabs)/` so they keep the bar; `chat/[id]` remains a
  root-stack detail screen with its own header. The drawer
  (`src/components/layout/SideMenu.jsx`, driven by `src/navigation/sideMenu.js`)
  mirrors the website sidebar's order and adds **Wallet** for both roles (the
  website sidebar has no wallet entry). Its account block renders the real
  session user (name, email, avatar → Profile); signed-out visitors get
  **All Demands** plus a **Sign in** row, because `Stack.Protected` removes the
  other routes for them.
- **Role/session state:** `src/context/SessionContext.jsx` owns the live JWT
  session (`useSession()` → `user`, `role`, `isBuyer`, `isSeller`, `setRole`,
  `login`, `register`, `googleLogin`, `logout`, `refreshUser`). The role is
  derived from the account's `is_buyer` / `is_seller` flags; accounts with both
  can switch. The user is mirrored into `src/services/api/currentUser.js` for
  handler-level presentation fields only (never authorization).
- **Authentication:** live Simple JWT. `src/services/api/auth.js` calls
  `/auth/register|login|google|token/refresh|logout|profile/`; `tokenStore.js`
  persists tokens with **expo-secure-store**. `client.js` refreshes once on
  `401` and retries, then clears the session if refresh fails.
- **Google sign-in:** `useGoogleSignIn` (`src/hooks/`) runs Google's implicit
  OAuth flow with `expo-auth-session` and returns the Google **access token**,
  which `SessionContext.googleLogin(token, role?)` posts to `/auth/google/`.
  It calls `WebBrowser.maybeCompleteAuthSession()` at module scope — without it
  the native redirect never completes. Client IDs and scopes live in
  `src/services/googleAuth.js`: the default is the website's **web** client,
  overridable with `EXPO_PUBLIC_GOOGLE_CLIENT_ID` / `_IOS_CLIENT_ID` /
  `_ANDROID_CLIENT_ID` / `_REDIRECT_URI`. Native builds must use an OAuth client
  of the matching platform type (a web client only works in a browser), with
  the reversed client ID (`com.googleusercontent.apps.<id>:/oauthredirect`) as
  the redirect. `app.config.js` derives and registers those reversed IDs in
  `expo.scheme` from the configured client IDs, so `app.json` needs no manual
  edit. **Expo Go cannot complete Google sign-in** (it can only receive its own
  `host.exp.Exponent` scheme), so `useGoogleSignIn` throws an explanatory error
  there and when a native client ID is missing, instead of opening a browser
  that ends in `redirect_uri_mismatch`. Detect Expo Go with
  `Constants.appOwnership === 'expo'` only: `executionEnvironment ===
  'storeClient'` and `expoGoConfig != null` are also truthy in development
  builds and produced false "needs a development build" errors. Never add a
  Google client secret to the app.
- **Services:** `src/services/api/` is the live integration layer:
  `handlers.js` (marketplace, wallet, notifications, disputes, profiles),
  `chatHandlers.js` (conversations/messages), `client.js` (fetch wrapper,
  pagination, errors), `baseConfig.js` (base URL, `API_ENABLED = true`).
  Screens import these handlers directly. `src/services/mock/` is legacy
  demo/fixture code; it is no longer used for marketplace data (only
  password-reset copy in `mockAuth.js` and chat helper constants).
- **API base URL:** override with `EXPO_PUBLIC_API_BASE_URL` in `.env.local`;
  otherwise derive the host from Expo's `hostUri` + port `8000`, falling back to
  `http://localhost:8000/api`. Never hardcode a LAN IP in source. Django must
  run on `0.0.0.0:8000` for a physical phone.
- **Shared imports:** import components from the barrel `../components`
  (`src/components/index.js`). Components are presentation-only; keep
  navigation, service calls, and business rules in screens/services.
- **Styling:** use `StyleSheet.create` with `src/theme/` tokens (`colors`,
  `spacing`, `typography`, `radii`, `shadows`). Page shells should use
  `ScreenContainer`.
- **Money:** render with `PriceText` / `formatCurrency`; treat API amounts as
  decimal strings. Never do authoritative money arithmetic in the client.
- **Wallet funding/withdrawal (live):** `src/app/wallet.jsx` calls
  `POST /wallet/deposit/` with `amount` and (on native) `return_url` — the app
  deep link the API stores on the deposit so Paystack's callback can send the
  browser back to the app. Native opens the checkout with
  `WebBrowser.openAuthSessionAsync(authorization_url, return_url)`; web opens a
  tab and cannot receive the redirect. The callback redirect is only a signal to
  confirm: the screen reads `deposit`/`reference` from the deep link (and also
  handles a cold-start link via `Linking.getInitialURL`) and calls
  `POST /wallet/verify/`. Withdrawals post `amount`, `bank_code`,
  `account_number`, `account_name` to `POST /wallet/withdraw/`. Bank codes live
  in `src/constants/banks.js` (same list as the website). The scheme must stay
  registered in `app.json` (`mobile`); in Expo Go the return URL is the
  `exp://…/--/wallet` link instead. The API hands the browser back with a `302`
  on iOS and a script-redirect HTML page elsewhere — iOS
  `ASWebAuthenticationSession` only closes the checkout for a real HTTP
  redirect, so do not replace that branch with JavaScript. **Never assume a
  redirect proves payment** —
  `deposit=pending` and a 400 from verify both mean "not settled", not
  "failed", and `abandoned` is not terminal because the checkout stays payable.
  A verify that Paystack has not settled returns 400 and keeps the deposit
  `pending`, so keep a "not confirmed yet" card (check status / re-open checkout
  / dismiss) instead of showing a success state. Only a terminal
  `failed`/`reversed` drops the card, because that reference can never be
  credited. The sheet may only say "Deposit confirmed" after `verify` returned a
  credited wallet. Verification is idempotent.
- **Disputes (live):** `src/app/disputes.jsx` (list + "Raise a dispute"),
  `disputes/new.jsx` (order picker when no `orderId`, then reason +
  description) and `disputes/[id].jsx` (status, admin notes, evidence). The
  eligibility check in `src/constants/disputes.js` mirrors
  `DisputeListCreateView` (escrow `verification_pending`/`funded`/`locked`,
  order not `completed`/`cancelled`/`refunded`); the backend stays
  authoritative and its error messages are shown as-is. Evidence goes through
  `uploadDisputeEvidence` as `multipart/form-data` — a real `File` on web, and
  on a phone a `file://` asset streamed by `expo-file-system` — with the
  website's limits (5 files per participant, 2 MB each). Evidence is attached
  from the dispute page rather than the creation form so a failed upload cannot
  leave a half-made dispute. Nothing in the app can resolve a dispute or move
  escrow.
- **Order/escrow lifecycle (live):** `src/app/orders/[id].jsx` drives verify →
  fund → lock → ship → deliver → release → seller-confirm through
  `runOrderAction` (`src/services/api/handlers.js`), plus buyer delivery details
  via `updateOrderDetails` (`PATCH /orders/{id}/update/`, `pending_payment`
  only). The action set comes from `src/utils/orders.js`, which mirrors the
  backend state machine for presentation only; the server stays authoritative
  and returns 404/403 on a role/status mismatch. Each action POSTs with no body and
  replaces the local order with the returned `OrderSerializer`, so a success
  notice only appears after the API confirmed the transition. A fund failure
  carrying `{ detail, balance, required, shortfall }` shows the backend's
  numbers with an "Add money to wallet" link — never client-computed money.
  `ConfirmDialog` gates every action; destructive ones use `variant: 'danger'`.
  Reuse `components/marketplace/OrderDetailsSheet.jsx` (mount it only while
  open, so its fields initialise from the current order without effects).
- **Honest limitations:** dispute *resolution* stays admin-only, and
  carrier/tracking fields are not exposed by the order serializer. Request-image
  upload, offer attachments, avatars and chat attachments **are** implemented
  through the documented multipart endpoints (`src/services/api/uploads.js`
  normalises picker output and MIME type; `apiClient.upload()` streams native
  `file://` assets with `expo-file-system` in `nativeUpload.js` because React
  Native's FormData/XHR bridge rejected them on Android with "Network request
  failed"; web and `content://` URIs still use FormData. Chat attachment URLs
  are resolved to absolute URLs in `chatHandlers.decorateMessage`). Dispute
  creation and evidence upload/deletion **are** implemented (`POST /disputes/`,
  `POST /disputes/{id}/evidence/`, `DELETE /dispute-evidence/{id}/` with
  `expo-image-picker` + `expo-document-picker`, 5 files per user / 2 MB each).
  The native upload transport and the interactive escrow flow have not been run
  on a physical device/emulator. Show an explicit notice instead of faking
  success. Read-only API data must be labelled read-only.
- **IDs and keys:** API ids are numbers; use `String(id)` for React keys and for
  comparisons between route params and response ids.
- **Pagination:** DRF list endpoints use `PAGE_SIZE = 20`; use
  `apiClient.getAllPages`. Only conversation pagination honours `page_size`.
- **Scripts:** `npm run start|android|ios|web` (`expo start` variants),
  `npm run lint` (`expo lint`), `npm run reset-project`. There is **no test
  script**. For an offline bundle sanity check use
  `node_modules/.bin/expo export --platform android --output-dir dist`. (On some
  Windows installs lint fails early with a `unrs-resolver` native-binding error;
  that is an environment issue, fixable by reinstalling dependencies.)
- **Do not** add external state-management or UI-kit libraries, introduce
  TypeScript to the app source, invent endpoints, or regress screens to mock
  data.
