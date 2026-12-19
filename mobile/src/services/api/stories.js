import { apiClient } from './client'

const STORY_PAGE_SIZE = 200

function storyResults(payload) {
  if (Array.isArray(payload)) return payload
  return Array.isArray(payload?.results) ? payload.results : []
}

export async function fetchStoryFeed({ pageSize = STORY_PAGE_SIZE } = {}) {
  const payload = await apiClient.get(`/stories/?page_size=${pageSize}`)
  return {
    stories: storyResults(payload),
    enabled: payload?.enabled !== false,
    expiryHours: payload?.expiry_hours,
  }
}

export async function fetchSellerMatchDemandIds() {
  const logs = await apiClient.get('/matching/me/notification-logs/')
  const rows = Array.isArray(logs) ? logs : logs?.results
  return new Set((Array.isArray(rows) ? rows : []).map((log) => String(log.demand_id)))
}

export async function fetchMatchedStories() {
  const feed = await fetchStoryFeed()
  if (!feed.enabled) return { ...feed, stories: [] }

  const matchedDemandIds = await fetchSellerMatchDemandIds()
  return {
    ...feed,
    // Matching logs, rather than Story notification audiences, define this seller view.
    stories: feed.stories.filter((story) => matchedDemandIds.has(String(story.demand?.id))),
  }
}

export function createStory({ demandId, body, file }) {
  if (file) {
    return apiClient.upload('/stories/', {
      field: 'media',
      file,
      parameters: { demand: demandId, body },
    })
  }

  const form = new FormData()
  form.append('demand', String(demandId))
  form.append('body', body)
  return apiClient.post('/stories/', form)
}

export function markStoryViewed(storyId) {
  return apiClient.post(`/stories/${storyId}/view/`, {})
}

export function reactToStory(storyId, reaction) {
  if (!reaction) return apiClient.delete(`/stories/${storyId}/react/`)
  return apiClient.post(`/stories/${storyId}/react/`, { reaction })
}

export function hideStory(storyId) {
  return apiClient.post(`/stories/${storyId}/hide/`, {})
}
