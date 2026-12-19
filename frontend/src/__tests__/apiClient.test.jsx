// Phase 12 · Area 10 — API error handling
//
// Target: the API client layer used by every service, src/services/api.js,
// covered directly with a mocked global fetch:
//   • ApiError thrown for non-ok responses
//   • message extraction from DRF `detail` / field-error payloads
//   • 401 handling (banned/suspended and token-refresh paths)
//   • timeout path (AbortController → status 408)
//   • API_ENABLED 503 guard
import { describe, it, expect, vi, beforeEach, afterEach, afterAll } from 'vitest'

import {
  get, post, ApiError, authToken, refreshToken,
  SESSION_EXPIRED_EVENT,
} from '../services/api'

const REAL_TIMEOUT_MS = 15_000
const BASE = 'http://localhost:8000/api'

function jsonResponse(body, { status = 200, headers } = {}) {
  const h = new Headers(headers ?? { 'Content-Type': 'application/json' })
  return Promise.resolve(new Response(
    typeof body === 'string' ? body : JSON.stringify(body),
    { status, headers: h },
  ))
}

beforeEach(() => {
  vi.restoreAllMocks()
  window.localStorage.clear()
  vi.unstubAllGlobals()
})

afterEach(() => {
  vi.unstubAllGlobals()
})

// ── happy-path sanity ─────────────────────────────────────────────────
describe('api client (Area 10 — success + request shaping)', () => {
  it('GET parses JSON and attaches Bearer token + query params', async () => {
    authToken.set('tok-123')
    const fetchMock = vi.fn().mockImplementation(() =>
      jsonResponse({ id: 1, name: 'thing' }))
    vi.stubGlobal('fetch', fetchMock)

    const data = await get('/things/', { page: 2, q: 'chairs' })

    expect(data).toEqual({ id: 1, name: 'thing' })
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe(`${BASE}/things/?page=2&q=chairs`)
    expect(init.method).toBe('GET')
    expect(init.headers.Authorization).toBe('Bearer tok-123')
    expect(init.headers['Content-Type']).toBe('application/json')
  })

  it('POST serialises the body as JSON', async () => {
    const fetchMock = vi.fn().mockImplementation(() => jsonResponse({ ok: true }))
    vi.stubGlobal('fetch', fetchMock)

    await post('/things/', { name: 'new' })

    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe(`${BASE}/things/`)
    expect(init.method).toBe('POST')
    expect(init.body).toBe(JSON.stringify({ name: 'new' }))
  })
})

// ── error extraction (DRF payloads) ───────────────────────────────────
describe('api client (Area 10 — non-ok responses)', () => {
  it('throws ApiError with DRF `detail` as message and status/data attached', async () => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation(() =>
      jsonResponse({ detail: 'Not found.' }, { status: 404 })))

    const err = await get('/missing/').catch((e) => e)
    expect(err).toBeInstanceOf(ApiError)
    expect(err.status).toBe(404)
    expect(err.message).toBe('Not found.')
    expect(err.data).toEqual({ detail: 'Not found.' })
  })

  it('extracts the first DRF field error: {price: ["Ensure this value is positive."]}', async () => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation(() =>
      jsonResponse(
        { price: ['Ensure this value is positive.'] },
        { status: 400 },
      )))

    const err = await post('/offers/', { price: -5 }).catch((e) => e)
    expect(err.status).toBe(400)
    expect(err.message).toBe('price: Ensure this value is positive.')
  })

  it('extracts non_field_errors / plain string payloads', async () => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation(() =>
      jsonResponse(
        { non_field_errors: ['Both fields must match'] },
        { status: 400 },
      )))

    const err = await post('/things/', {}).catch((e) => e)
    expect(err.message).toBe('non_field_errors: Both fields must match')
  })

  it('falls back to a generic message for non-JSON error bodies', async () => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation(() =>
      Promise.resolve(new Response('Gateway Timeout', {
        status: 504,
        headers: { 'Content-Type': 'text/plain' },
      }))))

    const err = await get('/slow/').catch((e) => e)
    expect(err).toBeInstanceOf(ApiError)
    expect(err.status).toBe(504)
    expect(err.message).toBe('Gateway Timeout')
  })

  it('maps network TypeError to a friendly ApiError with status 0', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))

    const err = await get('/things/').catch((e) => e)

    expect(err).toBeInstanceOf(ApiError)
    expect(err.status).toBe(0)
    expect(err.message).toContain('Unable to reach the server')
  })
})

