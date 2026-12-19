// Live messaging handlers backed by `/conversations/…` (see
// backend/messaging/views.py).
//
// The API exposes only the two participants' email addresses (DRF
// `StringRelatedField`), not their ids. The chat screens compare `sender_id`
// and `buyer_id`/`seller_id`, so the conversation is decorated here with:
// - `viewer_role` derived by matching the signed-in email to buyer/seller
// - the viewer's real user id on their own side, and a stable synthetic id on
//   the other side (the screen only needs it to tell the two parties apart)
// - `other` / `other_party` presence and typing copies for each screen

import { apiClient, unwrapPagination } from './client'
import { getCurrentUser } from './currentUser'
import {
  absoluteMediaUrl,
  attachmentNameFrom,
  attachmentTypeFrom,
} from './uploads'

function asList(payload) {
  const list = unwrapPagination(payload)
  return Array.isArray(list) ? list : []
}

/**
 * Normalise one message.
 *
 * The serializer returns `attachment` as a signed, relative API URL (never an
 * object) so the bubble can render it directly. `Image`/video/audio players and
 * `Linking.openURL` need an absolute URL, so the path is resolved against the
 * API origin here. It carries no filename or MIME type, so the type is inferred
 * from the URL and the label stays generic.
 */
function decorateMessage(raw = {}) {
  const { attachment, ...rest } = raw
  return {
    ...rest,
    attachment:
      typeof attachment === 'string' && attachment
        ? {
            url: absoluteMediaUrl(attachment),
            name: attachmentNameFrom(attachment),
            type: attachmentTypeFrom(attachment),
          }
        : attachment ?? null,
  }
}

function sameEmail(a, b) {
  return !!a && !!b && String(a).toLowerCase() === String(b).toLowerCase()
}

function decorateConversation(raw = {}) {
  const user = getCurrentUser()
  const isSeller = sameEmail(user?.email, raw.seller)
  const viewerRole = isSeller ? 'seller' : 'buyer'
  const otherRole = isSeller ? 'buyer' : 'seller'
  const myId = user?.id ?? null
  const otherId = `${otherRole}-${raw.id}`

  const otherName =
    otherRole === 'seller' ? raw.seller_name : raw.buyer_name
  const otherAvatar =
    otherRole === 'seller' ? raw.seller_avatar : raw.buyer_avatar
  const otherOnline =
    otherRole === 'seller' ? raw.seller_is_online : raw.buyer_is_online
  const otherLastSeen =
    otherRole === 'seller' ? raw.seller_last_seen_at : raw.buyer_last_seen_at
  const otherTyping =
    otherRole === 'seller' ? raw.seller_typing : raw.buyer_typing

  return {
    ...raw,
    viewer_role: viewerRole,
    buyer_id: viewerRole === 'buyer' ? myId : otherId,
    seller_id: viewerRole === 'seller' ? myId : otherId,
    buyer_name: raw.buyer_name,
    seller_name: raw.seller_name,
    other: {
      id: otherId,
      role: otherRole,
      name: otherName || 'User',
      avatar: otherAvatar ?? null,
      online: !!otherOnline,
      last_seen_at: otherLastSeen ?? null,
      typing: !!otherTyping,
    },
    other_party: {
      id: otherId,
      name: otherName || 'User',
      avatar: otherAvatar ?? null,
    },
    unread_count: raw.unread_count ?? 0,
    last_message: raw.last_message ?? null,
    buyer_request_title: raw.buyer_request_title ?? '',
    buyer_request_image: raw.buyer_request_image ?? null,
  }
}

export async function fetchChatConversations({ q, order } = {}) {
  const params = new URLSearchParams()
  if (q) params.set('q', String(q).trim())
  if (order) params.set('order', String(order))
  const query = params.toString()
  const list = await apiClient.getAllPages(
    `/conversations/${query ? `?${query}` : ''}`,
    { pageSize: 100 }
  )
  return asList(list)
    .map(decorateConversation)
    .sort((a, b) => new Date(b.updated_at) - new Date(a.updated_at))
}

export async function createChatConversation(buyerRequestId, { offerId } = {}) {
  const payload = { buyer_request: buyerRequestId }
  if (offerId != null) payload.offer_id = offerId
  return decorateConversation(
    await apiClient.post('/conversations/create/', payload)
  )
}

export async function fetchChatConversation(id) {
  return decorateConversation(await apiClient.get(`/conversations/${id}/`))
}

export async function fetchChatMessagePage(conversationId, { beforeId } = {}) {
  const params = new URLSearchParams({ page_size: '50' })
  if (beforeId != null) params.set('before_id', String(beforeId))
  const payload = await apiClient.get(
    `/conversations/${conversationId}/messages/?${params.toString()}`
  )
  return {
    messages: asList(payload)
      .map(decorateMessage)
      .sort((a, b) => new Date(a.created_at) - new Date(b.created_at) || a.id - b.id),
    hasMore: Boolean(payload?.next),
  }
}

export async function fetchChatMessages(conversationId, { afterId } = {}) {
  const path = `/conversations/${conversationId}/messages/`
  const payload = afterId != null
    ? await apiClient.getAllPages(`${path}?after_id=${encodeURIComponent(afterId)}`, { pageSize: 50 })
    : await apiClient.getAllPages(path)
  return asList(payload)
    .map(decorateMessage)
    .sort((a, b) => new Date(a.created_at) - new Date(b.created_at) || a.id - b.id)
}

/**
 * Send a message, with or without an attachment.
 *
 * Text goes out as JSON; an attachment switches the request to
 * `multipart/form-data` (`content` optional). `attachment` is a picked asset
 * (`{ uri, fileName, mimeType, fileSize }`), not a URL — the backend stores the
 * file and returns the signed link.
 */
export async function sendChatMessage(conversationId, { content, attachment } = {}) {
  const text = String(content ?? '').trim()
  if (!text && !attachment) {
    throw new Error('Write a message or attach a file before sending.')
  }

  if (attachment) {
    return decorateMessage(
      await apiClient.upload(`/conversations/${conversationId}/messages/`, {
        field: 'attachment',
        file: attachment,
        parameters: text ? { content: text } : undefined,
      })
    )
  }

  return decorateMessage(
    await apiClient.post(`/conversations/${conversationId}/messages/`, {
      content: text,
    })
  )
}

export async function acceptChatConversation(id) {
  return decorateConversation(
    await apiClient.post(`/conversations/${id}/accept/`)
  )
}

export async function rejectChatConversation(id) {
  return decorateConversation(
    await apiClient.post(`/conversations/${id}/reject/`)
  )
}

export function setChatTyping(id) {
  return apiClient.post(`/conversations/${id}/typing/`)
}

export async function fetchChatUnreadCount() {
  const data = await apiClient.get('/conversations/unread-count/')
  return data?.count ?? 0
}

// ─────────────────────────────────────────────────────────────────────────────
// Compatibility aliases
//
// `(tabs)/messages.jsx` and the older `messages/[id]` route import these names.
// Keeping them here means every screen can point at the API module.
// ─────────────────────────────────────────────────────────────────────────────

export const fetchConversations = fetchChatConversations
export const fetchConversationById = fetchChatConversation
export const fetchMessages = fetchChatMessages
export const sendMessage = sendChatMessage
export const acceptConversation = acceptChatConversation
export const rejectConversation = rejectChatConversation
export const fetchUnreadMessageCount = fetchChatUnreadCount
