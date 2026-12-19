// Extracted from the website's latest design tokens in
// frontend/src/styles/design-system-v3.css plus inline component colors
// repeated across the site (status badges, escrow actions).
// The website is the source of truth — do not invent new brand colors.

export const colors = {
  primary: '#F2592B',
  primaryDark: '#D8451A',
  primaryLight: '#FFF2EC',
  secondary: '#0E1524',
  amber: '#F59E0B',
  white: '#FFFFFF',
  border: '#E4E8F0',
  warmCard: ['#FFF0EB', '#FFE4D6'],

  gray: {
    50: '#F6F7FA',
    100: '#EFF1F6',
    200: '#E4E8F0',
    300: '#CFD5E1',
    400: '#9BA4B4',
    500: '#737D8E',
    600: '#545E6E',
    700: '#3B4453',
    800: '#262E3B',
    900: '#131A24',
  },

  // Semantic status colors (from .df-badge--status-* and escrow styles)
  success: '#16A34A',
  successDark: '#15803D',
  successBg: '#F0FDF4',
  successAlt: '#059669',
  successAltBg: '#ECFDF5',
  info: '#2563EB',
  infoBg: '#EFF6FF',
  warning: '#D97706',
  warningBg: '#FEF3C7',
  danger: '#DC2626',
  dangerDark: '#B91C1C',
  dangerBg: '#FEF2F2',

  // Escrow / order action colors (from .esc-btn--*)
  escrow: {
    fund: '#F2592B',
    release: '#16A34A',
    lock: '#7C3AED',
    ship: '#2563EB',
    receive: '#0D9488',
    review: '#F59E0B',
    verify: '#059669',
    dispute: '#DC2626',
  },

  // User avatar gradient (from .sb-user-avatar)
  avatar: {
    start: '#667EEA',
    end: '#764BA2',
  },

  // Badge fg/bg maps — copied verbatim from the website's inline maps
  // (frontend DemandCard/MarketplaceCard URGENCY_STYLES/STATUS_STYLES and
  // frontend/src/utils/constants.js CATEGORY_STYLES). No new colors invented.

  urgency: {
    urgent: { bg: '#FEF2F2', color: '#DC2626', label: 'Urgent' },
    high: { bg: '#FFF7ED', color: '#EA580C', label: 'High' },
    medium: { bg: '#FFFBEB', color: '#D97706', label: 'Medium' },
    low: { bg: '#F0FDF4', color: '#16A34A', label: 'Low' },
  },

  requestStatus: {
    open: { bg: '#F0FDF4', color: '#16A34A', label: 'Open' },
    matched: { bg: '#EFF6FF', color: '#2563EB', label: 'Matched' },
    accepted: { bg: '#FFF7ED', color: '#EA580C', label: 'Accepted' },
    completed: { bg: '#F0FDF4', color: '#059669', label: 'Completed' },
    cancelled: { bg: '#FEF2F2', color: '#DC2626', label: 'Cancelled' },
  },

  // Owner-listing status pills — copied verbatim from the website's
  // OWNER_STATUS_STYLES in frontend BuyerRequests/OwnerPostCard.jsx.
  // (`expired`/`draft` are not reachable in this phase and are omitted.)
  ownerStatus: {
    active: { bg: '#F0FDF4', color: '#16A34A', label: 'Active' },
    in_negotiation: { bg: '#EFF6FF', color: '#2563EB', label: 'In Negotiation' },
    hidden: { bg: '#F1F5F9', color: '#64748B', label: 'Hidden' },
    completed: { bg: '#F0FDF4', color: '#059669', label: 'Completed' },
    cancelled: { bg: '#FEF2F2', color: '#DC2626', label: 'Cancelled' },
  },

  category: {
    'Office Furniture': { bg: '#F0FDF4', color: '#16a34a' },
    'Electronics': { bg: '#EFF6FF', color: '#2563eb' },
    'Industrial Supplies': { bg: '#FFFBEB', color: '#d97706' },
    'Printing & Stationery': { bg: '#FAF5FF', color: '#7c3aed' },
    'Packaging': { bg: '#FFF2EC', color: '#F2592B' },
    'IT & Software': { bg: '#F0FDF4', color: '#16a34a' },
    'Services': { bg: '#F8F9FA', color: '#6C757D' },
    'Other': { bg: '#F1F5F9', color: '#475569' },
  },

  // Offer status pills — copied verbatim from the website's
  // OFFER_STATUS_STYLES in frontend BuyerRequestDetail.jsx / OwnerOfferCard.jsx.
  offerStatus: {
    pending: { bg: '#FFFBEB', color: '#D97706', label: 'Pending' },
    accepted: { bg: '#F0FDF4', color: '#16A34A', label: 'Accepted' },
    rejected: { bg: '#FEF2F2', color: '#DC2626', label: 'Rejected' },
    withdrawn: { bg: '#F1F5F9', color: '#64748B', label: 'Withdrawn' },
    expired: { bg: '#F1F5F9', color: '#64748B', label: 'Expired' },
  },

  // Order status pills — copied verbatim from the website's
  // ORDER_STATUS_STYLES in frontend/pages/Orders/index.jsx + OrderDetail.jsx
  // (backed by backend marketplace.models.OrderStatus). `released` and the
  // legacy `pending` are included so every order badge resolves.
  orderStatus: {
    pending: { bg: '#FFFBEB', color: '#D97706', label: 'Pending' },
    pending_payment: { bg: '#FFFBEB', color: '#D97706', label: 'Pending Payment' },
    escrow_funded: { bg: '#EFF6FF', color: '#2563EB', label: 'Escrow Funded' },
    processing: { bg: '#EFF6FF', color: '#2563EB', label: 'Processing' },
    ready_for_delivery: { bg: '#F3E8FF', color: '#9333EA', label: 'Ready for Delivery' },
    shipped: { bg: '#F0FDF4', color: '#16A34A', label: 'Shipped' },
    delivered: { bg: '#F0FDF4', color: '#16A34A', label: 'Delivered' },
    awaiting_buyer_confirmation: { bg: '#FFFBEB', color: '#D97706', label: 'Awaiting Confirmation' },
    released: { bg: '#EFF6FF', color: '#2563EB', label: 'Released' },
    completed: { bg: '#059669', color: '#fff', label: 'Completed' },
    cancelled: { bg: '#FEF2F2', color: '#DC2626', label: 'Cancelled' },
    refunded: { bg: '#FEF2F2', color: '#DC2626', label: 'Refunded' },
    disputed: { bg: '#FEF2F2', color: '#991B1B', label: 'Disputed' },
    frozen: { bg: '#E0E7FF', color: '#3730A3', label: 'Frozen' },
    paused: { bg: '#F3E8FF', color: '#6B21A8', label: 'Paused' },
  },

  // Escrow status pills — copied verbatim from the website's
  // ESCROW_STATUS_STYLES in frontend/pages/Orders/index.jsx
  // (backend marketplace.models.EscrowStatus).
  escrowStatus: {
    pending: { bg: '#F1F5F9', color: '#64748B', label: 'Pending' },
    verification_pending: { bg: '#FFFBEB', color: '#D97706', label: 'Awaiting Verification' },
    verified: { bg: '#EFF6FF', color: '#2563EB', label: 'Verified' },
    funded: { bg: '#EFF6FF', color: '#2563EB', label: 'Escrow Funded' },
    locked: { bg: '#FFFBEB', color: '#D97706', label: 'Escrow Locked' },
    released: { bg: '#F0FDF4', color: '#16A34A', label: 'Escrow Released' },
    refunded: { bg: '#FEF2F2', color: '#DC2626', label: 'Escrow Refunded' },
    disputed: { bg: '#FEF2F2', color: '#DC2626', label: 'Disputed' },
    under_review: { bg: '#FFFBEB', color: '#D97706', label: 'Under Review' },
    settled: { bg: '#F0FDF4', color: '#16A34A', label: 'Settled' },
    cancelled: { bg: '#FEF2F2', color: '#DC2626', label: 'Cancelled' },
  },

  // Dispute status (read-only presentation)
  disputeStatus: {
    open: { bg: '#FFF7ED', color: '#C2410C', label: 'Open' },
    reviewing: { bg: '#EFF6FF', color: '#1D4ED8', label: 'Reviewing' },
    resolved: { bg: '#F0FDF4', color: '#166534', label: 'Resolved' },
    rejected: { bg: '#FEF2F2', color: '#991B1B', label: 'Rejected' },
  },

  // Wallet transaction icon/status colors (read-only)
  walletTx: {
    deposit: '#16A34A',
    withdrawal: '#DC2626',
    escrow_lock: '#D97706',
    escrow_release: '#16A34A',
    refund: '#2563EB',
  },
  walletTxStatus: {
    completed: '#16A34A',
    pending: '#D97706',
    failed: '#DC2626',
  },
}

