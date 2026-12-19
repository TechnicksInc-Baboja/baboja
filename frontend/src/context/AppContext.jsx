import { createContext, useContext, useState, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import { authService } from '../services/authService'
import { discoveryService } from '../services/discoveryService'
import { authToken, SESSION_EXPIRED_EVENT } from '../services/api'

const AppContext = createContext(null)
const COMPACT_SIDEBAR_MIN_WIDTH = 601

const shouldShowCompactSidebarByDefault = () =>
  typeof window !== 'undefined' && window.innerWidth >= COMPACT_SIDEBAR_MIN_WIDTH

// Discovery surface defaults. They stay on so a slow or failed status request
// never removes a working surface; the backend still refuses disabled
// endpoints, so these only control presentation.
const DEFAULT_DISCOVERY_FLAGS = {
  feed_enabled: true,
  explore_enabled: true,
  stories_enabled: true,
  reels_enabled: true,
  behavioural_personalisation_enabled: true,
  trending_demands_enabled: true,
  ranking_enabled: true,
  ranking_mode: 'ranked',
}

export function AppProvider({ children }) {
  const nav = useNavigate()

  // ── UI state ────────────────────────────────────────────────────
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [sidebarCompact, setSidebarCompact] = useState(shouldShowCompactSidebarByDefault)
  const [categoryModalOpen, setCategoryModalOpen] = useState(false)

  useEffect(() => {
    let wasTabletOrDesktop = shouldShowCompactSidebarByDefault()
    const handleViewportResize = () => {
      const isTabletOrDesktop = shouldShowCompactSidebarByDefault()
      if (isTabletOrDesktop === wasTabletOrDesktop) return

      wasTabletOrDesktop = isTabletOrDesktop
      setSidebarOpen(false)
      setSidebarCompact(isTabletOrDesktop)
    }

    window.addEventListener('resize', handleViewportResize)
    return () => window.removeEventListener('resize', handleViewportResize)
  }, [])


  // ── Auth state ───────────────────────────────────────────────────
  const [discoveryFlags, setDiscoveryFlags] = useState(DEFAULT_DISCOVERY_FLAGS)

  const refreshDiscoveryFlags = useCallback(async () => {
    try {
      const data = await discoveryService?.status?.()
      if (data && typeof data === 'object') {
        setDiscoveryFlags((prev) => ({ ...prev, ...data }))
      }
    } catch {
      // Keep the last known flags; disabled endpoints still refuse traffic.
    }
  }, [])

  useEffect(() => { refreshDiscoveryFlags() }, [refreshDiscoveryFlags])

  const [user, setUser] = useState(null)
  const [initializing, setInitializing] = useState(true)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState(null)

  const isAuthenticated = !!user && !!authToken.get()
  const isBuyer = user?.is_buyer === true
  const isSeller = user?.is_seller === true
  const isStaff = user?.is_staff === true
  const isStaffOnly = isStaff && !isBuyer && !isSeller

  // ── Refresh the cached user from the backend ────────────────────
  const refreshUser = useCallback(async () => {
    try {
      const data = await authService.getMe()
      const u = data.user ?? data
      if (u && u.id) {
        setUser(u)
        localStorage.setItem('rd_user', JSON.stringify(u))
      }
    } catch {
      // silent fail — keep current user
    }
  }, [])

  // ── Init: check stored session, refresh stale user data ────────
  useEffect(() => {
    const storedUser = localStorage.getItem('rd_user')
    const access     = authToken.get()
    if (storedUser && access) {
      try {
        setUser(JSON.parse(storedUser))
      } catch {
        localStorage.removeItem('rd_user')
      }
      // Roles, wallet flags and moderation state change server-side, so
      // always re-read the profile instead of trusting a stale cache.
      refreshUser()
    }
    setInitializing(false)
  }, [refreshUser])

  // Keep the cached profile fresh when the user comes back to the app
  // (e.g. after being verified, banned or having a role changed elsewhere).
  useEffect(() => {
    if (!user) return
    const onVisible = () => {
      if (document.visibilityState === 'visible' && authToken.get()) refreshUser()
    }
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('focus', onVisible)
    return () => {
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('focus', onVisible)
    }
  }, [user, refreshUser])

  // A failed token refresh means the session is over. Drop the in-memory
  // user so `isAuthenticated` flips false and background pollers (header
  // notifications, sidebar unread count) stop hitting authenticated
  // endpoints with a dead/absent token.
  useEffect(() => {
    const onSessionExpired = () => {
      setUser(null)
      localStorage.removeItem('rd_user')
    }
    window.addEventListener(SESSION_EXPIRED_EVENT, onSessionExpired)
    return () => window.removeEventListener(SESSION_EXPIRED_EVENT, onSessionExpired)
  }, [])

  const clearError = useCallback(() => setError(null), [])

  // ── Google Login ─────────────────────────────────────────────────
  const googleLogin = useCallback(async (credential, role) => {
    setSubmitting(true); setError(null)
    try {
      const data = await authService.googleLogin(credential, role)
      const u = data.user ?? data
      setUser(u)
      localStorage.setItem('rd_user', JSON.stringify(u))
    } catch (err) {
      setError(err.message ?? 'Google sign-in failed')
      throw err
    } finally { setSubmitting(false) }
  }, [])

  // ── Login ────────────────────────────────────────────────────────
  const login = useCallback(async (email, password) => {
    setSubmitting(true); setError(null)
    try {
      const data = await authService.login(email, password)
      const u = data.user ?? data
      setUser(u)
      localStorage.setItem('rd_user', JSON.stringify(u))
    } catch (err) {
      setError(err.message ?? 'Login failed')
      throw err
    } finally { setSubmitting(false) }
  }, [])

  // ── Register ─────────────────────────────────────────────────────
  const register = useCallback(async (payload) => {
    setSubmitting(true); setError(null)
    try {
      const data = await authService.register(payload)
      const u = data.user ?? data
      setUser(u)
      localStorage.setItem('rd_user', JSON.stringify(u))
      nav('/profile')
    } catch (err) {
      setError(err.message ?? 'Registration failed')
      throw err
    } finally { setSubmitting(false) }
  }, [nav])

  // ── Update user profile ──────────────────────────────────────────
  const updateUser = useCallback(async (payload) => {
    setSubmitting(true); setError(null)
    try {
      const data = await authService.updateMe(payload)
      const u = data.user ?? data
      setUser(u)
      localStorage.setItem('rd_user', JSON.stringify(u))
      return u
    } catch (err) {
      setError(err.message ?? 'Update failed')
      throw err
    } finally { setSubmitting(false) }
  }, [])

  // ── Logout ───────────────────────────────────────────────────────
  const logout = useCallback(() => {
    authService.logout()
    localStorage.removeItem('rd_user')
    setUser(null)
    nav('/login')
  }, [nav])

  const openCompactSidebar = () => {
    setSidebarOpen(false)
    setSidebarCompact(true)
  }
  const collapseSidebar = openCompactSidebar
  const expandSidebar = () => {
    setSidebarCompact(false)
    setSidebarOpen(true)
  }
  const closeSidebar = () => {
    setSidebarOpen(false)
    setSidebarCompact(false)
  }
  const openCategoryModal  = () => setCategoryModalOpen(true)
  const closeCategoryModal = () => setCategoryModalOpen(false)
  return (
    <AppContext.Provider
      value={{
        sidebarOpen, sidebarCompact, setSidebarOpen,
        openCompactSidebar, expandSidebar, collapseSidebar, closeSidebar,
        categoryModalOpen, openCategoryModal, closeCategoryModal,
        user, setUser, initializing, submitting, error, setError, isAuthenticated, isBuyer, isSeller, isStaff, isStaffOnly,
        discoveryFlags, refreshDiscoveryFlags,
        login, googleLogin, register, logout, clearError, updateUser, refreshUser,
      }}
    >
      {children}
    </AppContext.Provider>
  )
}

// Provider and its hook live together on purpose; exporting both only
// affects Fast Refresh granularity for this one module.
// eslint-disable-next-line react/only-export-components
export function useApp() {
  const ctx = useContext(AppContext)
  if (!ctx) throw new Error('useApp must be used inside <AppProvider>')
  return ctx
}
