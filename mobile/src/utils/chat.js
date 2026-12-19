// Pure presentation helpers for the demo Chat screens.

import { DEMO_CHAT_REJECTION_BLOCK_MS } from '../services/mock/chatData'

const MINUTE = 60 * 1000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

export function formatChatTime(dateString) {
  if (!dateString) return ''
  const date = new Date(dateString)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
}

export function formatLastSeen(dateString) {
  if (!dateString) return 'Offline'
  const date = new Date(dateString)
  if (Number.isNaN(date.getTime())) return 'Offline'
  const diff = Date.now() - date.getTime()
  if (diff < MINUTE) return 'Last seen just now'
  if (diff < HOUR) return `Last seen ${Math.floor(diff / MINUTE)}m ago`
  if (diff < DAY) return `Last seen ${Math.floor(diff / HOUR)}h ago`
  const days = Math.floor(diff / DAY)
  if (days === 1) return 'Last seen yesterday'
  if (days < 7) return `Last seen ${days}d ago`
  return `Last seen ${date.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' })}`
}

export function formatChatRelative(dateString) {
  if (!dateString) return ''
  const date = new Date(dateString)
  if (Number.isNaN(date.getTime())) return ''
  const diff = Date.now() - date.getTime()
  if (diff < MINUTE) return 'Now'
  if (diff < HOUR) return `${Math.floor(diff / MINUTE)}m`
  if (diff < DAY) return `${Math.floor(diff / HOUR)}h`
  const days = Math.floor(diff / DAY)
  if (days === 1) return 'Yesterday'
  if (days < 7) return `${days}d`
  return date.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' })
}

export function getRejectionRemaining(rejectedAt) {
  if (!rejectedAt) return 0
  const then = new Date(rejectedAt).getTime()
  if (Number.isNaN(then)) return 0
  return Math.max(0, DEMO_CHAT_REJECTION_BLOCK_MS - (Date.now() - then))
}

export function formatRemaining(ms) {
  if (ms <= 0) return ''
  const hours = Math.floor(ms / HOUR)
  const minutes = Math.floor((ms % HOUR) / MINUTE)
  return hours > 0 ? `${hours}h ${minutes}m remaining` : `${minutes}m remaining`
}

export function messagePreview(message) {
  if (!message) return 'No messages yet'
  if (message.content) return message.content
  return message.attachment ? 'Sent an attachment' : 'No messages yet'
}
