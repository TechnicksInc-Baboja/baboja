// SessionContext — real JWT session backed by the Django REST API.
//
// Tokens live in expo-secure-store (see services/api/tokenStore). On launch the
// provider restores them, loads the authenticated user from /auth/profile/ and
// derives the buyer/seller role used by the tab bar and dashboards.
//
// The role is not a free demo toggle anymore: a user can only switch to a role
// the backend account actually has (is_buyer / is_seller).

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react'

import * as authApi from '../services/api/auth'
import { setCurrentUser } from '../services/api/currentUser'
import {
  clearTokens,
  getRefreshToken,
  hydrateTokens,
  setTokens,
} from '../services/api/tokenStore'

const SessionContext = createContext(null)

function roleForUser(user, current) {
  if (!user) return 'buyer'
  if (user.is_seller && !user.is_buyer) return 'seller'
  if (user.is_buyer && !user.is_seller) return 'buyer'
  // Both capabilities: keep the current role when it is still valid.
  if (current === 'seller' && user.is_seller) return 'seller'
  if (current === 'buyer' && user.is_buyer) return 'buyer'
  return user.is_buyer ? 'buyer' : 'seller'
}

export function SessionProvider({ children }) {
  const [user, setUser] = useState(null)
  const [role, setRoleState] = useState('buyer')
  const [loading, setLoading] = useState(true)
  const [authReturnTo, setAuthReturnTo] = useState(null)

  const applyUser = useCallback((nextUser) => {
    // Keep the API handlers' view of the session in sync so they can derive
    // viewer-specific presentation fields (viewer_role, conversation sides).
    setCurrentUser(nextUser)
    setUser(nextUser)
    setRoleState((current) => roleForUser(nextUser, current))
  }, [])

  // Restore a previous session once on mount.
  useEffect(() => {
    let cancelled = false

    async function restore() {
      try {
        const tokens = await hydrateTokens()
        if (!tokens.accessToken && !tokens.refreshToken) return
        const profile = await authApi.getCurrentUser()
        if (!cancelled) applyUser(authApi.normalizeAuthUser(profile))
      } catch {
        // Expired or revoked credentials: drop them and start as a guest.
        await clearTokens()
        if (!cancelled) applyUser(null)
      } finally {
        if (!cancelled) setLoading(false)
      }
    }

    restore()
    return () => {
      cancelled = true
    }
  }, [applyUser])

  // Every auth endpoint returns the same `{ user, access, refresh }` shape, so
  // login, registration and Google sign-in share one session bootstrap.
  const startSession = useCallback(
    async (data) => {
      if (!data?.access || !data?.refresh) {
        throw new Error('The server did not return a valid session.')
      }
      await setTokens({
        accessToken: data.access,
        refreshToken: data.refresh,
      })
      const nextUser = authApi.normalizeAuthUser(
        data.user ?? (await authApi.getCurrentUser())
      )
      applyUser(nextUser)
      return nextUser
    },
    [applyUser]
  )

  const login = useCallback(
    async ({ email, password }) => {
      const data = await authApi.login({
        email: String(email).trim(),
        password,
      })
      return startSession(data)
    },
    [startSession]
  )

  const register = useCallback(
    async (payload) => {
      const data = await authApi.register(payload)
      return startSession(data)
    },
    [startSession]
  )

  // Google sign-in: the token comes from the device-side OAuth flow; the role
  // is only applied when the backend creates a new account for that email.
  const googleLogin = useCallback(
    async (token, role) => {
      const data = await authApi.googleLogin(role ? { token, role } : { token })
      return startSession(data)
    },
    [startSession]
  )

  const logout = useCallback(async () => {
    const refresh = await getRefreshToken()
    try {
      if (refresh) await authApi.logout({ refresh })
    } catch {
      // The refresh token may already be blacklisted/expired — still sign out.
    }
    await clearTokens()
    applyUser(null)
    setAuthReturnTo(null)
  }, [applyUser])

  const refreshUser = useCallback(async () => {
    const profile = await authApi.getCurrentUser()
    const nextUser = authApi.normalizeAuthUser(profile)
    applyUser(nextUser)
    return nextUser
  }, [applyUser])

  const availableRoles = useMemo(() => {
    if (!user) return ['buyer']
    const roles = []
    if (user.isBuyer) roles.push('buyer')
    if (user.isSeller) roles.push('seller')
    return roles.length ? roles : ['buyer']
  }, [user])

  const setRole = useCallback(
    (nextRole) => {
      if (nextRole !== 'buyer' && nextRole !== 'seller') return
      if (!user) {
        setRoleState(nextRole)
        return
      }
      if (nextRole === 'seller' && !user.isSeller) return
      if (nextRole === 'buyer' && !user.isBuyer) return
      setRoleState(nextRole)
    },
    [user]
  )

  const value = useMemo(
    () => ({
      user,
      role,
      isBuyer: role === 'buyer',
      isSeller: role === 'seller',
      isAuthenticated: !!user,
      loading,
      availableRoles,
      authReturnTo,
      setAuthReturnTo,
      canSwitchRole: availableRoles.length > 1,
      setRole,
      switchRole: () =>
        setRoleState((current) => {
          const other = current === 'buyer' ? 'seller' : 'buyer'
          return availableRoles.includes(other) ? other : current
        }),
      login,
      register,
      googleLogin,
      logout,
      refreshUser,
    }),
    [
      user,
      role,
      authReturnTo,
      loading,
      availableRoles,
      setRole,
      login,
      register,
      googleLogin,
      logout,
      refreshUser,
    ]
  )

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>
}

export function useSession() {
  const ctx = useContext(SessionContext)
  if (!ctx) throw new Error('useSession must be used within a SessionProvider')
  return ctx
}
