/**
 * helpers.js — Pure utility functions (no side-effects).
 * Each function is independently importable for tree-shaking.
 */

export function formatCurrency(amount, { decimals = 0 } = {}) {
  return new Intl.NumberFormat('en-NG', {
    style: 'currency',
    currency: 'NGN',
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(amount)
}

/**
 * Human-readable relative time string.
 * @param {string|Date} date
 * @returns {string}  e.g. '2h ago', 'in 3d'
 */
export function timeAgo(date) {
  const rtf  = new Intl.RelativeTimeFormat('en', { numeric: 'auto' })
  const diff = (new Date(date) - Date.now()) / 1000
  const abs  = Math.abs(diff)
  if (abs < 60)      return rtf.format(Math.round(diff),         'second')
  if (abs < 3600)    return rtf.format(Math.round(diff / 60),    'minute')
  if (abs < 86400)   return rtf.format(Math.round(diff / 3600),  'hour')
  if (abs < 2592000) return rtf.format(Math.round(diff / 86400), 'day')
  return                     rtf.format(Math.round(diff / 2592000), 'month')
}

/**
 * Truncate a string to maxLength characters, appending '…'.
 * @param {string} str
 * @param {number} maxLength
 * @returns {string}
 */
/** Avatar fallback initials: "Ada Obi" → "AO". */
export function initials(name) {
  return (name || 'B')
    .split(' ')
    .map((part) => part[0])
    .join('')
    .slice(0, 2)
    .toUpperCase()
}

export function truncate(str, maxLength = 60) {
  if (!str || str.length <= maxLength) return str
  return str.slice(0, maxLength).trimEnd() + '…'
}

/**
 * Build a CSS class string from a boolean map.
 * @param {Record<string, boolean|undefined|null>} classes
 * @returns {string}
 * @example  clsx({ btn: true, 'btn--active': isActive }) → 'btn btn--active'
 */
export function clsx(classes) {
  return Object.entries(classes)
    .filter(([, v]) => Boolean(v))
    .map(([k])      => k)
    .join(' ')
}

/**
 * Safely parse JSON — returns fallback on parse error.
 * @template T
 * @param {string} str
 * @param {T} [fallback]
 * @returns {T}
 */
export function safeJsonParse(str, fallback = null) {
  try { return JSON.parse(str) } catch { return fallback }
}
