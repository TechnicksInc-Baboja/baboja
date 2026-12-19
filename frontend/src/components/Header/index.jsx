import { useState, useEffect, useRef, useCallback } from 'react'
import { Bell, Menu, Wallet, Zap, CheckCircle, Lock, Package, X, CheckCheck, User, LogOut, MessageSquare, AlertTriangle, RotateCcw, UserPlus, Heart, PanelRight, Sparkles, Camera, Video, Activity } from 'lucide-react'
import { useLocation, useNavigate, Link } from 'react-router-dom'
import { useApp } from '../../context/AppContext'
import { useRightPanel } from '../../context/RightPanelContext'
import { notificationService, getNotificationUrl } from '../../services'
import { authToken } from '../../services/api'
import SearchBar from '../SearchBar/SearchBar'

const PAGE_TITLES = {
  '/dashboard':      'Dashboard',
  '/offers':         'Offers',
  '/orders':         'Orders',
  '/wallet':         'Wallet',
  '/wallet/success': 'Payment',
  '/wallet/declined':'Payment',
  '/browse':         'Browse Demands',
  '/search':         'Search',
  '/buyer-requests': 'Buyer Requests',
  '/messages':       'Messages',
  '/chat':           'Chat',
  '/notifications':  'Notifications',
  '/profile':        'Profile',
  '/disputes':       'Disputes',
  '/admin':          'Admin Dashboard',
  '/admin/orders':   'Admin · Orders',
  '/admin/analytics':'Admin · Analytics',
  '/admin/disputes': 'Admin · Disputes',
  '/admin/categories':'Admin · Categories',
  '/admin/demands':  'Admin · Demands',
  '/admin/offers':   'Admin · Offers',
  '/admin/escrows':  'Admin · Escrows',
  '/admin/wallets':  'Admin · Wallets',
  '/admin/wallet-settings':'Admin · Wallet Settings',
  '/admin/fees':      'Admin · Fees',
  '/admin/users':    'Admin · Users',
  '/admin/risk':     'Admin · Risk',
  '/admin/staff':    'Admin · Staff',
  '/admin/audit-log':'Admin · Audit Log',
  '/admin/matching': 'Admin · Matching',
  '/admin/settings': 'Admin · Settings',
}

const TITLE_PATHS = Object.keys(PAGE_TITLES).sort((a, b) => b.length - a.length)

/** Longest registered prefix, so /orders/42 resolves to "Orders" and
 *  /admin/users/7 to "Admin · Users" instead of falling back to "Dashboard". */
function getPageTitle(pathname) {
  if (pathname === '/') return null
  const exact = PAGE_TITLES[pathname]
  if (exact) return exact
  const prefix = TITLE_PATHS.find((p) => pathname.startsWith(`${p}/`))
  return prefix ? PAGE_TITLES[prefix] : 'Dashboard'
}

const NOTIF_ICONS = {
  offer_received:   Zap,
  offer_accepted:  CheckCircle,
  offer_rejected:  X,
  escrow_funded:   Lock,
  escrow_released: CheckCircle,
  escrow_refunded: RotateCcw,
  order_shipped:   Package,
  order_delivered: Package,
  new_message:     MessageSquare,
  dispute_opened:  AlertTriangle,
  wallet_deposit:  Wallet,
  wallet_withdrawal: Wallet,
  transaction_activity: Wallet,
  signup_welcome:  UserPlus,
  match_found:     Heart,
  new_demand_for_you: Sparkles,
  new_story_for_you:  Camera,
  new_reel_for_you:   Video,
  demand_activity:    Activity,
  demand_updated:     RotateCcw,
}

function formatRelativeTime(dateStr) {
  const d = new Date(dateStr)
  if (Number.isNaN(d.getTime())) return ''
  // Clamp future timestamps (clock skew) so they read as "Now", not negative.
  const diffMs = Math.max(0, Date.now() - d.getTime())
  const diffMins = Math.floor(diffMs / 60000)
  if (diffMins < 1) return 'Now'
  if (diffMins < 60) return `${diffMins}m`
  const diffHours = Math.floor(diffMins / 60)
  if (diffHours < 24) return `${diffHours}h`
  const diffDays = Math.floor(diffHours / 24)
  if (diffDays === 1) return 'Yesterday'
  if (diffDays < 7) return `${diffDays}d`
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
}

