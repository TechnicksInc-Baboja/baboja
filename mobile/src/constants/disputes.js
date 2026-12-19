// Dispute rules mirrored from the backend contract so the app can explain an
// action before the server rejects it. `backend/disputes/` stays authoritative;
// nothing here weakens a server-side check.

// Same list as the website's DisputeForm reason select.
export const DISPUTE_REASONS = [
  'Item not received',
  'Item not as described',
  'Quality issues',
  'Seller unresponsive',
  'Shipping delay',
  'Other',
]

// Escrow states accepted by DisputeListCreateView.perform_create. A dispute is
// only possible while money is still held by the platform.
export const DISPUTABLE_ESCROW_STATUSES = ['verification_pending', 'funded', 'locked']

// DisputeEvidenceCreateView allows 5 files per participant; the website also
// caps each file at 2 MB.
export const MAX_EVIDENCE_FILES = 5
export const MAX_EVIDENCE_BYTES = 2 * 1024 * 1024

// Accept list from the website's evidence input. The backend stores whatever
// Django accepts, so this is a picker hint rather than a security control.
export const EVIDENCE_MIME_TYPES = [
  'image/*',
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'text/plain',
]

/** True when the escrow status allows opening a new dispute for the order. */
export function canRaiseDispute(escrowStatus) {
  return DISPUTABLE_ESCROW_STATUSES.includes(escrowStatus)
}

/** Human label for why a dispute cannot be opened in the current state. */
export function disputeBlockedReason(escrowStatus) {
  if (!escrowStatus) {
    return 'This order has no escrow yet, so a dispute cannot be opened.'
  }
  if (escrowStatus === 'disputed' || escrowStatus === 'under_review') {
    return 'A dispute is already in progress for this order.'
  }
  if (['released', 'refunded', 'settled', 'cancelled'].includes(escrowStatus)) {
    return 'This order is already settled, so no dispute can be opened.'
  }
  return 'Disputes open once escrow is awaiting verification, funded or locked.'
}
