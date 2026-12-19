// DEMO chat handlers (AGENTS §9).
//
// Mirrors the shape of the website's chat service without any network calls:
// conversations are decorated with presence, typing and unread data, messages
// carry read receipts derived from the conversation read timestamps, and every
// mutation edits the in-memory demo records only. Replace these functions with
// `services/api/messaging` once the backend integration phase begins.

import {
  DEMO_CHAT_PRESENCE,
  DEMO_CHAT_TYPING_CONVERSATION,
  DEMO_CHAT_TYPING_WINDOW_MS,
} from './chatData'
import { DEMO_CONVERSATIONS, DEMO_MESSAGES, DEMO_REQUESTS, DEMO_VIEWERS } from './mockData'
import {
  acceptConversation,
  rejectConversation,
  sendMessage,
} from './mockHandlers'

function viewerFor(role) {
  return role === 'seller' ? DEMO_VIEWERS.seller : DEMO_VIEWERS.buyer
}

function findConversation(id) {
  return DEMO_CONVERSATIONS.find((conversation) => conversation.id === String(id))
}

function sortMessages(list) {
  return [...list].sort((a, b) => new Date(a.created_at) - new Date(b.created_at))
}

function minutesAgo(minutes) {
  return new Date(Date.now() - minutes * 60 * 1000).toISOString()
}

function presenceFor(userId) {
  const seed = DEMO_CHAT_PRESENCE[userId]
  if (!seed) return { online: false, lastSeenAt: null }
  return {
    online: !!seed.online,
    lastSeenAt: seed.online ? new Date().toISOString() : minutesAgo(seed.lastSeenMinutesAgo ?? 0),
  }
}

function isFreshTyping(value) {
  if (!value) return false
  const then = new Date(value).getTime()
  if (Number.isNaN(then)) return false
  const diff = Date.now() - then
  return diff >= 0 && diff < DEMO_CHAT_TYPING_WINDOW_MS
}

function unreadCount(conversation, viewerId) {
  const messages = sortMessages(DEMO_MESSAGES[conversation.id] || [])
  const lastRead = viewerId === conversation.buyer_id
    ? conversation.buyer_last_read_at
    : conversation.seller_last_read_at
  return messages.filter((message) => (
    message.sender_id !== viewerId
    && (!lastRead || new Date(message.created_at) > new Date(lastRead))
  )).length
}

function lastMessageFor(conversation) {
  return sortMessages(DEMO_MESSAGES[conversation.id] || []).pop() || null
}

function normalizeConversation(conversation, role) {
  const viewer = viewerFor(role)
  const isBuyer = viewer.id === conversation.buyer_id
  const otherId = isBuyer ? conversation.seller_id : conversation.buyer_id
  const otherName = isBuyer ? conversation.seller_name : conversation.buyer_name
  const presence = presenceFor(otherId)
  const typing = isBuyer
    ? isFreshTyping(conversation.seller_typing_at)
    : isFreshTyping(conversation.buyer_typing_at)

  return {
    ...conversation,
    viewer_role: role === 'seller' ? 'seller' : 'buyer',
    other_party: { id: otherId, name: otherName, avatar: null },
    other: {
      id: otherId,
      name: otherName,
      avatar: null,
      online: presence.online,
      last_seen_at: presence.lastSeenAt,
      typing,
    },
    last_message: lastMessageFor(conversation),
    unread_count: unreadCount(conversation, viewer.id),
    is_online: presence.online,
  }
}

// Show the seller typing once per app session for the demo conversation. This
// is a purely local simulation and expires after DEMO_CHAT_TYPING_WINDOW_MS.
let simulatedTypingDone = false

function maybeSimulateTyping(conversation, viewer) {
  if (simulatedTypingDone) return
  if (conversation.id !== DEMO_CHAT_TYPING_CONVERSATION) return
  if (conversation.status !== 'active') return
  simulatedTypingDone = true
  const now = new Date().toISOString()
  if (viewer.id === conversation.buyer_id) conversation.seller_typing_at = now
  else conversation.buyer_typing_at = now
}

