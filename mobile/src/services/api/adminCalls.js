import { apiClient } from './client'

export function fetchAdminCallOverview(days = 30) {
  const query = new URLSearchParams({ days: String(days) })
  return apiClient.get(`/admin/calls/overview/?${query.toString()}`)
}

export function fetchAdminCalls(params = {}) {
  const query = new URLSearchParams()
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '') {
      query.set(key, String(value))
    }
  })
  return apiClient.get(`/admin/calls/?${query.toString()}`)
}

export function fetchAdminCallDetail(callId) {
  return apiClient.get(`/admin/calls/${callId}/`)
}

export function fetchAdminCallRestrictions() {
  return apiClient.get('/admin/calls/restrictions/?page_size=100')
}

export function createAdminCallRestriction(data) {
  return apiClient.post('/admin/calls/restrictions/', data)
}

export function liftAdminCallRestriction(restrictionId) {
  return apiClient.post(`/admin/calls/restrictions/${restrictionId}/lift/`)
}
