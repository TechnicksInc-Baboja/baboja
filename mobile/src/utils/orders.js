// Order/escrow action rules.
//
// Mirrors the state machine enforced by backend/marketplace/views.py so the
// order screen can show the one valid next step and explain what it is waiting
// for. The backend stays authoritative: every action re-checks the caller's
// role, the order status and the escrow status, and answers 404/400 when the
// screen is stale. Nothing here moves money or changes state locally.
//
// Flow: verify (buyer + seller) -> verified -> fund (buyer) -> funded ->
// lock (seller) -> processing -> ship (seller) -> shipped -> deliver (buyer) ->
// delivered -> release (buyer) -> released -> seller-confirm -> settled.

import { formatCurrency } from './format'

// Endpoint suffix for each action (POST /orders/{id}/<suffix>/).
const ACTION_PATHS = {
  verify: 'verify-escrow',
  cancel: 'cancel-escrow',
  fund: 'fund-escrow',
  lock: 'lock-escrow',
  ship: 'ship',
  deliver: 'deliver',
  release: 'release-escrow',
  refund: 'refund-escrow',
  'seller-confirm': 'seller-confirm-release',
}

const ACTIONS = {
  verify: {
    key: 'verify',
    label: 'Verify transaction',
    icon: 'check-circle',
    variant: 'success',
    confirmTitle: 'Verify this transaction?',
    confirmMessage:
      'Verifying records your side of the escrow check. Funding stays blocked until both you and the other party have verified.',
    confirmLabel: 'Verify transaction',
    successMessage: 'Verification recorded.',
  },
  cancel: {
    key: 'cancel',
    label: 'Cancel transaction',
    icon: 'x-circle',
    variant: 'danger',
    confirmTitle: 'Cancel this transaction?',
    confirmMessage:
      'The escrow has not been funded, so no money moves. This cannot be undone.',
    confirmLabel: 'Cancel transaction',
    successMessage: 'Transaction cancelled.',
  },
  fund: {
    key: 'fund',
    label: 'Fund escrow',
    icon: 'briefcase',
    variant: 'primary',
    confirmTitle: 'Fund the escrow?',
    confirmMessage:
      'The escrow amount is deducted from your wallet and held by the platform until you confirm delivery.',
    confirmLabel: 'Fund escrow',
    successMessage: 'Escrow funded.',
  },
  lock: {
    key: 'lock',
    label: 'Lock escrow & start',
    icon: 'lock',
    variant: 'primary',
    confirmTitle: 'Lock the escrow?',
    confirmMessage:
      'Locking confirms you are ready to fulfil the order. After this the buyer can no longer request a direct refund — problems go through a dispute.',
    confirmLabel: 'Lock escrow',
    successMessage: 'Escrow locked. The order is now processing.',
  },
  ship: {
    key: 'ship',
    label: 'Mark as shipped',
    icon: 'truck',
    variant: 'primary',
    confirmTitle: 'Mark this order shipped?',
    confirmMessage:
      'The buyer is notified and can confirm delivery when the order arrives.',
    confirmLabel: 'Mark shipped',
    successMessage: 'Order marked as shipped.',
  },
  deliver: {
    key: 'deliver',
    label: 'Confirm delivery',
    icon: 'package',
    variant: 'primary',
    confirmTitle: 'Confirm delivery?',
    confirmMessage:
      'Confirm only after you have received the order. You can then release the escrow to the seller.',
    confirmLabel: 'Confirm delivery',
    successMessage: 'Delivery confirmed.',
  },
  release: {
    key: 'release',
    label: 'Release payment',
    icon: 'unlock',
    variant: 'success',
    confirmTitle: 'Release payment to the seller?',
    confirmMessage:
      'The escrow amount is paid to the seller, minus the platform commission. This cannot be reversed.',
    confirmLabel: 'Release payment',
    successMessage: 'Payment released to the seller.',
  },
  refund: {
    key: 'refund',
    label: 'Refund escrow',
    icon: 'rotate-ccw',
    variant: 'danger',
    confirmTitle: 'Refund this escrow?',
    confirmMessage:
      'The full escrow amount returns to your wallet and the order is cancelled. This is only possible before the seller locks the escrow.',
    confirmLabel: 'Refund escrow',
    successMessage: 'Escrow refunded to your wallet.',
  },
  'seller-confirm': {
    key: 'seller-confirm',
    label: 'Confirm payment received',
    icon: 'check',
    variant: 'success',
    confirmTitle: 'Confirm payment received?',
    confirmMessage:
      'Confirm that the released payout has arrived in your wallet. This completes the order.',
    confirmLabel: 'Confirm receipt',
    successMessage: 'Order completed.',
  },
}

export function orderActionPath(actionKey) {
  return ACTION_PATHS[actionKey] ?? null
}

function act(key, overrides = {}) {
  return { ...ACTIONS[key], ...overrides }
}

/**
 * The buyer may maintain delivery details only while the order is still
 * `pending_payment` (OrderUpdateView rejects later changes).
 */
export function canEditDeliveryDetails(order = {}) {
  return order.viewer_role === 'buyer' && order.status === 'pending_payment'
}

/**
 * A review can be written once the order is completed and its escrow is
 * finalised. Mirrors the backend review validators: completed orders normally
 * end `settled`, while older ones may still be `released`.
 */
export function canReviewOrder(order = {}, role = 'buyer') {
  if (order.status !== 'completed') return false
  // A buyer review accepts the legacy `released` state too; the seller's
  // review of the buyer requires the final `settled` escrow.
  const allowed = role === 'seller' ? ['settled'] : ['released', 'settled']
  return allowed.includes(order.escrow_status)
}