function stampRead(conversation, viewerId) {
  const now = new Date().toISOString()
  if (viewerId === conversation.buyer_id) conversation.buyer_last_read_at = now
  if (viewerId === conversation.seller_id) conversation.seller_last_read_at = now
}

// A message is "read" only when it was sent by the viewer and the other party's
// read timestamp has passed it — the same rule as the backend serializer.
// Messages sent by the other party return null.
function messageWithReceipt(message, conversation, viewerId) {
  let isRead = null
  if (message.sender_id === viewerId) {
    const otherRead = viewerId === conversation.buyer_id
      ? conversation.seller_last_read_at
      : conversation.buyer_last_read_at
    isRead = !!otherRead && new Date(message.created_at) <= new Date(otherRead)
  }
  return { ...message, is_read: isRead }
}

/**
 * List the viewer's conversations, optionally filtered like the API `?q=`.
 * @param {{role?: string, query?: string}} options
 */
export function fetchChatConversations({ role, query = '' } = {}) {
  const viewer = viewerFor(role)
  const q = String(query).trim().toLowerCase()

  const list = DEMO_CONVERSATIONS
    .filter((conversation) => conversation.buyer_id === viewer.id || conversation.seller_id === viewer.id)
    .map((conversation) => normalizeConversation(conversation, role))
    .filter((conversation) => {
      if (!q) return true
      return (
        conversation.other.name.toLowerCase().includes(q)
        || String(conversation.buyer_request_title || '').toLowerCase().includes(q)
        || String(conversation.last_message?.content || '').toLowerCase().includes(q)
        || String(conversation.order_number || '').toLowerCase().includes(q)
      )
    })
    .sort((a, b) => new Date(b.updated_at) - new Date(a.updated_at))

  return Promise.resolve(list)
}

/**
 * Start a conversation about a buyer demand, mirroring the website chat app:
 * the seller sends the single automatic opening message and the conversation
 * stays `pending` until the buyer accepts it.
 *
 * Demo only — the conversation lives in memory for this app session.
 * @param {{buyerRequestId: string, demandTitle?: string, demandImage?: string}} input
 * @param {{role?: string}} options
 */
export function createChatConversation({ buyerRequestId, demandTitle, demandImage } = {}, { role } = {}) {
  if (role !== 'seller') {
    return Promise.reject(new Error('Only sellers can start a conversation with a buyer.'))
  }

  const requestId = String(buyerRequestId || '').trim()
  if (!requestId) return Promise.reject(new Error('Choose a demand to start a conversation.'))

  const request = DEMO_REQUESTS.find((item) => item.id === requestId)
  if (!request) return Promise.reject(new Error('Demand not found.'))

  const seller = DEMO_VIEWERS.seller
  if (request.buyer_id === seller.id) {
    return Promise.reject(new Error('You cannot message yourself about your own demand.'))
  }

  const existing = DEMO_CONVERSATIONS.find((conversation) => (
    conversation.buyer_request === requestId && conversation.seller_id === seller.id
  ))
  if (existing) return Promise.resolve(normalizeConversation(existing, role))

  const now = new Date().toISOString()
  const title = demandTitle || request.title
  const image = demandImage || request.image || null
  const sequence = DEMO_CONVERSATIONS.length + 1

  const conversation = {
    id: `demo-conv-${sequence}`,
    buyer_id: request.buyer_id,
    buyer_name: request.buyer_name,
    seller_id: seller.id,
    seller_name: seller.name,
    order: null,
    buyer_request: requestId,
    buyer_request_title: title,
    buyer_request_image: image,
    status: 'pending',
    rejected_at: null,
    rejection_count: 0,
    buyer_last_read_at: null,
    seller_last_read_at: now,
    created_at: now,
    updated_at: now,
  }

  DEMO_CONVERSATIONS.push(conversation)
  DEMO_MESSAGES[conversation.id] = [
    {
      id: `demo-message-auto-${sequence}`,
      conversation: conversation.id,
      sender_id: seller.id,
      sender_name: seller.name,
      content: `I am interested in your demand for "${title}".`,
      attachment: null,
      created_at: now,
      updated_at: now,
    },
  ]

  return Promise.resolve(normalizeConversation(conversation, role))
}

