/**
 * Dispute actions are only valid while the escrow is actually disputed.
 *
 * An admin can refund or release an escrow from the Escrow admin page while a
 * dispute is still open. Once the escrow is `refunded`, `released`, `settled`,
 * or `cancelled`, every financial dispute action is rejected by the backend,
 * so the UI must not offer the buttons at all.
 */
export const ESCROW_ACTIONABLE_STATUSES = ['disputed', 'under_review']

export function isEscrowActionable(status) {
  return typeof status === 'string' && ESCROW_ACTIONABLE_STATUSES.includes(status)
}
