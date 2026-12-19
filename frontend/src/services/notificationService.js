import { get, post, del } from './api'

const BASE = '/notifications'

export const notificationService = {
  list:        (params)  => get(BASE, params),
  getUnreadCount: ()     => get(`${BASE}/unread-count/`),
  getDetail:   (id)      => get(`${BASE}/${id}/`),
  markRead:    (id)      => post(`${BASE}/${id}/read/`),
  markAllRead: ()        => post(`${BASE}/mark-all-read/`),
  delete:      (id)      => del(`${BASE}/${id}/delete/`),
  pushPublicKey: ()      => get('/push/public-key/'),
  subscribePush: (payload) => post('/push/subscribe/', payload),
}

const NOTIF_URLS = {
  offer_received: '/buyer-requests/{ref}',
  match_found: '/buyer-requests/{ref}',
  offer_accepted: '/orders/{ref}',
  offer_rejected: '/buyer-requests/{ref}',
  escrow_funded: '/orders/{ref}',
  escrow_released: '/orders/{ref}',
  escrow_refunded: '/orders/{ref}',
  escrow_verify_pending: '/orders/{ref}',
  escrow_verified: '/orders/{ref}',
  escrow_under_review: '/orders/{ref}',
  escrow_settled: '/orders/{ref}',
  escrow_cancelled: '/orders/{ref}',
  buyer_verified: '/orders/{ref}',
  seller_verified: '/orders/{ref}',
  verification_expired: '/orders/{ref}',
  order_shipped: '/orders/{ref}',
  order_delivered: '/orders/{ref}',
  order_completed: '/orders/{ref}',
  dispute_opened: '/orders/{ref}',
  dispute_resolved: '/orders/{ref}',
  new_message: '/messages',
  incoming_call: '/chat?conversation={ref}',
  call_missed: '/chat?conversation={ref}',
  call_declined: '/chat?conversation={ref}',
  call_busy: '/chat?conversation={ref}',
  call_ended: '/chat?conversation={ref}',
  call_failed: '/chat?conversation={ref}',
  new_follower: '/followers',
  wallet_deposit: '/wallet',
  wallet_withdrawal: '/wallet',
  wallet_transfer: '/wallet',
  wallet_refund: '/wallet',
  contact_fee_paid: '/wallet',
  contact_fee_received: '/wallet',
  contact_fee_expiring: '/wallet',
  contact_fee_expired: '/wallet',
  transaction_activity: '/admin/wallets',
  signup_welcome: '/dashboard',
  account_verified: '/dashboard',
  account_suspended: '/login',
  account_banned: '/login',
  wallet_locked: '/wallet',
  wallet_unlocked: '/wallet',
  wallet_frozen: '/wallet',
  wallet_unfrozen: '/wallet',
  wallet_withdrawals_suspended: '/wallet',
  wallet_withdrawals_enabled: '/wallet',
  wallet_credited: '/wallet',
  wallet_debited: '/wallet',
  demand_approved: '/buyer-requests/{ref}',
  demand_rejected: '/buyer-requests/{ref}',
  demand_revision_requested: '/buyer-requests/{ref}',
  demand_flagged: '/buyer-requests/{ref}',
  demand_hidden: '/buyer-requests/{ref}',
  demand_paused: '/buyer-requests/{ref}',
  demand_resumed: '/buyer-requests/{ref}',
  demand_closed: '/buyer-requests/{ref}',
  negotiation_started: '/buyer-requests/{ref}',
  negotiation_ended: '/buyer-requests/{ref}',
  negotiation_failed: '/buyer-requests/{ref}',
  opportunity_expiring: '/buyer-requests/{ref}',
  matching_wave_expanded: '/buyer-requests/{ref}',
  opportunity_cancelled_admin: '/buyer-requests/{ref}',
  new_demand_for_you: '/buyer-requests/{ref}',
  new_story_for_you: '/buyer-requests/{ref}',
  new_reel_for_you: '/buyer-requests/{ref}',
  demand_activity: '/buyer-requests/{ref}',
  demand_updated: '/buyer-requests/{ref}',
}

export function getNotificationUrl(n) {
  if (!n || typeof n.type !== 'string') return '/notifications'
  const pattern = NOTIF_URLS[n.type]
  if (!pattern) return '/notifications'
  if (pattern.includes('{ref}')) {
    const ref = String(n.reference_id ?? '')
    if (!/^[1-9]\d*$/.test(ref)) return '/notifications'
    return pattern.replace('{ref}', ref)
  }
  return pattern
}