export function fetchChatConversation(id, { role } = {}) {
  const conversation = findConversation(id)
  if (!conversation) return Promise.reject(new Error('Conversation not found'))
  const viewer = viewerFor(role)
  if (conversation.buyer_id !== viewer.id && conversation.seller_id !== viewer.id) {
    return Promise.reject(new Error('Conversation not found'))
  }
  maybeSimulateTyping(conversation, viewer)
  return Promise.resolve(normalizeConversation(conversation, role))
}

/**
 * Like the API message list: opening the conversation advances the viewer's
 * read timestamp, then each of the viewer's own messages reports whether the
 * other party has read it. The returned list is chronological.
 */
export function fetchChatMessages(id, { role } = {}) {
  const conversation = findConversation(id)
  if (!conversation) return Promise.reject(new Error('Conversation not found'))
  const viewer = viewerFor(role)
  if (conversation.buyer_id !== viewer.id && conversation.seller_id !== viewer.id) {
    return Promise.reject(new Error('Conversation not found'))
  }

  const messages = sortMessages(DEMO_MESSAGES[conversation.id] || [])
  stampRead(conversation, viewer.id)
  return Promise.resolve(messages.map((message) => messageWithReceipt(message, conversation, viewer.id)))
}

export function sendChatMessage(id, { content, attachment } = {}, { role } = {}) {
  return sendMessage(id, { content, attachment }, { role }).then((message) => {
    const conversation = findConversation(id)
    if (!conversation) return message
    const viewer = viewerFor(role)
    // Clear the sender's typing state as soon as the message goes out.
    if (viewer.id === conversation.buyer_id) conversation.buyer_typing_at = null
    if (viewer.id === conversation.seller_id) conversation.seller_typing_at = null
    return messageWithReceipt(message, conversation, viewer.id)
  })
}

export function acceptChatConversation(id, { role } = {}) {
  return acceptConversation(id, { role }).then(() => fetchChatConversation(id, { role }))
}

export function rejectChatConversation(id, { role } = {}) {
  return rejectConversation(id, { role }).then(() => fetchChatConversation(id, { role }))
}

/**
 * Record the viewer as typing. The other party sees `other.typing === true`
 * until DEMO_CHAT_TYPING_WINDOW_MS elapses. Only active conversations qualify.
 */
export function setChatTyping(id, { role } = {}) {
  const conversation = findConversation(id)
  if (!conversation) return Promise.reject(new Error('Conversation not found'))
  const viewer = viewerFor(role)
  if (conversation.status !== 'active') return Promise.resolve(false)
  if (conversation.buyer_id !== viewer.id && conversation.seller_id !== viewer.id) {
    return Promise.reject(new Error('Conversation not found'))
  }
  const now = new Date().toISOString()
  if (viewer.id === conversation.buyer_id) conversation.buyer_typing_at = now
  if (viewer.id === conversation.seller_id) conversation.seller_typing_at = now
  return Promise.resolve(true)
}

export function fetchChatUnreadCount({ role } = {}) {
  const viewer = viewerFor(role)
  const total = DEMO_CONVERSATIONS
    .filter((conversation) => conversation.buyer_id === viewer.id || conversation.seller_id === viewer.id)
    .reduce((sum, conversation) => sum + unreadCount(conversation, viewer.id), 0)
  return Promise.resolve(total)
}
