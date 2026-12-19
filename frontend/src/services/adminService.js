import { get, patch, post, put } from './api'

// The dispute admin UI uses descriptive action names, but the backend route is
// slugged differently. Keep the mapping in one place so a click can never hit
// a non-existent URL.
const DISPUTE_ACTION_SLUGS = {
  partial_refund: 'partial-refund',
}

// Platform name/currency rarely change and are read by the header, sidebar,
// footer and login page on every mount. Cache briefly and share one in-flight
// request so navigating around does not refetch the same public settings.
const PUBLIC_SETTINGS_TTL_MS = 60_000
let publicSettingsCache = null
let publicSettingsFetchedAt = 0
let publicSettingsRequest = null

function publicSettings() {
  const now = Date.now()
  if (publicSettingsCache && now - publicSettingsFetchedAt < PUBLIC_SETTINGS_TTL_MS) {
    return Promise.resolve(publicSettingsCache)
  }
  if (publicSettingsRequest) return publicSettingsRequest
  publicSettingsRequest = get('/admin/public-settings/')
    .then((data) => {
      publicSettingsCache = data
      publicSettingsFetchedAt = Date.now()
      return data
    })
    .finally(() => { publicSettingsRequest = null })
  return publicSettingsRequest
}

export const adminService = {
  dashboard: () => get('/admin/dashboard/'),
  users: (params) => get('/admin/users/', params),
  userDetail: (id) => get(`/admin/users/${id}/`),
  verifyUser: (id) => post(`/admin/users/${id}/verify/`),
  suspendUser: (id) => post(`/admin/users/${id}/suspend/`),
  banUser: (id) => post(`/admin/users/${id}/ban/`),
  reactivateUser: (id) => post(`/admin/users/${id}/reactivate/`),
  bulkAction: (data) => post('/admin/users/bulk-actions/', data),

  wallets: (params) => get('/admin/wallets/', params),
  walletDetail: (id) => get(`/admin/wallets/${id}/`),
  walletAnalytics: () => get('/admin/wallets/analytics/'),
  walletAction: (id, action, data, idempotencyKey) => post(
    `/admin/wallets/${id}/${action}/`,
    data,
    idempotencyKey ? { headers: { 'Idempotency-Key': idempotencyKey } } : {},
  ),
  withdrawalFinalizeOtp: (walletId, transactionId, otp) => post(
    `/admin/wallets/${walletId}/withdrawals/${transactionId}/finalize-otp/`,
    { otp },
  ),
  withdrawalResendOtp: (walletId, transactionId) => post(
    `/admin/wallets/${walletId}/withdrawals/${transactionId}/resend-otp/`,
  ),

  escrows: (params) => get('/admin/escrows/', params),
  escrowDetail: (id) => get(`/admin/escrows/${id}/`),
  escrowAnalytics: () => get('/admin/escrows/analytics/'),
  escrowAction: (id, action, data) => post(`/admin/escrows/${id}/${action}/`, data),

  demands: (params) => get('/admin/demands/', params),
  demandDetail: (id) => get(`/admin/demands/${id}/`),
  demandAnalytics: () => get('/admin/demands/analytics/'),
  demandAction: (id, action, data) => post(`/admin/demands/${id}/${action}/`, data),
  demandBulkAction: (data) => post('/admin/demands/bulk-actions/', data),

  offers: (params) => get('/admin/offers/', params),
  offerDetail: (id) => get(`/admin/offers/${id}/`),
  offerAnalytics: () => get('/admin/offers/analytics/'),
  offerAction: (id, action, data) => post(`/admin/offers/${id}/${action}/`, data),
  offerBulkAction: (data) => post('/admin/offers/bulk-actions/', data),

  disputes: (params) => get('/admin/disputes/', params),
  disputeDetail: (id) => get(`/admin/disputes/${id}/`),
  disputeAnalytics: () => get('/admin/disputes/analytics/'),
  // Backend action slugs differ from the UI action names for some actions.
  disputeAction: (id, action, data) => {
    const slug = DISPUTE_ACTION_SLUGS[action] ?? action
    return post(`/admin/disputes/${id}/${slug}/`, data)
  },

  riskOverview: () => get('/admin/risk/overview/'),
  riskUsers: (params) => get('/admin/risk/users/', params),
  riskUserDetail: (id) => get(`/admin/risk/users/${id}/`),
  riskUserAction: (id, action, data) => post(`/admin/risk/users/${id}/action/`, { action, ...data }),
  riskAlerts: (params) => get('/admin/risk/alerts/', params),
  riskAlertAction: (id, action, data) => post(`/admin/risk/alerts/${id}/action/?action=${action}`, data),
  riskActivityLog: (params) => get('/admin/risk/activity-log/', params),

  callsOverview: (params) => get('/admin/calls/overview/', params),
  calls: (params) => get('/admin/calls/', params),
  callDetail: (id) => get(`/admin/calls/${id}/`),
  callRestrictions: (params) => get('/admin/calls/restrictions/', params),
  createCallRestriction: (data) => post('/admin/calls/restrictions/', data),
  liftCallRestriction: (id) => post(`/admin/calls/restrictions/${id}/lift/`),

  staff: (params) => get('/admin/staff/', params),
  staffDetail: (id) => get(`/admin/staff/${id}/`),
  staffCreate: (data) => post('/admin/staff/', data),
  staffUpdate: (id, data) => patch(`/admin/staff/${id}/`, data),
  staffToggleActive: (id, data) => post(`/admin/staff/${id}/toggle-active/`, data),
  staffActivityLog: (params) => get('/admin/staff/activity-log/', params),
  staffStats: () => get('/admin/staff/stats/'),

  orders: (params) => get('/admin/orders/', params),
  orderDetail: (id) => get(`/admin/orders/${id}/`),
  orderAnalytics: () => get('/admin/orders/analytics/'),
  orderAction: (id, action, data) => post(`/admin/orders/${id}/${action}/`, data),

  auditLog: (params) => get('/admin/audit-log/', params),
  auditLogStats: () => get('/admin/audit-log/stats/'),
  auditLogExport: (params, format) => get('/admin/audit-log/export/', { ...params, fmt: format }),

  settings: () => get('/admin/settings/'),
  settingsUpdate: (data) => put('/admin/settings/', data),
  fees: () => get('/admin/fees/'),
  feesUpdate: (data) => put('/admin/fees/', data),
  publicSettings,

  walletSettings: () => get('/admin/wallets/settings/'),
  walletSettingsUpdate: (data) => put('/admin/wallets/settings/', data),

  analyticsOverview: (params) => get('/admin/analytics/', params),
  analyticsDemands: (params) => get('/admin/analytics/demands/', params),
  analyticsOffers: (params) => get('/admin/analytics/offers/', params),
  analyticsEscrows: (params) => get('/admin/analytics/escrows/', params),
  analyticsWallets: (params) => get('/admin/analytics/wallets/', params),
  analyticsUsers: (params) => get('/admin/analytics/users/', params),
  analyticsRevenue: (params) => get('/admin/analytics/revenue/', params),
  analyticsConversion: (params) => get('/admin/analytics/conversion/', params),
  analyticsDrillDown: (params) => get('/admin/analytics/drilldown/', params),
  analyticsExport: (params, format) => get('/admin/analytics/export/', { ...params, fmt: format }),

  usersExport: (params) => get('/admin/users/export/', params),
  walletsExport: (params) => get('/admin/wallets/export/', params),
  escrowsExport: (params) => get('/admin/escrows/export/', params),
  demandsExport: (params) => get('/admin/demands/export/', params),
  offersExport: (params) => get('/admin/offers/export/', params),
  ordersExport: (params) => get('/admin/orders/export/', params),
  disputesExport: (params) => get('/admin/disputes/export/', params),
  riskExport: (params) => get('/admin/risk/export/', params),
  staffExport: (params) => get('/admin/staff/export/', params),
}
