import { get, post, patch, uploadForm } from './api'
import { authToken, refreshToken } from './api'

const BASE = '/auth'

export const authService = {
  login: async (email, password) => {
    const data = await post(`${BASE}/login/`, { email, password })
    if (data.access) { authToken.set(data.access) }
    if (data.refresh) { refreshToken.set(data.refresh) }
    return data
  },

  register: async (payload) => {
    const data = await post(`${BASE}/register/`, payload)
    if (data.access) { authToken.set(data.access) }
    if (data.refresh) { refreshToken.set(data.refresh) }
    return data
  },

  refresh: async () => {
    const stored = refreshToken.get()
    if (!stored) throw new Error('No refresh token available')
    const data = await post(`${BASE}/token/refresh/`, { refresh: stored })
    if (data.access) { authToken.set(data.access) }
    // The backend rotates refresh tokens; keep the new one or the next
    // refresh is rejected as blacklisted.
    if (data.refresh) { refreshToken.set(data.refresh) }
    return data
  },

  getMe: async () => {
    return get(`${BASE}/profile/`)
  },

  updateMe: async (payload) => {
    return patch(`${BASE}/profile/`, payload)
  },

  updateBuyerProfile: async (payload) => {
    return patch(`${BASE}/profile/buyer/`, payload)
  },

  updateSellerProfile: async (payload) => {
    return patch(`${BASE}/profile/seller/`, payload)
  },

  uploadAvatar: async (formData) => {
    return uploadForm(`${BASE}/profile/avatar/`, formData)
  },

  logout: async () => {
    const refresh = refreshToken.get()
    try {
      // Revoke the refresh token server-side. Best-effort: local sign-out must
      // still happen if the network is down or the token already expired.
      if (refresh) await post(`${BASE}/logout/`, { refresh })
    } catch {
      /* ignore — the local session is cleared below regardless */
    }
    authToken.remove()
    refreshToken.remove()
  },

  googleLogin: async (token, role) => {
    const data = await post(`${BASE}/google/`, role ? { token, role } : { token })
    if (data.access) { authToken.set(data.access) }
    if (data.refresh) { refreshToken.set(data.refresh) }
    return data
  },

  forgotPassword: (email) => post(`${BASE}/forgot-password/`, { email }),
  resetPassword:  (payload) => post(`${BASE}/reset-password/`, payload),
}
