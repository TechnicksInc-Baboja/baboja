import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { AppState } from 'react-native'

import { fetchUnreadNotificationCount } from '../services/api/handlers'
import { useSession } from './SessionContext'

// Polling cadence mirrors the website header's notification bell (30 s).
const POLL_INTERVAL_MS = 30_000

const NotificationBadgeContext = createContext(null)

/**
 * Owns the unread-notification count shown on the bottom tab bar.
 *
 * The count is refreshed when a signed-in session becomes available, every
 * 30 seconds while the app is open, when the app returns to the foreground,
 * and on demand:
 *
 *  - `refreshUnreadCount()` re-reads the count from the API. Screens call it
 *    after an action that may have changed unread state elsewhere.
 *  - `setUnreadCount(n)` applies a count the caller already knows (the
 *    notifications screen computes it from the list it just loaded), avoiding
 *    a duplicate request.
 *
 * A failed request keeps the last known count: a badge must never break
 * navigation or surface an error of its own.
 */
export function NotificationBadgeProvider({ children }) {
  const { isAuthenticated } = useSession()
  const [unreadCount, setUnreadCount] = useState(0)
  const requestId = useRef(0)
  const mounted = useRef(true)

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  const refreshUnreadCount = useCallback(async () => {
    // Ignore a response that was overtaken by a newer request.
    const id = ++requestId.current
    try {
      const count = isAuthenticated ? await fetchUnreadNotificationCount() : 0
      if (mounted.current && id === requestId.current) {
        setUnreadCount(Number(count) || 0)
      }
    } catch {
      // Keep the previous count; the notifications screen reports its own
      // load errors, and a stale badge is better than a broken tab bar.
    }
  }, [isAuthenticated])

  useEffect(() => {
    if (!isAuthenticated) return undefined

    // Defer the first read out of the effect body so the fetch is treated as
    // an external async update rather than a cascading render.
    const kickoff = setTimeout(refreshUnreadCount, 0)
    const interval = setInterval(refreshUnreadCount, POLL_INTERVAL_MS)
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') refreshUnreadCount()
    })

    return () => {
      clearTimeout(kickoff)
      clearInterval(interval)
      subscription.remove()
    }
  }, [isAuthenticated, refreshUnreadCount])

  const value = useMemo(
    () => ({
      // Never show a count left over from a previous session.
      unreadCount: isAuthenticated ? unreadCount : 0,
      refreshUnreadCount,
      setUnreadCount,
    }),
    [isAuthenticated, unreadCount, refreshUnreadCount]
  )

  return (
    <NotificationBadgeContext.Provider value={value}>
      {children}
    </NotificationBadgeContext.Provider>
  )
}

export function useNotificationBadge() {
  const ctx = useContext(NotificationBadgeContext)
  if (!ctx) {
    throw new Error('useNotificationBadge must be used within a NotificationBadgeProvider')
  }
  return ctx
}
