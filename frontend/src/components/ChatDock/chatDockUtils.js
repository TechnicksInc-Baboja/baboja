// Presentation helpers for the popup Chat dock.
//
// These mirror the formatting used by the full Chat app so a conversation
// looks the same in both places. Pure functions only — no network calls.

const DAY_MS = 86_400_000

export const REJECTION_BLOCK_MS = DAY_MS

export function extractArray(data) {
  if (Array.isArray(data)) return data
  if (data && Array.isArray(data.results)) return data.results
  return []
}

export function formatTime(dateStr) {
  if (!dateStr) return ''
  const date = new Date(dateStr)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
}

export function formatRelativeTime(dateStr) {
  if (!dateStr) return ''
  const date = new Date(dateStr)
  if (Number.isNaN(date.getTime())) return ''
  const diffMins = Math.floor((Date.now() - date.getTime()) / 60_000)
  if (diffMins < 1) return 'Now'
  if (diffMins < 60) return `${diffMins}m`
  const diffHours = Math.floor(diffMins / 60)
  if (diffHours < 24) return `${diffHours}h`
  const diffDays = Math.floor(diffHours / 24)
  if (diffDays === 1) return 'Yesterday'
  if (diffDays < 7) return `${diffDays}d`
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: date.getFullYear() !== new Date().getFullYear() ? 'numeric' : undefined,
  })
}

export function formatLastSeen(dateStr) {
  if (!dateStr) return 'Offline'
  const date = new Date(dateStr)
  if (Number.isNaN(date.getTime())) return 'Offline'
  const diffMins = Math.floor((Date.now() - date.getTime()) / 60_000)
  if (diffMins < 1) return 'Last seen just now'
  if (diffMins < 60) return `Last seen ${diffMins}m ago`
  const diffHours = Math.floor(diffMins / 60)
  if (diffHours < 24) return `Last seen ${diffHours}h ago`
  const diffDays = Math.floor(diffHours / 24)
  if (diffDays === 1) return 'Last seen yesterday'
  if (diffDays < 7) return `Last seen ${diffDays}d ago`
  return `Last seen ${date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`
}

export function getDayLabel(dateStr) {
  if (!dateStr) return ''
  const date = new Date(dateStr)
  if (Number.isNaN(date.getTime())) return ''
  const now = new Date()
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const target = new Date(date.getFullYear(), date.getMonth(), date.getDate())
  const diffDays = Math.round((today - target) / DAY_MS)
  if (diffDays === 0) return 'Today'
  if (diffDays === 1) return 'Yesterday'
  return date.toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
    year: date.getFullYear() !== now.getFullYear() ? 'numeric' : undefined,
  })
}

export function nameToColor(name) {
  if (!name) return '#64748B'
  let hash = 0
  for (let i = 0; i < name.length; i++) hash = name.charCodeAt(i) + ((hash << 5) - hash)
  const palette = ['#2563EB', '#16A34A', '#7C3AED', '#DC2626', '#D97706', '#0891B2', '#DB2777', '#65A30D']
  return palette[Math.abs(hash) % palette.length]
}

export function getOtherParty(conv, currentUserEmail) {
  const viewerEmail = String(currentUserEmail || '').trim().toLowerCase()
  const buyerEmail = String(conv?.buyer || '').trim().toLowerCase()
  const sellerEmail = String(conv?.seller || '').trim().toLowerCase()
  const viewerIsBuyer = Boolean(viewerEmail) && viewerEmail === buyerEmail
  const viewerIsSeller = Boolean(viewerEmail) && viewerEmail === sellerEmail

  // An empty/not-yet-loaded account email must not fall through to the seller
  // branch: that briefly showed the wrong person and the wrong presence.
  if (!viewerIsBuyer && !viewerIsSeller) {
    return {
      email: null,
      name: '—',
      avatar: null,
      color: '#64748B',
      online: false,
      lastSeenAt: null,
      typing: false,
    }
  }

  return {
    email: viewerIsBuyer ? conv.seller : conv.buyer,
    name: (viewerIsBuyer ? conv.seller_name : conv.buyer_name)
      || (viewerIsBuyer ? conv.seller : conv.buyer)
      || '—',
    avatar: viewerIsBuyer ? conv.seller_avatar : conv.buyer_avatar,
    color: nameToColor(viewerIsBuyer ? conv.seller : conv.buyer),
    online: viewerIsBuyer ? !!conv.seller_is_online : !!conv.buyer_is_online,
    lastSeenAt: viewerIsBuyer ? conv.seller_last_seen_at : conv.buyer_last_seen_at,
    typing: viewerIsBuyer ? !!conv.seller_typing : !!conv.buyer_typing,
  }
}

export function getRejectionRemaining(rejectedAt) {
  if (!rejectedAt) return 0
  const then = new Date(rejectedAt).getTime()
  if (Number.isNaN(then)) return 0
  return Math.max(0, REJECTION_BLOCK_MS - (Date.now() - then))
}

export function formatRemaining(ms) {
  if (ms <= 0) return ''
  const hours = Math.floor(ms / 3_600_000)
  const mins = Math.floor((ms % 3_600_000) / 60_000)
  return hours > 0 ? `${hours}h ${mins}m remaining` : `${mins}m remaining`
}

export function groupMessages(messages) {
  const groups = []
  let lastDay = null
  messages.forEach((message) => {
    const day = getDayLabel(message.created_at)
    if (day !== lastDay) {
      groups.push({ type: 'divider', key: `day-${day}`, label: day })
      lastDay = day
    }
    groups.push({ type: 'message', key: `message-${message.id}`, message })
  })
  return groups
}

export function messagePreview(message) {
  if (!message) return 'No messages yet'
  if (message.content) return message.content
  return message.attachment ? 'Sent an attachment' : 'No messages yet'
}

export function isImageAttachment(url) {
  if (!url) return false
  const ext = String(url).split('?')[0].split('.').pop()?.toLowerCase()
  return ['jpg', 'jpeg', 'png', 'gif', 'webp', 'svg', 'bmp', 'ico'].includes(ext)
}
