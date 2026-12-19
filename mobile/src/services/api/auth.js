// Authentication service — real Simple JWT endpoints (backend/api_docs.md).
//
// Tokens are persisted by tokenStore (expo-secure-store). These functions only
// perform the network calls and normalise the user object; session state lives
// in SessionContext.

import { apiClient } from './client'

export function normalizeAuthUser(user = {}) {
  const fullName = [user.first_name, user.last_name]
    .filter(Boolean)
    .join(' ')
    .trim()

  return {
    ...user,
    name: fullName || user.username || user.email || 'Account',
    first_name: user.first_name ?? '',
    last_name: user.last_name ?? '',
    avatar: user.avatar ?? null,
    isBuyer: !!user.is_buyer,
    isSeller: !!user.is_seller,
    isStaff: !!(user.is_staff || user.is_superuser),
    isVerified: !!user.is_verified,
  }
}

export function register(payload) {
  return apiClient.post('/auth/register/', payload, { auth: false })
}

export function login(payload) {
  return apiClient.post('/auth/login/', payload, { auth: false })
}

// `payload` is `{ token, role? }` where token is a Google ID/access token and
// role only applies when the Google account is new (defaults to buyer).
export function googleLogin(payload) {
  return apiClient.post('/auth/google/', payload, { auth: false })
}

export function refreshToken(payload) {
  return apiClient.post('/auth/token/refresh/', payload, { auth: false })
}

export function logout(payload) {
  return apiClient.post('/auth/logout/', payload)
}

export function getCurrentUser() {
  return apiClient.get('/auth/profile/')
}

export function updateProfile(payload) {
  return apiClient.patch('/auth/profile/', payload)
}

export function fetchBuyerProfile() {
  return apiClient.get('/auth/profile/buyer/')
}

export function fetchSellerProfile() {
  return apiClient.get('/auth/profile/seller/')
}
