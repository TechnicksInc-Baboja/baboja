# Frontend Upgrade — v2

A visual refresh of the whole product: **main page, client area and admin area**.
No feature, route, API call or component behaviour was removed or changed — this is a
presentation-only upgrade.

## What changed (2 files)

| File | Change |
|---|---|
| `frontend/src/styles/design-system.css` | **New.** A single cohesive override layer (~1,170 lines) loaded after `global.css`. |
| `frontend/src/main.jsx` | One added import line: `import './styles/design-system.css'` |

Everything else in the project is byte-identical to v1.

## Design system

- **Tokens re-declared on `:root`** — richer brand orange (`#F25C2A`), a cooler neutral
  ink scale, a 5-step elevation scale, softer radii (6→26px), motion easings and a
  dedicated dark-sidebar palette. Downstream components inherit these automatically.
- **Typography** — Inter-first stack, tighter display letter-spacing, tabular numerals.
- **Accessibility** — consistent `:focus-visible` ring on every interactive element,
  `prefers-reduced-motion` support, refined scrollbars, `accent-color` on checkboxes.

## App shell

- **Sidebar** — deep navy gradient, glowing active indicator, glassy promo card,
  refined nav badges and user block.
- **Header** — sticky frosted-glass bar with a soft hairline shadow.
- **Bottom nav (mobile)** — frosted bar with a raised gradient FAB.
- **Page body / right panel** — calmer spacing and a clean bordered panel.

## Main page (All Demands / Feed)

- Page title/subtitle hierarchy, **segmented pill tabs** with a gradient active state.
- Filter selects and the list/grid toggle restyled with focus rings.
- **Demand cards** — larger radius, layered hover elevation, pill-shaped meta chips,
  gradient "View details" CTA, tinted footer action bar.
- Right-panel category cards with hover states and a gradient "new demand" banner.

## Client area

- **Dashboard** — KPI cards with a gradient top-accent on hover, refined stat cards,
  segmented dashboard tabs, polished chart cards.
- **Offers / Orders / Requests** — shared page-header treatment and gradient primary CTA.
- **Wallet** — gradient-tinted overview card, pill chips, polished promo and action cards,
  refined transaction-detail modal.
- **Profile** — ringed avatar, refined trust bar, hover rows, gradient save button.
- **Chat** — gradient sent bubbles, rounded composer, polished day dividers and banners.
- **Auth (Login / Register)** — branded gradient + grid backdrop, glassy elevated card,
  refined inputs, social buttons and icon badge.

## Admin area

- **Dark hero headers** across every admin page — radial brand glow over a navy gradient.
- **KPI cards** with gradient top-accent on hover; refined chart and activity cards.
- **Tables** — sticky uppercase headers, zebra-free hover rows, consistent cell rhythm,
  pill badges, rounded card container. Applied uniformly to users, orders, escrows,
  disputes, wallets, risk, staff, audit, analytics, matching and settings.
- **Toolbars** — gradient primary buttons, focus-ringed search inputs and filter selects.

## Verification

- `npm run build` — ✅ passes (Vite 8, 8.2s)
- `npx oxlint` — ✅ 0 warnings, 0 errors (319 files)
- `npx vitest run` — ✅ **52 files / 266 tests passed**
- Visual check at 1440×900 and 390×844 across main page, dashboard, offers, orders,
  wallet, profile, login, and 8 admin pages.

> **Note on `node_modules`:** the v1 zip bundled a Windows-built `node_modules` that
> cannot run on Linux (missing native rolldown binding, incompatible `undici`).
> This package ships clean source — run `npm install` in `frontend/` before building.
> Tests require Node ≥ 22.19 (jsdom's `undici` dependency); Node 24 is recommended.
