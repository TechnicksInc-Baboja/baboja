# ReverseEcommerce Frontend — Agent Guidelines

## Project Overview
Reverse Ecommerce Marketplace where **buyers post demands** and **sellers respond with offers**.
Built with React 19 + Vite 8 + React Router v6 + Lucide icons.

---

## Architecture

```
src/
├── components/          ← Shared UI (Layout, Sidebar, Header, modals)
│   ├── Layout/          ← App shell: Sidebar + Header + <Outlet />
│   ├── Sidebar/         ← Drawer nav using NavLink (React Router)
│   ├── Header/          ← Top bar (reads useApp() — no props needed)
│   └── modals/          ← Modal components (CategoryModal, etc.)
│
├── pages/               ← One folder per route
│   ├── AllDemands/      →  /             (homepage — public demand browse)
│   ├── Dashboard/       →  /dashboard    (authenticated user dashboard)
│   ├── Login/           →  /login        (no Layout)
│   ├── Register/        →  /register     (no Layout)
│   ├── BuyerRequests/   →  /buyer-requests
│   ├── Offers/          →  /offers
│   ├── Orders/          →  /orders
│   ├── Wallet/          →  /wallet
│   ├── Messages/        →  /messages
│   ├── Notifications/   →  /notifications
│   └── Profile/         →  /profile
│
├── context/
│   └── AppContext.jsx   ← sidebarOpen + categoryModal + user (useApp hook)
│
├── hooks/
│   ├── useSidebar.js    ← sidebar-scoped wrapper around useApp()
│   └── useApi.js        ← generic data-fetching hook
│
├── services/            ← API call modules (all use src/services/api.js)
│   ├── api.js           ← Base Fetch wrapper (get/post/put/patch/del)
│   ├── authService.js   ← Auth endpoints
│   └── demandsService.js← Demands CRUD + bids
│
├── utils/
│   ├── constants.js     ← ROUTES, CATEGORY_STYLES, STORAGE_KEYS
│   └── helpers.js       ← formatCurrency, timeAgo, truncate, clsx
│
├── styles/
│   └── global.css       ← All CSS (variables → reset → components → pages)
│
├── router.jsx           ← createBrowserRouter() — all route definitions
└── main.jsx             ← RouterProvider + AppProvider entry
```

---

## Key Rules for Agents

### Adding a New Page
1. Create `src/pages/PageName/index.jsx`
2. Add the route in `src/router.jsx` under the Layout children
3. Add a nav item in `src/components/Sidebar/index.jsx` NAV_ITEMS array
4. Add the path constant to `src/utils/constants.js` ROUTES object

### Adding a New API Call
1. Add the method to the relevant service in `src/services/`
2. Use only the helpers from `src/services/api.js` (get, post, put, patch, del)
3. Never call `fetch()` directly
4. Document the endpoint, parameters, and return type in JSDoc

### State Management
- **Global state**: Use `AppContext` via `useApp()` hook
- **Local state**: Use `useState` inside the component
- **Server state**: Use `useApi(serviceFn)` hook
- Do NOT add new context providers without good reason

### CSS Rules
- All styles live in `src/styles/global.css`
- Use existing CSS variables from `:root` (`--primary`, `--secondary`, etc.)
- Use BEM-like class naming: `component-name`, `component-name__element`, `component-name--modifier`
- 8px spacing base: `8px`, `16px`, `24px`, `32px`, `48px`, `64px`

### API Service Documentation Standard
Every service function MUST have JSDoc with:
```js
/**
 * Brief description.
 * @param  {Type} paramName  Description
 * @returns {Promise<ReturnType>}
 */
```

### Design Tokens (from global.css :root)
| Token              | Value       | Usage               |
|--------------------|-------------|---------------------|
| `--primary`        | `#FF6B35`   | CTAs, active states |
| `--secondary`      | `#2C3E50`   | Headings, dark text |
| `--primary-light`  | `#FFF0EB`   | Active nav bg       |
| `--border`         | `#E5E7EB`   | Card borders        |
| `--radius-sm`      | `6px`       | Inputs, buttons     |
| `--radius-md`      | `10px`      | Cards               |
| `--radius-lg`      | `14px`      | Modals              |
| `--sidebar-full`   | `210px`     | Expanded sidebar    |
| `--sidebar-mini`   | `64px`      | Collapsed sidebar   |

---

## Environment Variables
```
VITE_API_BASE_URL   Base URL for backend API (default: http://localhost:8000/api)
VITE_GOOGLE_CLIENT_ID  Google OAuth web client ID (falls back to the bundled default)
```

---

## Running the Project
```bash
npm run dev      # Start dev server at http://localhost:3000 (strictPort)
npm run build    # Production build
npm run lint     # Lint with oxlint
```

---

## Google Sign-In Origin (important)

Login and Register use the Google Identity Services popup (`useGoogleLogin`
from `@react-oauth/google`, implicit flow). Google validates the **page
origin** against the OAuth client's *Authorized JavaScript origins*; an
unregistered origin fails inside the popup with `origin_mismatch` and no token
is ever returned.

- `http://localhost:3000` is registered for the client, so `vite.config.js`
  pins `server.port: 3000` + `strictPort: true`. Never let the dev server drift
  to another port (3001, 5173, …) — that origin is not authorized.
- The config file must stay named `vite.config.js`: Vite only auto-loads
  `vite.config.{js,mjs,ts,cjs,mts,cts}`, so a `vite.config.jsx` is silently
  ignored (which is how the port drift happened).
- For any other deployment origin (staging/production), add it under Google
  Cloud Console → APIs & Services → Credentials → OAuth 2.0 Client IDs →
  Authorized JavaScript origins.

