import { API_ORIGIN, authToken, get, post, uploadForm } from './api'

const CONVERSATIONS_BASE = '/conversations'

function subscribeToCallEvents(onEvent, { onOpen, onError } = {}) {
  let socket = null
  let retryTimer = null
  let retryDelay = 1_000
  let closed = false

  const connect = () => {
    if (closed) return
    const token = authToken.get()
    if (!token || typeof WebSocket === 'undefined') {
      retryTimer = window.setTimeout(connect, retryDelay)
      retryDelay = Math.min(retryDelay * 2, 15_000)
      return
    }

    const protocol = API_ORIGIN.startsWith('https:') ? 'wss:' : 'ws:'
    socket = new WebSocket(`${protocol}//${new URL(API_ORIGIN).host}/ws/calls/`, ['jwt', token])
    socket.onopen = () => {
      retryDelay = 1_000
      onOpen?.()
    }
    socket.onmessage = ({ data }) => {
      try {
        const message = JSON.parse(data)
        if (
          message
          && typeof message.event === 'string'
          && message.payload
          && typeof message.payload === 'object'
          && !Array.isArray(message.payload)
        ) {
          onEvent(message)
        } else {
          onError?.(new Error('Received an invalid call event.'))
        }
      } catch (error) {
        onError?.(error)
      }
    }
    socket.onerror = () => onError?.(new Error('Call signaling connection failed.'))
    socket.onclose = () => {
      if (closed) return
      retryTimer = window.setTimeout(connect, retryDelay)
      retryDelay = Math.min(retryDelay * 2, 15_000)
    }
  }

  connect()

  return {
    send(event, payload) {
      if (typeof WebSocket === 'undefined' || socket?.readyState !== WebSocket.OPEN) return false
      socket.send(JSON.stringify({ event, payload }))
      return true
    },
    close() {
      closed = true
      window.clearTimeout(retryTimer)
      socket?.close()
    },
  }
}

/**
 * Service for the standalone Chat app.
 *
 * The existing `messageService` and `/messages` UI are intentionally left
 * untouched. This service only adds the endpoints the chat app needs:
 * presence heartbeat, typing signals and conversation search.
 */
export const chatService = {
  listConversations: (params) => get(CONVERSATIONS_BASE, params),
  getConversation:   (id) => get(`${CONVERSATIONS_BASE}/${id}/`),
  createConversation: (body) => post(`${CONVERSATIONS_BASE}/create/`, body),
  getMessages:       (convId, params) => get(`${CONVERSATIONS_BASE}/${convId}/messages/`, params),
  sendMessage:       (convId, body) => post(`${CONVERSATIONS_BASE}/${convId}/messages/`, body),
  sendMessageWithAttachment: (convId, formData) =>
    uploadForm(`${CONVERSATIONS_BASE}/${convId}/messages/`, formData),
  acceptConversation: (id) => post(`${CONVERSATIONS_BASE}/${id}/accept/`),
  rejectConversation: (id) => post(`${CONVERSATIONS_BASE}/${id}/reject/`),
  setTyping:          (convId) => post(`${CONVERSATIONS_BASE}/${convId}/typing/`),
  getUnreadCount:     () => get(`${CONVERSATIONS_BASE}/unread-count/`),
  heartbeat:          () => post('/auth/presence/'),
  getCallConfiguration: () => get('/calls/config/'),
  getIncomingCalls:    () => get('/calls/incoming/'),
  getCallHistory:      (conversationId) => get(
    '/calls/history/',
    conversationId ? { conversation_id: conversationId } : undefined,
  ),
  subscribeToCallEvents,
  getActiveCall:      (conversationId) => get(`${CONVERSATIONS_BASE}/${conversationId}/calls/`),
  startCall:          (conversationId, body) => post(`${CONVERSATIONS_BASE}/${conversationId}/calls/`, body),
  getCall:            (callId, afterId = 0, includeAnswer = false) =>
    get(`/calls/${callId}/`, {
      after_id: afterId,
      include_answer: includeAnswer ? 'true' : undefined,
    }),
  answerCall:         (callId, body) => post(`/calls/${callId}/answer/`, body),
  sendCallCandidate:  (callId, body) => post(`/calls/${callId}/signals/`, body),
  endCall:            (callId, body) => post(`/calls/${callId}/end/`, body),
}
