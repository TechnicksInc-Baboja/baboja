import { apiClient } from './client'

export async function fetchReelsFeed({ page = 1, pageSize = 20 } = {}) {
  return apiClient.get(`/reels/?page=${page}&page_size=${pageSize}`)
}

export function fetchMyReels() {
  return apiClient.get('/reels/mine/')
}

export function createReel(file, { demandId, caption, durationMs }) {
  return apiClient.upload('/reels/', {
    field: 'video',
    file,
    parameters: {
      demand: demandId,
      caption,
      duration_ms: Math.round(durationMs),
    },
  })
}

export function fetchReelComments(reelId) {
  return apiClient.get(`/reels/${reelId}/comments/`)
}

export function createReelComment(reelId, content) {
  return apiClient.post(`/reels/${reelId}/comments/`, { content })
}

export function fetchReelCommentAccess() {
  return apiClient.get('/reels/comment-access/')
}

export function purchaseReelCommentAccess() {
  return apiClient.post('/reels/comment-access/', {})
}

export function likeReel(reelId) {
  return apiClient.post(`/reels/${reelId}/like/`, {})
}

export function unlikeReel(reelId) {
  return apiClient.delete(`/reels/${reelId}/like/`)
}

export function saveReel(reelId) {
  return apiClient.post(`/reels/${reelId}/save/`, {})
}

export function unsaveReel(reelId) {
  return apiClient.delete(`/reels/${reelId}/save/`)
}

export function shareReel(reelId) {
  return apiClient.post(`/reels/${reelId}/share/`, {})
}
