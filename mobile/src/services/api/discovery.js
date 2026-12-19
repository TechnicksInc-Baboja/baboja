import { apiClient } from './client'
import { normalizeRequest } from '../utils/normalize'

function toQuery(params = {}) {
  const search = new URLSearchParams()
  Object.entries(params).forEach(([key, value]) => {
    if (value === undefined || value === null || value === '') return
    search.set(key, String(value))
  })
  const text = search.toString()
  return text ? `?${text}` : ''
}

function normalizeDemands(items) {
  return Array.isArray(items) ? items.map(normalizeRequest) : []
}

export function fetchDiscoveryStatus() {
  return apiClient.get('/discovery/status/', { auth: false })
}

export async function fetchExploreOverview({ location } = {}) {
  const overview = await apiClient.get(
    `/discovery/explore/${toQuery({ location })}`
  )
  return {
    ...overview,
    trending: normalizeDemands(overview?.trending),
    near_you: normalizeDemands(overview?.near_you),
    recommended: normalizeDemands(overview?.recommended),
    recent: normalizeDemands(overview?.recent),
    diverse: normalizeDemands(overview?.diverse),
  }
}

export async function fetchExploreSection(section, params = {}) {
  const { page = 1, pageSize = 10, category, location } = params
  const payload = await apiClient.get(
    `/discovery/explore/${section}/${toQuery({
      page,
      page_size: pageSize,
      category,
      location,
    })}`
  )
  const items = Array.isArray(payload) ? payload : payload?.results ?? []
  return {
    items: normalizeDemands(items),
    count: Array.isArray(payload) ? items.length : Number(payload?.count ?? items.length),
    next: Array.isArray(payload) ? null : payload?.next ?? null,
    previous: Array.isArray(payload) ? null : payload?.previous ?? null,
  }
}

export function fetchRecommendationPreferences() {
  return apiClient.get('/discovery/preferences/')
}

export function updateRecommendationPreferences(payload) {
  return apiClient.patch('/discovery/preferences/', payload)
}

export function resetRecommendationPreferences() {
  return apiClient.post('/discovery/preferences/reset/')
}
