// Notification route mapping (frontend-only, demo)
export function getNotificationRoute(notification) {
  if (!notification) return null
  const type = notification.type
  const ref = String(notification.reference_id ?? '')
  const validRef = /^[1-9]\d*$/.test(ref)
  switch (type) {
    case 'offer_received':
    case 'match_found':
    case 'offer_rejected':
    case 'demand_approved':
    case 'demand_rejected':
    case 'demand_revision_requested':
    case 'demand_flagged':
    case 'demand_hidden':
    case 'demand_paused':
    case 'demand_resumed':
    case 'demand_closed':
    case 'negotiation_started':
    case 'negotiation_ended':
    case 'negotiation_failed':
    case 'opportunity_expiring':
    case 'matching_wave_expanded':
    case 'opportunity_cancelled_admin':
    case 'new_demand_for_you':
    case 'new_story_for_you':
    case 'new_reel_for_you':
    case 'demand_activity':
    case 'demand_updated':
      return validRef ? `/buyer-requests/${ref}` : null
    case 'offer_accepted':
    case 'escrow_funded':
    case 'escrow_released':
    case 'order_shipped':
    case 'order_delivered':
    case 'order_completed':
    case 'dispute_opened':
    case 'dispute_resolved':
    case 'escrow_refunded':
    case 'escrow_verify_pending':
    case 'escrow_verified':
    case 'escrow_under_review':
    case 'escrow_settled':
    case 'escrow_cancelled':
    case 'buyer_verified':
    case 'seller_verified':
    case 'verification_expired':
      return validRef ? `/orders/${ref}` : null
    case 'new_message':
      return '/messages'
    case 'incoming_call':
    case 'call_missed':
    case 'call_declined':
    case 'call_busy':
    case 'call_ended':
    case 'call_failed':
      return validRef ? `/chat/${ref}` : null
    case 'wallet_deposit':
    case 'wallet_withdrawal':
    case 'wallet_transfer':
    case 'wallet_refund':
    case 'contact_fee_paid':
    case 'contact_fee_received':
    case 'contact_fee_expiring':
    case 'contact_fee_expired':
    case 'wallet_locked':
    case 'wallet_unlocked':
    case 'wallet_frozen':
    case 'wallet_unfrozen':
    case 'wallet_withdrawals_suspended':
    case 'wallet_withdrawals_enabled':
    case 'wallet_credited':
    case 'wallet_debited':
    case 'transaction_activity':
      return '/wallet'
    case 'signup_welcome':
    case 'account_verified':
      return '/dashboard'
    case 'account_suspended':
    case 'account_banned':
      return '/login'
    case 'new_follower':
      return '/profile'
    default:
      return null
  }
}
