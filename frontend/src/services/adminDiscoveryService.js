import { get, patch, post } from './api'

const ADMIN_BASE = '/admin/discovery'

export const adminDiscoveryService = {
  getSettings: () => get(`${ADMIN_BASE}/settings/`),
  updateSettings: (data) => patch(`${ADMIN_BASE}/settings/`, data),
  getAnalytics: (days = 30) => get(`${ADMIN_BASE}/analytics/`, { days }),
  compareRanking: (params) => get(`${ADMIN_BASE}/ranking/comparison/`, params),
  getReports: (params) => get(`${ADMIN_BASE}/moderation/reports/`, params),
  reviewReport: (content, id, data) =>
    post(`${ADMIN_BASE}/moderation/reports/${content}/${id}/`, data),
  contentAction: (content, id, data) =>
    post(`${ADMIN_BASE}/moderation/content/${content}/${id}/`, data),
  getUnavailable: () => get(`${ADMIN_BASE}/moderation/unavailable/`),
  getSuspiciousEngagement: (days = 30) =>
    get(`${ADMIN_BASE}/moderation/suspicious-engagement/`, { days }),
}
