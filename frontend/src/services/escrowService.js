import { get } from './api'

const ORDER_BASE = '/orders'
const ESCROW_BASE = '/escrow'

/**
 * Resolves the escrow id for an order. Ledger / audit-log endpoints take an
 * escrow id, but the UI only knows the order id.
 */
async function resolveEscrowId(orderId) {
  const order = await get(`${ORDER_BASE}/${orderId}/`)
  const escrowId = order?.escrow?.id
  if (!escrowId) throw new Error('No escrow found for this order.')
  return escrowId
}

export const escrowService = {
  /** Returns the escrow object for an order (via the order detail endpoint). */
  status: async (orderId) => {
    const order = await get(`${ORDER_BASE}/${orderId}/`)
    return order?.escrow ?? null
  },
  /** Ledger entries: pass the ORDER id; resolved to its escrow internally. */
  ledger: async (orderId) => get(`${ESCROW_BASE}/${await resolveEscrowId(orderId)}/ledger/`),
  /** Audit log entries: pass the ORDER id; resolved to its escrow internally. */
  auditLog: async (orderId) => get(`${ESCROW_BASE}/${await resolveEscrowId(orderId)}/audit-log/`),
}
