/**
 * ============================================================
 * api.js — Base Fetch API wrapper
 * ReverseEcommerce Frontend · src/services/api.js
 * ============================================================
 *
 * Provides thin, typed helpers (get, post, put, patch, del)
 * used by every service module. Never call fetch() directly.
 *
 * Features
 * ────────
 *  • Automatic JSON serialisation / deserialisation
 *  • Bearer token injection from localStorage
 *  • Structured ApiError (message + status + body)
 *  • 15-second AbortController timeout
 *  • Query-string builder
 *
 * Configuration (env vars)
 * ────────────────────────
 *  VITE_API_BASE_URL   Backend base URL
 *                      Default: http://localhost:8000/api
 *
 * Usage
 * ─────
 *  import { get, post } from './api'
 *  const list    = await get('/demands', { page: 1, limit: 20 })
 *  const session = await post('/auth/login', { email, password })
 *
 * Error handling
 * ──────────────
 *  All helpers throw ApiError on non-2xx or timeout.
 *  Catch in service methods or let useApi() handle it.
 *
 * ============================================================
 */

// ── Config ────────────────────────────────────────────────────────
const BASE_URL          = import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:8000/api'
const DEFAULT_TIMEOUT   = 15_000
export const API_ORIGIN = new URL(BASE_URL).origin

// ── ApiError ─────────────────────────────────────────────────────
/**
 * Structured error thrown by all API helpers.
 * @property {number}  status  HTTP status code
 * @property {unknown} data    Parsed response body (if any)
 */
export class ApiError extends Error {
  constructor(message, status, data) {
    super(message)
    this.name   = 'ApiError'
    this.status = status
    this.data   = data
  }
}

// ── Token helpers ─────────────────────────────────────────────────
const TOKEN_KEY        = 'rd_access_token'
const REFRESH_TOKEN_KEY = 'rd_refresh_token'

export const authToken = {
  get:    ()      => localStorage.getItem(TOKEN_KEY),
  set:    (token) => localStorage.setItem(TOKEN_KEY, token),
  remove: ()      => localStorage.removeItem(TOKEN_KEY),
}

export const refreshToken = {
  get:    ()       => localStorage.getItem(REFRESH_TOKEN_KEY),
  set:    (token)  => localStorage.setItem(REFRESH_TOKEN_KEY, token),
  remove: ()       => localStorage.removeItem(REFRESH_TOKEN_KEY),
}

// Broadcast when a session is definitively over (refresh token rejected) so
// the app can drop its in-memory user and stop background polling. Without
// this the UI kept polling authenticated endpoints after the tokens were
// cleared, producing a stream of 401s.
export const SESSION_EXPIRED_EVENT = 'rd:session-expired'

function clearStoredSession() {
  authToken.remove()
  refreshToken.remove()
  localStorage.removeItem('rd_user')
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT))
  }
}

// ── Build request headers ─────────────────────────────────────────
function buildHeaders(extra = {}) {
  const headers = {
    'Content-Type': 'application/json',
    Accept:         'application/json',
    ...extra,
  }
  const token = authToken.get()
  if (token) headers['Authorization'] = `Bearer ${token}`
  return headers
}

// ── Core request ──────────────────────────────────────────────────
/**
 * @param {string} method
 * @param {string} endpoint       Path relative to BASE_URL
 * @param {object} [body]         Request body (POST / PUT / PATCH)
 * @param {object} [query]        Key-value query params
 * @param {object} [headers]      Extra headers
 * @returns {Promise<unknown>}    Parsed JSON response
 * @throws  {ApiError}
 */
async function request(method, endpoint, { body, query, headers: extraHeaders } = {}) {
  const url = new URL(`${BASE_URL}${endpoint}`)
  if (query) {
    Object.entries(query).forEach(([k, v]) => {
      if (v !== undefined && v !== null) url.searchParams.set(k, String(v))
    })
  }

  const controller = new AbortController()
  const timer      = setTimeout(() => controller.abort(), DEFAULT_TIMEOUT)

  try {
    const tokenUsed = authToken.get()
    const response = await fetch(url.toString(), {
      method,
      headers: buildHeaders(extraHeaders),
      body:    body ? JSON.stringify(body) : undefined,
      signal:  controller.signal,
    })
    clearTimeout(timer)

    const contentType = response.headers.get('Content-Type') ?? ''
    const data = contentType.includes('application/json')
      ? await response.json()
      : await response.text()

    if (response.status === 401 && !endpoint.includes('/auth/refresh/')) {
      const serverMsg = data && typeof data === 'object' ? (data.detail || data.message) : ''
      if (serverMsg && (serverMsg.toLowerCase().includes('banned') || serverMsg.toLowerCase().includes('suspended'))) {
        clearStoredSession()
        throw new ApiError(serverMsg, 401, data)
      }

      const tokenNow = authToken.get()
      if (tokenNow && tokenUsed && tokenNow !== tokenUsed) {
        // Another request (or another tab) already refreshed while this one
        // was in flight. Retry with the newer token instead of starting a
        // second, unnecessary refresh.
        return request(method, endpoint, { body, query, headers: extraHeaders })
      }

      if (tokenNow) {
        const refreshed = await tryRefreshToken()
        if (refreshed) {
          return request(method, endpoint, { body, query, headers: extraHeaders })
        }
        clearStoredSession()
        // Refresh failed/expired — always present this as an expired session
        // (the underlying token_not_valid detail is kept in `data`).
        throw new ApiError('Session expired', 401, data)
      }
    }

    if (!response.ok) {
      let message = `Request failed with status ${response.status}`
      if (typeof data === 'string' && data.trim()) {
        // Non-JSON error body (e.g. gateway "Gateway Timeout" page).
        message = data.trim()
      } else if (typeof data === 'object' && data) {
        const detail = data.detail ?? data.message ?? data.error
        if (typeof detail === 'string') {
          message = detail
        } else {
          const entry = Object.entries(data).find(([_, v]) => Array.isArray(v) && v.length > 0)
          if (entry) {
            message = `${entry[0]}: ${entry[1][0]}`
          } else {
            const strEntry = Object.entries(data).find(([_, v]) => typeof v === 'string')
            if (strEntry) message = `${strEntry[0]}: ${strEntry[1]}`
          }
        }
      }
      throw new ApiError(message, response.status, data)
    }

    return data
  } catch (err) {
    clearTimeout(timer)
    if (err.name === 'AbortError') throw new ApiError('Request timed out', 408)
    if (err instanceof TypeError) {
      throw new ApiError('Unable to reach the server. Please check your connection and try again.', 0)
    }
    throw err
  }
}

