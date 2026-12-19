export const currencySymbol = '₦'

/**
 * `options.decimals` sets the fraction digits (0 = whole naira for listings,
 * 2 for form budgets). Omitted keeps the previous two-decimal default.
 */
export function formatCurrency(amount, options = {}) {
  const num = Number(amount)
  const decimals = Number.isInteger(options.decimals)
    ? Math.min(2, Math.max(0, options.decimals))
    : 2
  const value = Number.isNaN(num) ? 0 : num
  return `${currencySymbol}${value.toLocaleString('en-NG', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`
}

export function formatCurrencyTwoDecimals(amount) {
  return formatCurrency(amount, { decimals: 2 })
}

export function formatNumber(num) {
  if (num === null || num === undefined) return '0'
  return Number(num).toLocaleString('en-NG')
}

export function truncateText(text, maxLength = 80) {
  if (!text) return ''
  if (text.length <= maxLength) return text
  return `${text.substring(0, maxLength).trimEnd()}...`
}

export function timeAgo(dateString) {
  if (!dateString) return ''
  const date = new Date(dateString)
  if (Number.isNaN(date.getTime())) return ''
  const seconds = Math.floor((new Date() - date) / 1000)
  let interval = seconds / 31536000
  if (interval > 1) return `${Math.floor(interval)}y ago`
  interval = seconds / 2592000
  if (interval > 1) return `${Math.floor(interval)}mo ago`
  interval = seconds / 86400
  if (interval > 1) return `${Math.floor(interval)}d ago`
  interval = seconds / 3600
  if (interval > 1) return `${Math.floor(interval)}h ago`
  interval = seconds / 60
  if (interval > 1) return `${Math.floor(interval)}m ago`
  return 'just now'
}

export function formatMessageTime(dateString) {
  if (!dateString) return ''
  const date = new Date(dateString)
  if (Number.isNaN(date.getTime())) return ''
  const today = new Date()
  const isToday =
    date.getDate() === today.getDate() &&
    date.getMonth() === today.getMonth() &&
    date.getFullYear() === today.getFullYear()
  if (isToday) {
    return date.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
  }
  return date.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' })
}

export function formatRelativeShort(dateString) {
  if (!dateString) return ''
  const date = new Date(dateString)
  if (Number.isNaN(date.getTime())) return ''
  const seconds = Math.floor((new Date() - date) / 1000)
  let interval = seconds / 86400
  if (interval > 1) return `${Math.floor(interval)}d ago`
  interval = seconds / 3600
  if (interval > 1) return `${Math.floor(interval)}h ago`
  interval = seconds / 60
  if (interval > 1) return `${Math.floor(interval)}m ago`
  return 'now'
}

export function formatDayLabel(dateString) {
  if (!dateString) return ''
  const date = new Date(dateString)
  if (Number.isNaN(date.getTime())) return ''
  const today = new Date()
  const yesterday = new Date(today)
  yesterday.setDate(yesterday.getDate() - 1)
  if (
    date.getDate() === today.getDate() &&
    date.getMonth() === today.getMonth() &&
    date.getFullYear() === today.getFullYear()
  ) {
    return 'Today'
  }
  if (
    date.getDate() === yesterday.getDate() &&
    date.getMonth() === yesterday.getMonth() &&
    date.getFullYear() === yesterday.getFullYear()
  ) {
    return 'Yesterday'
  }
  return date.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
}

export function formatFullDateTime(dateString) {
  if (!dateString) return ''
  const date = new Date(dateString)
  if (Number.isNaN(date.getTime())) return ''
  try {
    return date.toLocaleString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    })
  } catch {
    return ''
  }
}

export function initials(name) {
  if (!name || typeof name !== 'string') return ''
  const parts = name.trim().split(/\s+/)
  if (parts.length === 1) return parts[0].substring(0, 2).toUpperCase()
  return (parts[0][0] + parts[1][0]).toUpperCase()
}