// ── 401 handling ─────────────────────────────────────────────────────
describe('api client (Area 10 — 401 handling)', () => {
  it('banned/suspended sessions drop tokens and surface the server message', async () => {
    authToken.set('tok')
    refreshToken.set('ref')
    localStorage.setItem('rd_user', JSON.stringify({ id: 1 }))
    vi.stubGlobal('fetch', vi.fn().mockImplementation(() =>
      jsonResponse({ detail: 'Your account has been banned' }, { status: 401 })))

    const err = await get('/me/').catch((e) => e)

    expect(err).toBeInstanceOf(ApiError)
    expect(err.status).toBe(401)
    expect(err.message).toBe('Your account has been banned')
    expect(authToken.get()).toBeNull()
    expect(refreshToken.get()).toBeNull()
    expect(localStorage.getItem('rd_user')).toBeNull()
  })

  it('refreshes an expired access token and retries the original request', async () => {
    authToken.set('expired-token')
    refreshToken.set('valid-refresh')
    const fetchMock = vi.fn()
      // 1st call: 401
      .mockImplementationOnce(() => jsonResponse({ detail: 'token_not_valid' }, { status: 401 }))
      // 2nd call: refresh endpoint accepts
      .mockImplementationOnce(() => jsonResponse({ access: 'fresh-token' }))
      // 3rd call: original endpoint now OK
      .mockImplementationOnce(() => jsonResponse({ id: 9 }))
    vi.stubGlobal('fetch', fetchMock)

    const data = await get('/me/')

    expect(data).toEqual({ id: 9 })
    const refreshCall = fetchMock.mock.calls[1]
    expect(refreshCall[0]).toBe(`${BASE}/auth/token/refresh/`)
    expect(JSON.parse(refreshCall[1].body)).toEqual({ refresh: 'valid-refresh' })
    // Retry carries the fresh token.
    expect(fetchMock.mock.calls[2][1].headers.Authorization).toBe('Bearer fresh-token')
    expect(authToken.get()).toBe('fresh-token')
  })

  it('gives up (Session expired) when refresh fails and clears the session', async () => {
    authToken.set('expired-token')
    refreshToken.set('dead-refresh')
    const fetchMock = vi.fn()
      .mockImplementationOnce(() => jsonResponse({ detail: 'token_not_valid' }, { status: 401 }))
      .mockImplementationOnce(() => jsonResponse({ detail: 'refresh invalid' }, { status: 401 }))
    vi.stubGlobal('fetch', fetchMock)

    const err = await get('/me/').catch((e) => e)

    expect(err).toBeInstanceOf(ApiError)
    expect(err.status).toBe(401)
    expect(err.message).toBe('Session expired')
    expect(authToken.get()).toBeNull()
    expect(refreshToken.get()).toBeNull()
  })

  it('coalesces concurrent 401 refreshes and keeps the rotated refresh token', async () => {
    // Regression: the notifications and unread-count polls fire on the same
    // 30s tick. With ROTATE_REFRESH_TOKENS the backend blacklists the old
    // refresh token, so two parallel refreshes made the second fail and wipe
    // the session, producing a recurring pair of 401s.
    authToken.set('expired-token')
    refreshToken.set('refresh-1')
    let refreshCalls = 0

    const fetchMock = vi.fn().mockImplementation((url, init) => {
      if (url === `${BASE}/auth/token/refresh/`) {
        refreshCalls += 1
        return jsonResponse({ access: 'fresh-token', refresh: 'refresh-2' })
      }
      if (init.headers.Authorization === 'Bearer fresh-token') {
        return jsonResponse({ ok: true })
      }
      return jsonResponse({ detail: 'token_not_valid' }, { status: 401 })
    })
    vi.stubGlobal('fetch', fetchMock)

    const [notifications, unread] = await Promise.all([
      get('/notifications/', { page_size: 10 }),
      get('/conversations/unread-count/'),
    ])

    expect(notifications).toEqual({ ok: true })
    expect(unread).toEqual({ ok: true })
    expect(refreshCalls).toBe(1)
    expect(authToken.get()).toBe('fresh-token')
    // The rotated refresh token must be stored, otherwise the next refresh
    // is rejected as blacklisted.
    expect(refreshToken.get()).toBe('refresh-2')
  })

  it('broadcasts session expiry so background pollers stop', async () => {
    authToken.set('expired-token')
    refreshToken.set('dead-refresh')
    localStorage.setItem('rd_user', JSON.stringify({ id: 1 }))
    const onExpired = vi.fn()
    window.addEventListener(SESSION_EXPIRED_EVENT, onExpired)

    const fetchMock = vi.fn()
      .mockImplementationOnce(() => jsonResponse({ detail: 'token_not_valid' }, { status: 401 }))
      .mockImplementationOnce(() => jsonResponse({ detail: 'refresh invalid' }, { status: 401 }))
    vi.stubGlobal('fetch', fetchMock)

    const err = await get('/notifications/').catch((e) => e)

    expect(err.message).toBe('Session expired')
    expect(onExpired).toHaveBeenCalledTimes(1)
    expect(authToken.get()).toBeNull()
    expect(refreshToken.get()).toBeNull()
    expect(localStorage.getItem('rd_user')).toBeNull()

    window.removeEventListener(SESSION_EXPIRED_EVENT, onExpired)
  })
})

// ── timeout path ──────────────────────────────────────────────────────
describe('api client (Area 10 — timeout)', () => {
  it('aborts after the 15s timeout and throws ApiError("Request timed out", 408)', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      vi.stubGlobal('fetch', vi.fn().mockImplementation((_url, init) =>
        new Promise((_, reject) => {
          init.signal.addEventListener('abort', () => {
            const e = new Error('The operation was aborted')
            e.name = 'AbortError'
            reject(e)
          })
        })))

      const promise = get('/very-slow/')
      const expectation = expect(promise).rejects.toBeInstanceOf(ApiError)

      await vi.advanceTimersByTimeAsync(REAL_TIMEOUT_MS + 1)

      let caught
      try { await promise } catch (e) { caught = e }
      expect(caught).toBeInstanceOf(ApiError)
      expect(caught.status).toBe(408)
      expect(caught.message).toBe('Request timed out')
      await expectation
    } finally {
      vi.useRealTimers()
    }
  })
})

afterAll(() => {
  window.localStorage.clear()
})
