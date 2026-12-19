import { get, post, patch } from './api'
import { escrowService } from './escrowService'

const BASE = '/orders'

export const orderService = {
  list:          (params)    => get(BASE, params),
  getById:       (id)        => get(`${BASE}/${id}/`),
  update:        (id, payload) => patch(`${BASE}/${id}/update/`, payload),
  verifyEscrow:  (id)        => post(`${BASE}/${id}/verify-escrow/`),
  cancelEscrow:  (id)        => post(`${BASE}/${id}/cancel-escrow/`),
  fundEscrow:    (id)        => post(`${BASE}/${id}/fund-escrow/`),
  lockEscrow:    (id)        => post(`${BASE}/${id}/lock-escrow/`),
  ship:          (id)        => post(`${BASE}/${id}/ship/`),
  deliver:       (id)        => post(`${BASE}/${id}/deliver/`),
  releaseEscrow: (id)        => post(`${BASE}/${id}/release-escrow/`),
  sellerConfirmRelease: (id) => post(`${BASE}/${id}/seller-confirm-release/`),
  refundEscrow:  (id)        => post(`${BASE}/${id}/refund-escrow/`),
  getLedger:     (id)        => escrowService.ledger(id),
  getAuditLog:   (id)        => escrowService.auditLog(id),
}