/** Has the viewer already reviewed the other party for this order? */
export function hasReviewedOrder(order = {}, role = 'buyer') {
  return role === 'seller' ? Boolean(order.has_buyer_review) : Boolean(order.has_review)
}

/**
 * Resolve the viewer's valid escrow actions for the order's current state.
 *
 * Returns `{ actions, hint }`. `actions[0]` is the primary action; any further
 * entries are secondary (destructive ones use `variant: 'danger'`). An empty
 * list means the viewer is waiting on the other party or the order is closed.
 */
export function getOrderActions(order = {}) {
  const role = order.viewer_role === 'seller' ? 'seller' : 'buyer'
  const escrow = order.escrow ?? {}
  const escrowStatus = order.escrow_status ?? escrow.status ?? null
  const orderStatus = order.status ?? null
  const amount = escrow.amount ?? order.total_amount ?? ''

  if (orderStatus === 'disputed' || ['disputed', 'under_review'].includes(escrowStatus)) {
    return {
      actions: [],
      hint: 'A dispute is open on this transaction. Escrow actions are paused until an admin resolves it.',
    }
  }

  if (escrowStatus === 'settled' || orderStatus === 'completed') {
    return { actions: [], hint: 'Order complete — the escrow has been settled with the seller.' }
  }
  if (escrowStatus === 'cancelled' || orderStatus === 'cancelled') {
    return { actions: [], hint: 'This transaction was cancelled.' }
  }
  if (escrowStatus === 'refunded' || orderStatus === 'refunded') {
    return { actions: [], hint: 'The escrow was refunded to the buyer.' }
  }

  if (['frozen', 'paused'].includes(orderStatus)) {
    return {
      actions: [],
      hint: 'This order is paused by an admin. Wait until it is resumed or reviewed.',
    }
  }

  if (!escrowStatus) {
    return { actions: [], hint: 'No escrow is attached to this order yet.' }
  }

  if (role === 'buyer') {
    if (escrowStatus === 'verification_pending' && orderStatus === 'pending_payment') {
      if (!escrow.buyer_verified_at) {
        return {
          actions: [act('verify'), act('cancel')],
          hint: 'Both you and the seller must verify before the escrow can be funded.',
        }
      }
      return {
        actions: [],
        hint: 'You verified this transaction. Waiting for the seller to verify.',
      }
    }
    if (escrowStatus === 'verified' && orderStatus === 'pending_payment') {
      return {
        actions: [
          act('fund', {
            confirmMessage: amount
              ? `${formatCurrency(amount)} is deducted from your wallet and held by the platform until you confirm delivery.`
              : ACTIONS.fund.confirmMessage,
          }),
        ],
        hint: 'Both parties verified. Fund the escrow to start the order.',
      }
    }
    if (escrowStatus === 'funded' && orderStatus === 'escrow_funded') {
      return {
        actions: [act('refund')],
        hint: 'Escrow is funded. The seller will lock it and start processing.',
      }
    }
    if (escrowStatus === 'locked') {
      if (orderStatus === 'shipped') {
        return {
          actions: [act('deliver')],
          hint: 'The seller marked the order shipped. Confirm delivery once it arrives.',
        }
      }
      if (orderStatus === 'delivered') {
        return {
          actions: [act('release')],
          hint: 'Delivery confirmed. Release the escrow to pay the seller.',
        }
      }
      return {
        actions: [],
        hint:
          orderStatus === 'processing'
            ? 'The seller is preparing your order.'
            : 'Waiting for the seller to ship your order.',
      }
    }
    if (escrowStatus === 'released') {
      return {
        actions: [],
        hint: 'Payment released to the seller. Waiting for the seller to confirm receipt.',
      }
    }
    return { actions: [], hint: 'No action is needed from you right now.' }
  }

  // Seller view
  if (escrowStatus === 'verification_pending' && orderStatus === 'pending_payment') {
    if (!escrow.seller_verified_at) {
      return {
        actions: [act('verify')],
        hint: 'Both you and the buyer must verify before the escrow can be funded.',
      }
    }
    return {
      actions: [],
      hint: 'You verified this transaction. Waiting for the buyer to verify.',
    }
  }
  if (escrowStatus === 'verified' && orderStatus === 'pending_payment') {
    return {
      actions: [],
      hint: 'Both parties verified. Waiting for the buyer to fund the escrow.',
    }
  }
  if (escrowStatus === 'funded' && ['pending_payment', 'escrow_funded'].includes(orderStatus)) {
    return {
      actions: [act('lock')],
      hint: 'The buyer funded the escrow. Lock it to start processing.',
    }
  }
  if (escrowStatus === 'locked') {
    if (orderStatus === 'processing') {
      return {
        actions: [act('ship')],
        hint: 'Escrow locked. Ship the order when it is ready.',
      }
    }
    if (orderStatus === 'shipped') {
      return {
        actions: [],
        hint: 'Order shipped. Waiting for the buyer to confirm delivery.',
      }
    }
    if (orderStatus === 'delivered') {
      return {
        actions: [],
        hint: 'Buyer confirmed delivery. Waiting for them to release the escrow.',
      }
    }
    return { actions: [], hint: 'Escrow locked. No action is needed from you right now.' }
  }
  if (escrowStatus === 'released' && orderStatus === 'released') {
    return {
      actions: [act('seller-confirm')],
      hint: 'Payment released to your wallet. Confirm receipt to complete the order.',
    }
  }
  return { actions: [], hint: 'No action is needed from you right now.' }
}
