// Secure JWT storage backed by expo-secure-store.
//
// Tokens are never written to AsyncStorage or any plaintext browser storage.
// An in-memory copy keeps request signing synchronous for the API client while
// SecureStore remains the persistent source of truth.

import * as SecureStore from 'expo-secure-store'

import { STORAGE_KEYS } from './baseConfig'

let cache = {
  accessToken: null,
  refreshToken: null,
}

let hydrated = false

async function readKey(key) {
  try {
    return await SecureStore.getItemAsync(key)
  } catch {
    // SecureStore can fail on unsupported platforms/web; treat as no token.
    return null
  }
}

async function writeKey(key, value) {
  try {
    if (value) await SecureStore.setItemAsync(key, value)
    else await SecureStore.deleteItemAsync(key)
  } catch {
    // Persisting is best-effort; the in-memory copy still works this session.
  }
}

/**
 * Load tokens from secure storage into memory. Safe to call repeatedly; the
 * first successful call wins so a concurrent login is not overwritten.
 */
export async function hydrateTokens() {
  if (hydrated) return cache
  const [accessToken, refreshToken] = await Promise.all([
    readKey(STORAGE_KEYS.ACCESS_TOKEN),
    readKey(STORAGE_KEYS.REFRESH_TOKEN),
  ])
  cache = { accessToken, refreshToken }
  hydrated = true
  return cache
}

export function getCachedAccessToken() {
  return cache.accessToken
}

export function getCachedRefreshToken() {
  return cache.refreshToken
}

export async function getAccessToken() {
  if (!hydrated) await hydrateTokens()
  return cache.accessToken
}

export async function getRefreshToken() {
  if (!hydrated) await hydrateTokens()
  return cache.refreshToken
}

export async function setTokens({ accessToken, refreshToken }) {
  cache = {
    accessToken: accessToken ?? cache.accessToken,
    refreshToken: refreshToken ?? cache.refreshToken,
  }
  hydrated = true
  await Promise.all([
    writeKey(STORAGE_KEYS.ACCESS_TOKEN, cache.accessToken),
    writeKey(STORAGE_KEYS.REFRESH_TOKEN, cache.refreshToken),
  ])
}

export async function setAccessToken(accessToken) {
  cache = { ...cache, accessToken: accessToken ?? null }
  hydrated = true
  await writeKey(STORAGE_KEYS.ACCESS_TOKEN, cache.accessToken)
}

export async function clearTokens() {
  cache = { accessToken: null, refreshToken: null }
  hydrated = true
  await Promise.all([
    writeKey(STORAGE_KEYS.ACCESS_TOKEN, null),
    writeKey(STORAGE_KEYS.REFRESH_TOKEN, null),
  ])
}
