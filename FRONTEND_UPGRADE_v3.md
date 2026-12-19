# Frontend Upgrade — v3

**Scope:** presentation only. No feature, route, API call, permission rule or
piece of business logic was changed. Every v2 rule is still in place; v3 adds a
second stylesheet on top of it.

---

## 1. What changed

### 1.1 New stylesheet — `src/styles/design-system-v3.css`

Loaded in `src/main.jsx` immediately after `design-system.css`:

```js
import './styles/global.css'
import './styles/design-system.css'
import './styles/design-system-v3.css'   // ← new
import './styles/stories.css'
```

It is purely additive. It re-declares the design tokens (same brand hue, richer
ramp) and then refines the surfaces the app already renders. Nothing is deleted
from `design-system.css`.

**Token layer**
- Cooler, deeper ink ramp (`--ink-900 … --ink-600`) and a wider grey ramp.
- A real elevation ladder: `--shadow-xs` → `--shadow-xl`, plus `--shadow-float`,
  `--shadow-brand`, `--shadow-brand-lg`.
- Softer radii (`--radius-xs` 7px → `--radius-3xl` 34px).
- Motion tokens: `--ease-out`, `--ease-spring`, `--dur-fast/base/slow`.
- Gradient tokens: `--grad-brand`, `--grad-brand-soft`, `--grad-ink`,
  `--grad-sheen`.

**App shell**
- Layered canvas: warm brand bloom top-left, cool indigo bloom top-right.
- Sidebar: dark mesh gradient, glowing active rail, glassy promo card.
- Header: frosted glass (`backdrop-filter`), hairline border, soft inner light.
- Bottom nav: frosted, pill-shaped active state, floating gradient FAB.

**Main page (All Demands / feed)**
- Segmented pill tabs with a gradient active state.
- Demand cards: 28px radius, layered shadow, 3px lift on hover, slow image zoom,
  pill-shaped detail chips that warm up on hover, gradient footer CTA.
- Right panel cards lift and warm on hover.

**Client area**
- Welcome banner: mesh gradient with a brand bloom.
- KPI cards: gradient top rule revealed on hover, icon tilt, tabular numerals.
- Quick actions, recent activity, top categories, monthly bars, order-status
  breakdown all get consistent hover/active treatment.
- Offers / Orders / Wallet / Profile / Chat / Auth pages: unified card radii,
  elevation, gradient CTAs with a sheen sweep, refined inputs and focus rings.
- Escrow timeline: glowing active step.
- Wallet overview: mesh gradient card; promo card on the dark ink gradient.

**Admin area**
- Every admin hero header (dashboard, users, staff, audit, analytics, escrows,
  wallets, disputes, discovery, matching engine, categories, settings) becomes a
  dark mesh-gradient panel with a masked grid overlay and a brand bloom.
- KPI cards: gradient top rule on hover, icon tilt, tabular numerals.
- Tables: sticky uppercase headers on a subtle gradient, hairline row dividers,
  hover row with a brand accent bar on the left, pill badges, refined pagination.
- Toolbars, search fields, filter selects, drawers and bulk bars unified.

**Accessibility & motion**
- One consistent `:focus-visible` ring across links, buttons, inputs and
  `[tabindex]` elements.
- `prefers-reduced-motion` disables every animation, transition and hover
  transform.
- `text-wrap: balance` on display headings; tabular numerals in tables and KPIs.

---

### 1.2 Logo assets wired in

Three images already shipped in `public/` but were referenced nowhere. They are
now used, with no behavioural change:

| Asset | Where it is used |
|---|---|
| `public/logo-main.png` | **Web preloader** (`#app-preloader` in `index.html`) and **mobile splash screen** (`#app-splash`) |
| `public/logo-collapse.png` | **Collapsed sidebar** — replaces the hamburger icon inside the existing `.sb-toggle` button |
| `public/favicon.png` | **Web favicon** (`<link rel="icon">` in `index.html`) |

**`index.html`**
- `<link rel="icon" type="image/png" href="/favicon.png" />` added.
- `#app-preloader` markup + inline CSS: shows `logo-main.png` with a spinner,
  painted before the JS bundle so there is no white flash.
- `#app-splash` markup + inline CSS: shows `logo-main.png` with a progress bar.
  A tiny inline script shows it only when `(max-width: 900px)` matches **and**
  `sessionStorage.rd_splash_seen` is not set — so it appears once per session on
  phones, never on desktop.

**`src/main.jsx`**
- `DismissBootPreloader` now fades out **both** the preloader and the splash on
  first mount, removes them from the DOM, and sets `rd_splash_seen`. It is the
  same component that already dismissed the v2 preloader — no new lifecycle.

**`src/components/Sidebar/index.jsx`**
- The hamburger `<Menu>` icon gets `className="sb-toggle-icon"`.
- `<img className="sb-logo-mark" src="/logo-collapse.png" />` is placed **inside**
  the existing `.sb-toggle` button. When the sidebar is collapsed the CSS hides
  the hamburger and shows the mark; the button keeps its `onClick={toggleSidebar}`
  and its `aria-label="Toggle sidebar"`, so it stays fully clickable and
  keyboard-accessible. Expanded, the mark is hidden and the wordmark returns.

**`src/components/Header/index.jsx`**
- The mobile-only `.mh-logo-mobile` wordmark now renders
  `<img className="mh-logo-img" src="/logo-main.png" />` instead of the two text
  spans. Same wrapper, same `aria-hidden`, same responsive visibility.

---

## 2. Verification performed

- `npm run build` — passes (2.35 s, no errors).
- Rendered and visually inspected against the running app:
  - Main page (desktop, full page)
  - Client dashboard (desktop, full page)
  - Client offers page (desktop, full page)
  - Admin dashboard (desktop, full page)
  - Admin users table (desktop, full page)
  - Main page at 390 × 844 (mobile)
  - Mobile splash screen with `logo-main.png`
  - Sidebar collapsed (mark visible, 44 × 44 toggle) and expanded (wordmark
    visible, hamburger back) — both states confirmed via computed styles.
- `npx vitest run` fails with 52 jsdom/undici environment errors. **This is
  pre-existing**: the untouched v2 project fails identically in this sandbox.
  It is a Node/jsdom incompatibility, not a regression from this change.

---

## 3. Files touched

```
frontend/index.html                          favicon, preloader, splash
frontend/src/main.jsx                        v3 stylesheet import, splash dismissal
frontend/src/styles/design-system-v3.css     NEW — the v3 layer
frontend/src/components/Sidebar/index.jsx    collapsed logo mark
frontend/src/components/Header/index.jsx     mobile header logo
FRONTEND_UPGRADE_v3.md                       this file
```

No other file was modified. `design-system.css` is byte-identical to v2.