// ── Token refresh (raw fetch to avoid circular imports) ────────────
//
// Two things matter here:
//
// 1. Single-flight. When several requests get a 401 at the same time (the
//    header notifications poll and the sidebar unread-count poll both run on
//    a 30s tick), they must share ONE refresh call. The backend rotates
//    refresh tokens and blacklists the old one, so two parallel refreshes
//    would make the second one fail and wipe the freshly issued session.
// 2. Persist the rotated refresh token. ``ROTATE_REFRESH_TOKENS`` is on, so
//    the response contains a new ``refresh`` value; keeping the old one means
//    the next refresh is rejected as blacklisted.
let refreshInFlight = null

async function tryRefreshToken() {
  if (refreshInFlight) return refreshInFlight

  refreshInFlight = (async () => {
    const stored = refreshToken.get()
    if (!stored) return false
    const accessBefore = authToken.get()
    try {
      const res = await fetch(`${BASE_URL}/auth/token/refresh/`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh: stored }),
      })
      if (!res.ok) {
        // Another tab may have rotated the refresh token while this request
        // was in flight. If storage now holds different tokens, that tab
        // already refreshed us — use its result instead of ending the
        // session.
        return refreshToken.get() !== stored || authToken.get() !== accessBefore
      }
      const data = await res.json()
      if (!data.access) return false
      authToken.set(data.access)
      if (data.refresh) refreshToken.set(data.refresh)
      return true
    } catch { return false }
  })()

  try {
    return await refreshInFlight
  } finally {
    refreshInFlight = null
  }
}

// ── Public HTTP helpers ───────────────────────────────────────────
/** GET    /endpoint?query */
export const get   = (endpoint, query)  => request('GET',    endpoint, { query })
/** POST   /endpoint  body, optional request options */
export const post  = (endpoint, body, options = {}) => request('POST', endpoint, { ...options, body })
/** PUT    /endpoint  body */
export const put   = (endpoint, body)   => request('PUT',    endpoint, { body })
/** PATCH  /endpoint  body */
export const patch = (endpoint, body)   => request('PATCH',  endpoint, { body })
/** DELETE /endpoint */
export const del   = (endpoint)         => request('DELETE', endpoint)

export async function uploadForm(endpoint, formData) {
  const url = new URL(`${BASE_URL}${endpoint}`)
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), DEFAULT_TIMEOUT)
  try {
    const headers = { Accept: 'application/json' }
    const token = authToken.get()
    if (token) headers.Authorization = `Bearer ${token}`

    const response = await fetch(url.toString(), {
      method: 'POST',
      headers,
      body: formData,
      signal: controller.signal,
    })
    clearTimeout(timer)

    const contentType = response.headers.get('Content-Type') ?? ''
    const data = contentType.includes('application/json')
      ? await response.json()
      : await response.text()

    if (response.status === 401) {
      const refreshed = await tryRefreshToken()
      if (refreshed) {
        clearTimeout(timer)
        return uploadForm(endpoint, formData)
      }
      clearStoredSession()
      throw new ApiError('Session expired', 401)
    }

    if (!response.ok) {
      let message = `Upload failed with status ${response.status}`
      if (typeof data === 'object' && data) {
        message = data.detail ?? data.message ?? data.error ?? message
        if (typeof message !== 'string') {
          const first = Object.values(data).flat().find(v => typeof v === 'string')
          if (first) message = first
        }
      }
      throw new ApiError(message, response.status, data)
    }

    return data
  } catch (err) {
    clearTimeout(timer)
    if (err.name === 'AbortError') throw new ApiError('Upload timed out', 408)
    if (err instanceof TypeError) {
      throw new ApiError('Unable to reach the server. Please check your connection and try again.', 0)
    }
    throw err
  }
}
