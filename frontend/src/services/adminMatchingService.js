import { get, patch, post } from './api'

const ADMIN_BASE = '/admin/matching'

export const adminMatchingService = {
  getConfig: () => get(`${ADMIN_BASE}/settings/`),
  updateConfig: (data) => patch(`${ADMIN_BASE}/settings/`, data),
  updateConfigPost: (data) => post(`${ADMIN_BASE}/settings/update/`, data),
  getGlobalStatus: () => get(`${ADMIN_BASE}/matching-status/`),
  getSellerStatuses: (params) => get(`${ADMIN_BASE}/seller-status/`, params),
  getSellerStatus: (id) => get(`${ADMIN_BASE}/seller-status/${id}/`),
  updateSellerStatus: (id, data) => patch(`${ADMIN_BASE}/seller-status/${id}/`, data),
  sellerAction: (sellerId, action) => post(`${ADMIN_BASE}/seller-status/${sellerId}/${action}/`),
  getSellerTrust: (id) => get(`${ADMIN_BASE}/seller/trust/${id}/`),
  updateSellerTrust: (id, data) => patch(`${ADMIN_BASE}/seller/trust/${id}/`, data),
  adjustTrust: (data) => post(`${ADMIN_BASE}/seller/trust/adjust/`, data),
  getBuyerStatuses: (params) => get(`${ADMIN_BASE}/buyer-status/`, params),
  getBuyerStatus: (id) => get(`${ADMIN_BASE}/buyer-status/${id}/`),
  updateBuyerStatus: (id, data) => patch(`${ADMIN_BASE}/buyer-status/${id}/`, data),
  buyerAction: (buyerId, action) => post(`${ADMIN_BASE}/buyer-status/${buyerId}/${action}/`),
  getDemandHealth: (id) => get(`${ADMIN_BASE}/demand-health/${id}/`),
  forceRestartMatching: (id) => post(`${ADMIN_BASE}/demands/${id}/force-restart/`),
  overrideThreshold: (id, threshold) => post(`${ADMIN_BASE}/demands/${id}/override-threshold/`, { threshold }),
  getSummary: () => get(`${ADMIN_BASE}/summary/`),
  pauseDemand: (id, reason) => post(`${ADMIN_BASE}/demands/${id}/pause/`, { reason }),
  resumeDemand: (id, reason) => post(`${ADMIN_BASE}/demands/${id}/resume/`, { reason }),
  getAllDemandHealth: () => get(`${ADMIN_BASE}/demands/health/`),
  getAnalytics: (period = 30) => get(`${ADMIN_BASE}/analytics/`, { period }),

  // ── Phase 10: admin matching control centre ─────────────────────────
  // Global controls (A)
  enableMatching: (reason) => post(`${ADMIN_BASE}/enable/enable/`, { reason }),
  disableMatching: (reason) => post(`${ADMIN_BASE}/enable/disable/`, { reason }),
  pause: (reason) => post('/matching/pause/', { reason }),
  resume: (reason) => post('/matching/resume/', { reason }),
  toggleEvaluation: (stage, enabled) =>
    patch(`${ADMIN_BASE}/settings/`, { [stage]: enabled }),
  // Score / wave / eligibility configuration is PATCHed via getConfig/updateConfig

  // Live monitoring (F)
  getMonitor: () => get(`${ADMIN_BASE}/monitor/`),

  // Seller inspection (G)
  getSellerInspection: (sellerId) => get(
    `${ADMIN_BASE}/seller-inspection/`,
    sellerId ? { seller_id: sellerId } : undefined,
  ),

  // Demand inspection (H)
  getDemandInspection: (id) => get(`${ADMIN_BASE}/demands/${id}/inspection/`),

  // Manual interventions (I)
  restartDemandMatching: (id, reason) => post(`${ADMIN_BASE}/demands/${id}/force-restart/`, { reason }),
  excludeSellerFromDemand: (id, sellerId, reason) =>
    post(`${ADMIN_BASE}/demands/${id}/exclude-seller/`, { seller_id: sellerId, reason }),
  reevaluateSellerEligibility: (id, reason) =>
    post(`${ADMIN_BASE}/demands/${id}/reevaluate-eligibility/`, { reason }),
  getAdminActionLogs: (filters) => get(`${ADMIN_BASE}/admin-action-logs/`, filters),

  // AI configuration (E)
  getAIConfig: () => get(`${ADMIN_BASE}/ai/config/`),
  getAIErrors: () => get(`${ADMIN_BASE}/ai/errors/`),
  regenerateEmbeddings: (reason) => post(`${ADMIN_BASE}/ai/regenerate/`, { reason }),
}

export const matchingService = {
  startMatching: (demandId) => post('/matching/start/', { demand_id: demandId }),
  getStatus: (demandId) => get(`/matching/status/${demandId}/`),
  getOffers: (demandId) => get(`/matching/offers/${demandId}/`),
  pause: () => post('/matching/pause/'),
  resume: () => post('/matching/resume/'),
  getMyTrustScore: () => get('/matching/me/trust-score/'),
  getMyNotificationLogs: () => get('/matching/me/notification-logs/'),
  getMyOfferTracking: () => get('/matching/me/offer-tracking/'),
}