const DEMO_NOTIFICATIONS = [
  { id: 1,  type: 'new_offer',       title: 'New Offer',        message: 'TechSupplyCo placed an offer on your request "Ergonomic office chair".', is_read: false, created_at: '2026-06-25T08:30:00Z' },
  { id: 2,  type: 'new_offer',       title: 'New Offer',        message: 'OfficeFurniturePro placed an offer on your request "Standing desk".',      is_read: false, created_at: '2026-06-24T14:20:00Z' },
  { id: 3,  type: 'offer_accepted',  title: 'Offer Accepted',   message: 'Sarah J. accepted your offer on "Ergonomic office chair".',                is_read: false, created_at: '2026-06-22T10:00:00Z' },
  { id: 4,  type: 'offer_accepted',  title: 'Offer Accepted',   message: 'Mike R. accepted your offer on "Conference table".',                       is_read: true,  created_at: '2026-06-20T09:00:00Z' },
  { id: 5,  type: 'escrow_funded',   title: 'Escrow Funded',    message: 'Buyer funded the escrow for order #1 — "Ergonomic office chair".',        is_read: false, created_at: '2026-06-22T14:05:00Z' },
  { id: 6,  type: 'escrow_funded',   title: 'Escrow Funded',    message: 'Escrow has been funded for order #2 — "Standing desk".',                  is_read: true,  created_at: '2026-06-21T11:30:00Z' },
  { id: 7,  type: 'order_completed', title: 'Order Completed',  message: 'Order #1 — "Ergonomic office chair" has been completed successfully.',     is_read: true,  created_at: '2026-06-24T09:00:00Z' },
  { id: 8,  type: 'order_completed', title: 'Order Completed',  message: 'Order #3 — "Monitor arm" has been delivered.',                             is_read: true,  created_at: '2026-06-23T16:00:00Z' },
]

const DEMO_UNREAD = DEMO_NOTIFICATIONS.filter((n) => !n.is_read).length

