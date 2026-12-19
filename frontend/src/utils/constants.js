/**
 * constants.js — Application-wide constants.
 * Import named exports directly to enable tree-shaking.
 *   import { ROUTES, CATEGORY_STYLES } from '../utils/constants'
 */

// ── Route paths ────────────────────────────────────────────────────
export const ROUTES = {
  HOME:           '/',
  DASHBOARD:      '/dashboard',
  LOGIN:          '/login',
  REGISTER:       '/register',
  FORGOT_PASSWORD:'/forgot-password',
  RESET_PASSWORD: '/reset-password/:uid/:token',
  BUYER_REQUESTS:       '/buyer-requests',
  CREATE_BUYER_REQUEST: '/buyer-requests/create',
  BUYER_REQUEST_DETAIL: '/buyer-requests/:id',
  OFFERS:         '/offers',
  CREATE_OFFER:   '/offers/create',
  OFFER_DETAIL:   '/offers/:id',
  ORDERS:         '/orders',
  ORDER_DETAIL:   '/orders/:id',
  DISPUTES:       '/disputes',
  DISPUTE_DETAIL: '/disputes/:id',
  WALLET:         '/wallet',
  MESSAGES:       '/messages',
  CHAT:           '/chat',
  NOTIFICATIONS:  '/notifications',
  PROFILE:        '/profile',
  FOLLOWERS:      '/followers',
  BROWSE_DEMANDS: '/browse',
  EXPLORE:        '/explore',
  REELS:          '/reels',
  RECOMMENDATIONS: '/recommendations',
  SELLER_PROFILE: '/sellers/:id/profile',
}

// ── Category badge display styles ──────────────────────────────────
export const CATEGORY_STYLES = {
  'Office Furniture':       { bg: '#F0FDF4', color: '#16a34a' },
  'Electronics':            { bg: '#EFF6FF', color: '#2563eb' },
  'Industrial Supplies':    { bg: '#FFFBEB', color: '#d97706' },
  'Printing & Stationery':  { bg: '#FAF5FF', color: '#7c3aed' },
  'Packaging':              { bg: '#FFF0EB', color: '#FF6B35' },
  'IT & Software':          { bg: '#F0FDF4', color: '#16a34a' },
  'Services':               { bg: '#F8F9FA', color: '#6C757D' },
  'Other':                  { bg: '#F1F5F9', color: '#475569' },
}

// ── Pagination ─────────────────────────────────────────────────────
export const PAGE_SIZE = 20

// ── localStorage keys ──────────────────────────────────────────────
export const STORAGE_KEYS = {
  AUTH_TOKEN:    'rd_access_token',
  SIDEBAR_STATE: 'rd_sidebar_open',
}

// ── App meta ───────────────────────────────────────────────────────
export const APP_NAME    = 'BuyerDriven'
export const APP_VERSION = '1.0.0'
