// Fetch-based API client for the Django REST Framework backend.
//
// Responsibilities:
// - one place for the base URL, headers, auth token and error mapping
// - JSON and multipart/form-data bodies
// - a single-flight refresh-and-retry when an authenticated call returns 401
// - pagination helpers for DRF `{count, next, previous, results}` responses
//
// Screens never call `fetch` directly; they go through the handler modules in
// this folder (see `handlers.js` / `chatHandlers.js`).

import { API_BASE_URL, API_ENABLED } from './baseConfig'
import { canUploadNatively, uploadNatively } from './nativeUpload'
import {
  clearTokens,
  getAccessToken,
  getRefreshToken,
  setTokens,
} from './tokenStore'
import { appendPickedFile } from './uploads'

export class ApiError extends Error {
  constructor(message, { status = null, data = null, fieldErrors = null } = {}) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.data = data
    this.fieldErrors = fieldErrors ?? {}
  }
}

export function unwrapPagination(response) {
  if (response && Array.isArray(response.results)) {
    return response.results
  }
  if (Array.isArray(response)) {
    return response
  }
  return response
}

function flattenErrorValue(value) {
  if (value == null) return ''
  if (typeof value === 'string') return value
  if (Array.isArray(value)) {
    return value.map(flattenErrorValue).filter(Boolean).join(' ')
  }
  if (typeof value === 'object') {
    return Object.values(value).map(flattenErrorValue).filter(Boolean).join(' ')
  }
  return String(value)
}

/**
 * Turn a DRF error payload into a human-readable message plus a per-field map
 * so forms can attach messages to the right input.
 */
export function mapApiError(error) {
  if (!error) {
    return new ApiError('Unknown API error')
  }
  if (error instanceof ApiError) {
    return error
  }
  if (error.response) {
    const { data, status } = error.response
    return new ApiError(flattenErrorValue(data) || `API error (${status})`, {
      status,
      data,
    })
  }
  if (error.request) {
    return new ApiError('Network error: no response received')
  }
  return new ApiError(error.message || 'Unknown API error')
}

function parseFieldErrors(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return {}
  const fieldErrors = {}
  Object.entries(data).forEach(([key, value]) => {
    if (key === 'detail' || key === 'non_field_errors') return
    const text = flattenErrorValue(value)
    if (text) fieldErrors[key] = text
  })
  return fieldErrors
}

function messageFromPayload(payload, status) {
  if (payload == null) return `Request failed (${status})`
  if (typeof payload === 'string') return payload
  if (typeof payload !== 'object') return String(payload)

  if (typeof payload.detail === 'string') return payload.detail
  if (Array.isArray(payload.non_field_errors) && payload.non_field_errors.length) {
    return flattenErrorValue(payload.non_field_errors)
  }

  const entries = Object.entries(payload)
    .filter(([key]) => key !== 'detail' && key !== 'non_field_errors')
    .map(([key, value]) => {
      const text = flattenErrorValue(value)
      if (!text) return ''
      const label = key.replace(/_/g, ' ')
      return `${label}: ${text}`
    })
    .filter(Boolean)

  return entries.length ? entries.join(' ') : `Request failed (${status})`
}

function isHtmlResponse(text, contentType) {
  return /(?:text\/html|application\/xhtml\+xml)/i.test(contentType ?? '')
    || /^\s*(?:<!doctype\s+html\b|<html\b)/i.test(text ?? '')
}

const NETWORK_ERROR_MESSAGE =
  'Could not reach the server. Check your connection and the API base URL.'

/** Build a `multipart/form-data` body from a picked asset plus text fields. */
function buildMultipartForm({ field, file, parameters }) {
  const form = new FormData()
  appendPickedFile(form, field, file)
  Object.entries(parameters ?? {}).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '') {
      form.append(key, String(value))
    }
  })
  return form
}

/**
 * Perform the request and normalise the transport result to `{ status, text }`.
 *
 * Native file uploads bypass React Native's FormData/XHR bridge, which rejects
 * picked `file://` assets on Android; every other body still uses `fetch`.
 */
async function sendRequest(url, { method, headers, body, multipart, signal }) {
  if (multipart) {
    if (canUploadNatively(multipart.file)) {
      return uploadNatively({
        url,
        field: multipart.field,
        file: multipart.file,
        parameters: multipart.parameters,
        headers,
        signal,
      })
    }

    const response = await fetch(url, {
      method,
      headers,
      body: buildMultipartForm(multipart),
      signal,
    })
    return {
      status: response.status,
      contentType: response.headers.get('content-type'),
      text: await response.text(),
    }
  }

  const response = await fetch(url, { method, headers, body, signal })
  return {
    status: response.status,
    contentType: response.headers.get('content-type'),
    text: await response.text(),
  }
}

