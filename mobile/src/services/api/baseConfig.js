// Central API configuration.
//
// The Django REST Framework backend is the source of truth for every request
// made from this app (see backend/api_docs.md). Resolution order:
//
//   1. `EXPO_PUBLIC_API_BASE_URL` — explicit override, always wins.
//      Put it in `.env.local` when the API lives on another host/port:
//        EXPO_PUBLIC_API_BASE_URL=http://192.168.1.20:8000/api
//   2. The Expo dev-server host, so a physical phone on the same Wi-Fi can
//      reach the machine running `manage.py runserver 0.0.0.0:8000`.
//      Expo exposes it as `hostUri` (e.g. "192.168.1.20:8081").
//   3. `http://localhost:8000/api` — Android emulator / web preview only.
//
// A physical phone cannot reach `localhost` (that resolves to the phone
// itself), which is why step 2 exists.

import Constants from 'expo-constants'

const DEFAULT_API_PORT = 8000
const FALLBACK_BASE_URL = `http://localhost:${DEFAULT_API_PORT}/api`

function normaliseBaseUrl(value) {
  return String(value).replace(/\/+$/, '')
}

function devServerHost() {
  const hostUri =
    Constants.expoConfig?.hostUri ??
    Constants.expoGoConfig?.debuggerHost ??
    Constants.manifest2?.extra?.expoClient?.hostUri ??
    ''

  if (!hostUri) return ''

  // `hostUri` is "host:port" and may include a path for tunnel URLs.
  const host = String(hostUri).split('/')[0].split(':')[0]
  if (!host || host === 'localhost' || host === '127.0.0.1') return ''
  return host
}

function resolveBaseUrl() {
  const override = process.env.EXPO_PUBLIC_API_BASE_URL
  if (override) return normaliseBaseUrl(override)

  const host = devServerHost()
  if (host) return `http://${host}:${DEFAULT_API_PORT}/api`

  return FALLBACK_BASE_URL
}

export const API_ENABLED = true

export const API_BASE_URL = resolveBaseUrl()

export const DEFAULT_PAGE_SIZE = 20

// SecureStore keys must only contain alphanumerics, ".", "-" and "_".
export const STORAGE_KEYS = {
  ACCESS_TOKEN: 'babaOja.accessToken',
  REFRESH_TOKEN: 'babaOja.refreshToken',
}