export default function Header() {
  const { openCompactSidebar, user, logout, isAuthenticated, isStaffOnly } = useApp()
  const location = useLocation()
  const nav = useNavigate()
  const notifDropdownRef = useRef(null)
  const bellRef = useRef(null)
  const avatarDropdownRef = useRef(null)
  const avatarRef = useRef(null)

  const [notifDropdownOpen, setNotifDropdownOpen] = useState(false)
  const [notifications, setNotifications] = useState(
    () => (authToken.get() ? [] : DEMO_NOTIFICATIONS),
  )
  const [unreadCount, setUnreadCount] = useState(
    () => (authToken.get() ? 0 : DEMO_UNREAD),
  )
  const [avatarDropdownOpen, setAvatarDropdownOpen] = useState(false)
  const [avatarError, setAvatarError] = useState(false)
  const { toggle: rpToggle, isOpen: rpIsOpen } = useRightPanel()

  useEffect(() => { setAvatarError(false) }, [user?.avatar])

  const displayName = user?.name ?? ([user?.first_name, user?.last_name].filter(Boolean).join(' ') || 'Guest')
  const pageTitle = location.pathname === '/'
    ? `Welcome ${displayName.split(' ')[0]}`
    : !isStaffOnly && location.pathname.startsWith('/admin')
      ? 'Dashboard'
    : getPageTitle(location.pathname)

  const fetchNotifications = useCallback(async () => {
    if (!authToken.get()) {
      setNotifications(DEMO_NOTIFICATIONS)
      setUnreadCount(DEMO_UNREAD)
      return
    }
    try {
      const data = await notificationService.list({ page_size: 10 })
      const items = Array.isArray(data) ? data : (data?.results ?? [])
      setNotifications(items)
      if (!Array.isArray(data) && typeof data?.count === 'number' && data.count > items.length) {
        // The visible page cannot tell us the true unread total once the
        // recipient has more notifications than fit on it.
        const fresh = await notificationService.getUnreadCount()
        setUnreadCount(fresh?.count ?? 0)
      } else {
        setUnreadCount(items.filter((n) => !n.is_read).length)
      }
    } catch {
      // Keep the last successful snapshot. Falling back to demo data here
      // showed fake notifications to signed-in users during transient outages.
    }
  }, [])

  useEffect(() => {
    fetchNotifications()
    const interval = setInterval(() => {
      if (document.visibilityState === 'visible') fetchNotifications()
    }, 30_000)
    const onVisible = () => {
      if (document.visibilityState === 'visible') fetchNotifications()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      clearInterval(interval)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [fetchNotifications])

  useEffect(() => {
    if (!notifDropdownOpen && !avatarDropdownOpen) return
    const handler = (e) => {
      if (notifDropdownOpen &&
          notifDropdownRef.current && !notifDropdownRef.current.contains(e.target) &&
          bellRef.current && !bellRef.current.contains(e.target)) {
        setNotifDropdownOpen(false)
      }
      if (avatarDropdownOpen &&
          avatarDropdownRef.current && !avatarDropdownRef.current.contains(e.target) &&
          avatarRef.current && !avatarRef.current.contains(e.target)) {
        setAvatarDropdownOpen(false)
      }
    }
    document.addEventListener('mousedown', handler)
    document.addEventListener('touchstart', handler, { passive: true })
    return () => {
      document.removeEventListener('mousedown', handler)
      document.removeEventListener('touchstart', handler)
    }
  }, [notifDropdownOpen, avatarDropdownOpen])

  useEffect(() => {
    if (notifDropdownOpen) {
      document.body.style.overflow = 'hidden'
    } else {
      document.body.style.overflow = ''
    }
    return () => { document.body.style.overflow = '' }
  }, [notifDropdownOpen])

  const handleMarkAllRead = async () => {
    const unread = notifications.filter((n) => !n.is_read)
    await Promise.allSettled(unread.map((n) => notificationService.markRead(n.id).catch(() => {})))
    setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })))
    setUnreadCount(0)
  }

  const handleMarkRead = async (id) => {
    try { await notificationService.markRead(id) } catch {}
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, is_read: true } : n)))
    setUnreadCount((prev) => Math.max(0, prev - 1))
  }

  const previews = notifications.slice(0, 5)

  return (
    <header className="main-header">
      <div className="mh-top-row">
        <div className="mh-left">
          <button className="mh-hamburger" onClick={openCompactSidebar} aria-label="Open menu">
            <Menu size={20} />
          </button>
          <h1 className="mh-title">{pageTitle}</h1>
        </div>

        <SearchBar />

        <button className="mh-search-trigger" onClick={() => nav('/search')} aria-label="Search">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>
        </button>

        <div className="mh-right">
          <div style={{ position: 'relative' }}>
            <button
              ref={bellRef}
              className={`mh-notif${location.pathname === '/notifications' ? ' mh-notif--active' : ''}`}
              aria-label="Notifications"
              onClick={() => setNotifDropdownOpen((v) => !v)}
            >
              <Bell size={20} />
              {isAuthenticated && unreadCount > 0 && <span className="mh-notif-badge">{unreadCount}</span>}
            </button>

            {isAuthenticated && notifDropdownOpen && (
              <>
                <div className="ntf-overlay ntf-overlay--show" onClick={() => setNotifDropdownOpen(false)} />
                <div ref={notifDropdownRef} className="ntf-dropdown">
                  <div className="ntf-dropdown-header">
                    <div className="ntf-dropdown-header-left">
                      <button className="ntf-dropdown-close" onClick={() => setNotifDropdownOpen(false)} aria-label="Close">
                        <X size={16} />
                      </button>
                      <h3>Notifications</h3>
                    </div>
                    <button
                      className="ntf-dropdown-mark-all"
                      disabled={unreadCount === 0}
                      onClick={handleMarkAllRead}
                    >
                      <CheckCheck size={14} style={{ marginRight: 3, verticalAlign: 'middle' }} />
                      Mark all read
                    </button>
                  </div>
                  <div className="ntf-dropdown-list">
                    {previews.length === 0 ? (
                      <div style={{ padding: '24px 16px', textAlign: 'center', color: 'var(--gray-400)', fontSize: 13 }}>
                        No notifications yet
                      </div>
                    ) : (
                      previews.map((n) => {
                        const Icon = NOTIF_ICONS[n.type]
                        return (
                          <div
                            key={n.id}
                            className={`ntf-dropdown-item${!n.is_read ? ' ntf-dropdown-item--unread' : ''}`}
                            onClick={() => { handleMarkRead(n.id); setNotifDropdownOpen(false); nav(getNotificationUrl(n)) }}
                          >
                            <div className={`ntf-dropdown-icon ntf-icon-${n.type}`}>
                              {Icon && <Icon size={15} strokeWidth={2} />}
                            </div>
                            <div className="ntf-dropdown-text">
                              <div className="ntf-dropdown-message">{n.message}</div>
                              <div className="ntf-dropdown-time">{formatRelativeTime(n.created_at)}</div>
                            </div>
                          </div>
                        )
                      })
                    )}
                  </div>
                  <div className="ntf-dropdown-footer">
                    <Link to="/notifications" onClick={() => setNotifDropdownOpen(false)}>
                      View all notifications
                    </Link>
                  </div>
                </div>
              </>
            )}
          </div>

          {((location.pathname === '/profile') || ['/', '/disputes', '/browse', '/offers'].includes(location.pathname) || location.pathname === '/orders' || location.pathname.startsWith('/orders/') || location.pathname === '/buyer-requests' || (location.pathname.startsWith('/buyer-requests/') && !location.pathname.startsWith('/buyer-requests/create'))) && (
            <button
              className={`mh-notif rp-header-btn${rpIsOpen ? ' rp-header-btn--active' : ''}`}
              onClick={rpToggle}
              aria-label="Toggle panel"
            >
              <PanelRight size={20} />
            </button>
          )}

          {user?.has_wallet && (
            <button className={`mh-notif${location.pathname === '/wallet' ? ' mh-notif--active' : ''}`} aria-label="Wallet" onClick={() => nav('/wallet')}>
              <Wallet size={20} />
            </button>
          )}

          <div style={{ position: 'relative' }}>
            <div
              ref={avatarRef}
              className="mh-avatar-wrap"
              onClick={() => setAvatarDropdownOpen((v) => !v)}
            >
              <div className="mh-avatar">
                {user?.avatar && !avatarError ? (
                  <img src={user.avatar} alt="User" onError={() => setAvatarError(true)} />
                ) : (
                  <span>{(user?.first_name || user?.email || 'J').charAt(0).toUpperCase()}</span>
                )}
              </div>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#555" strokeWidth="2.5">
                <path d="M6 9l6 6 6-6"/>
              </svg>
            </div>

            {avatarDropdownOpen && (
              <>
                <div className="ntf-overlay ntf-overlay--show" onClick={() => setAvatarDropdownOpen(false)} />
                <div ref={avatarDropdownRef} className="ntf-dropdown mh-avatar-dropdown">
                  {isAuthenticated && (
                    <div className="mh-avatar-menu-identity">
                      <div className="mh-avatar-menu-photo">
                        {user?.avatar && !avatarError ? (
                          <img src={user.avatar} alt="" />
                        ) : (
                          <span>{(user?.first_name || user?.email || 'J').charAt(0).toUpperCase()}</span>
                        )}
                      </div>
                      <div className="mh-avatar-menu-details">
                        <div className="mh-avatar-menu-name">{displayName}</div>
                        <div className="mh-avatar-menu-email">{user?.email ?? ''}</div>
                      </div>
                    </div>
                  )}
                  <div className="ntf-dropdown-list">
                    {isAuthenticated && (
                      <div className="ntf-dropdown-item mh-avatar-menu-link" onClick={() => { setAvatarDropdownOpen(false); nav('/profile') }}>
                        <div className="ntf-dropdown-icon mh-avatar-menu-link-icon">
                          <User size={15} strokeWidth={2} />
                        </div>
                        <div className="ntf-dropdown-text">
                          <div className="ntf-dropdown-message">My Profile</div>
                        </div>
                      </div>
                    )}
                  </div>
                  <div className="ntf-dropdown-footer">
                    {isAuthenticated ? (
                      <button
                        className="mh-avatar-menu-action mh-avatar-menu-action--signout"
                        onClick={() => { setAvatarDropdownOpen(false); logout() }}
                      >
                        <LogOut size={15} />
                        Sign out
                      </button>
                    ) : (
                      <button
                        className="mh-avatar-menu-action mh-avatar-menu-action--signin"
                        onClick={() => { setAvatarDropdownOpen(false); nav('/login') }}
                      >
                        <LogOut size={15} />
                        Sign in
                      </button>
                    )}
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </header>
  )
}