export function createApiClient(config = {}) {
  const baseURL = (config.baseURL || API_BASE_URL).replace(/\/+$/, '')
  const enabled = config.enabled !== undefined ? config.enabled : API_ENABLED

  // A single in-flight refresh so several 401s do not fire parallel refreshes.
  let refreshPromise = null

  async function refreshAccessToken() {
    if (refreshPromise) return refreshPromise

    refreshPromise = (async () => {
      const refresh = await getRefreshToken()
      if (!refresh) return null

      let response
      try {
        response = await fetch(`${baseURL}/auth/token/refresh/`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({ refresh }),
        })
      } catch {
        return null
      }

      if (!response.ok) {
        await clearTokens()
        return null
      }

      const data = await response.json().catch(() => null)
      if (!data?.access) {
        await clearTokens()
        return null
      }

      // ROTATE_REFRESH_TOKENS blacklists the old refresh token, so the rotated
      // one must be persisted or the next refresh is rejected.
      await setTokens({ accessToken: data.access, refreshToken: data.refresh })
      return data.access
    })()

    try {
      return await refreshPromise
    } finally {
      refreshPromise = null
    }
  }

  async function request(path, options = {}) {
    if (!enabled) {
      throw new ApiError('API integration is disabled.')
    }

    const {
      method = 'GET',
      data,
      multipart,
      headers: extraHeaders,
      auth = true,
      retryOnAuthError = true,
      signal,
    } = options

    const url = /^https?:\/\//i.test(path) ? path : `${baseURL}${path}`
    const headers = { Accept: 'application/json', ...extraHeaders }
    let body

    if (data !== undefined) {
      const isFormData = typeof FormData !== 'undefined' && data instanceof FormData
      if (isFormData) {
        body = data
      } else {
        headers['Content-Type'] = 'application/json'
        body = JSON.stringify(data)
      }
    }

    if (auth) {
      const token = await getAccessToken()
      if (token) headers.Authorization = `Bearer ${token}`
    }

    let result
    try {
      result = await sendRequest(url, { method, headers, body, multipart, signal })
    } catch (error) {
      if (error?.name === 'AbortError') throw error
      // Dev-only diagnostic: the user-facing message stays generic, but the
      // console shows whether the failure came before any HTTP response.
      if (__DEV__) {
        console.warn(
          `[api] ${method} ${url} failed before a response:`,
          error?.name || 'Error',
          error?.message || error
        )
      }
      throw new ApiError(NETWORK_ERROR_MESSAGE)
    }

    const { status } = result

    if (status === 401 && auth && retryOnAuthError) {
      const token = await refreshAccessToken()
      if (token) {
        return request(path, { ...options, retryOnAuthError: false })
      }
      throw new ApiError('Your session has expired. Please sign in again.', {
        status: 401,
      })
    }

    if (status === 204) return null

    const text = result.text
    if (isHtmlResponse(text, result.contentType)) {
      throw new ApiError(
        'The server returned a web page instead of API data. Check the mobile API URL and endpoint.',
        { status }
      )
    }

    let payload = null
    if (text) {
      try {
        payload = JSON.parse(text)
      } catch {
        payload = text
      }
    }

    if (status < 200 || status >= 300) {
      throw new ApiError(messageFromPayload(payload, status), {
        status,
        data: payload,
        fieldErrors: parseFieldErrors(payload),
      })
    }

    return payload
  }

  /**
   * Walk every DRF page for a list endpoint and concatenate `results`.
   * `pageSize` is only honoured by endpoints that allow it (conversations).
   */
  async function getAllPages(path, options = {}, maxPages = 25) {
    const { pageSize, ...requestOptions } = options
    const results = []
    let page = 1

    while (page <= maxPages) {
      const params = new URLSearchParams()
      if (pageSize) params.set('page_size', String(pageSize))
      params.set('page', String(page))
      const separator = path.includes('?') ? '&' : '?'
      const payload = await request(`${path}${separator}${params.toString()}`, requestOptions)

      if (Array.isArray(payload)) return [...results, ...payload]
      if (payload && Array.isArray(payload.results)) {
        results.push(...payload.results)
        if (!payload.next) break
        page += 1
        continue
      }
      // Single object or unexpected shape — return as-is.
      return payload
    }

    return results
  }

  return {
    baseURL,
    enabled,
    request,
    getAllPages,
    get: (path, options = {}) => request(path, { ...options, method: 'GET' }),
    post: (path, data, options = {}) => request(path, { ...options, method: 'POST', data }),
    /**
     * Upload one picked file as `multipart/form-data`.
     *
     * `multipart` is `{ field, file, parameters }`: `field` is the backend form
     * field name, `file` the asset from `utils/pickers`, and `parameters` any
     * extra text fields. Native assets stream through expo-file-system; web
     * and `content://` assets use FormData. The caller never builds a body.
     */
    upload: (path, multipart, options = {}) =>
      request(path, { ...options, method: 'POST', multipart }),
    put: (path, data, options = {}) => request(path, { ...options, method: 'PUT', data }),
    patch: (path, data, options = {}) => request(path, { ...options, method: 'PATCH', data }),
    delete: (path, options = {}) => request(path, { ...options, method: 'DELETE' }),
  }
}

export const apiClient = createApiClient()
