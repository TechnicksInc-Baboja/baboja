import { apiClient, unwrapPagination } from './client'

export function fetchCallConfiguration() {
  return apiClient.get('/calls/config/')
}

export function fetchConversationCall(conversationId) {
  return apiClient.get(`/conversations/${conversationId}/calls/`)
}

export function startConversationCall(conversationId, { mode, offer }) {
  return apiClient.post(`/conversations/${conversationId}/calls/`, { mode, offer })
}

export function fetchIncomingCalls() {
  return apiClient.get('/calls/incoming/')
}

export function fetchCallSession(callId, { afterId = 0 } = {}) {
  const query = new URLSearchParams({
    after_id: String(afterId),
    include_answer: 'true',
  })
  return apiClient.get(`/calls/${callId}/?${query.toString()}`)
}

export function answerCall(callId, answer) {
  return apiClient.post(`/calls/${callId}/answer/`, { answer })
}

export function sendCallCandidate(callId, candidate) {
  return apiClient.post(`/calls/${callId}/signals/`, { candidate })
}

export function endCall(callId, action) {
  return apiClient.post(`/calls/${callId}/end/`, { action })
}

export async function fetchCallHistory() {
  const history = await apiClient.getAllPages('/calls/history/')
  const rows = unwrapPagination(history)
  return Array.isArray(rows) ? rows : []
}
