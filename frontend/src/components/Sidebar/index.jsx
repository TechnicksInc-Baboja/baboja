import { useEffect, useRef, useState, useCallback } from 'react'
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom'
import { BarChart3, Banknote, ChevronDown, Compass, Film, GitMerge, Home, MessageCircle, MessageSquare, PhoneCall, Settings, Sparkles, Zap, Plus, Menu, PanelLeftClose, Package, Scale, Shield, Users, Wallet, Lock, FileText, Tag, AlertTriangle, Activity, ClipboardList, TrendingUp, Sliders, FolderTree, X } from 'lucide-react'
import { useApp } from '../../context/AppContext'
import { ROUTES } from '../../utils/constants'
import { adminService } from '../../services/adminService'
import { messageService } from '../../services'

/**
 * Nav item definitions.
 * Each maps a label + icon to a React Router route path.
 * NavLink automatically applies sb-nav-item--active based on the current URL.
 */
export default function Sidebar() {
  const nav = useNavigate()
  const location = useLocation()
  const {
    sidebarOpen,
    sidebarCompact,
    expandSidebar,
    collapseSidebar,
    closeSidebar,
    user,
    isBuyer,
    isSeller,
    isAuthenticated,
    isStaffOnly,
    discoveryFlags,
  } = useApp()
  const enabledStaff = isStaffOnly && user?.staff_active !== false
  const isChief = user?.staff_role === 'chief'
  const canCreateDemand = isChief || user?.staff_role === 'staff'
  const isAdminArea = enabledStaff && location.pathname.startsWith('/admin')
  const [avatarError, setAvatarError] = useState(false)
  const [unreadCount, setUnreadCount] = useState(0)
  const [platformName, setPlatformName] = useState('BabaOja')
  const [adminCtaOpen, setAdminCtaOpen] = useState(false)
  const adminCtaRef = useRef(null)

  useEffect(() => {
    adminService.publicSettings().then((data) => {
      if (data?.platform_name) {
        setPlatformName(data.platform_name)
        document.title = `${data.platform_name} - Dashboard`
      }
    }).catch(() => {})
  }, [])

  useEffect(() => { setAvatarError(false) }, [user?.avatar])

  useEffect(() => {
    setAdminCtaOpen(false)
  }, [location.pathname])

  useEffect(() => {
    if (!adminCtaOpen) return undefined

    const handlePointerDown = (event) => {
      if (!adminCtaRef.current?.contains(event.target)) setAdminCtaOpen(false)
    }
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') setAdminCtaOpen(false)
    }

    document.addEventListener('mousedown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('mousedown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [adminCtaOpen])

  const fetchUnreadCount = useCallback(async () => {
    try {
      const res = await messageService.getUnreadCount()
      setUnreadCount(res.count ?? 0)
    } catch { /* ignore */ }
  }, [])

  useEffect(() => {
    if (!isAuthenticated) return
    fetchUnreadCount()
    const interval = setInterval(() => {
      if (document.visibilityState === 'visible') fetchUnreadCount()
    }, 30000)
    const onVisible = () => {
      if (document.visibilityState === 'visible') fetchUnreadCount()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      clearInterval(interval)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [isAuthenticated, fetchUnreadCount])

  const regularNavItems = [
    ...(isAuthenticated && !isStaffOnly ? [{ label: 'Dashboard', icon: BarChart3, to: ROUTES.DASHBOARD }] : []),
    ...(!isAuthenticated || !isBuyer || isSeller
      ? [{ label: 'All Demands', icon: Home, to: ROUTES.HOME, end: true }]
      : []),
    ...(discoveryFlags?.explore_enabled !== false
      ? [{ label: 'Explore', icon: Compass, to: ROUTES.EXPLORE }]
      : []),
    ...(isAuthenticated && discoveryFlags?.reels_enabled !== false
      ? [{ label: 'Reels', icon: Film, to: ROUTES.REELS }]
      : []),
    ...(isAuthenticated && discoveryFlags?.behavioural_personalisation_enabled !== false
      ? [{ label: 'For You', icon: Sparkles, to: ROUTES.RECOMMENDATIONS }]
      : []),
    ...(isAuthenticated && isBuyer
      ? [{ label: 'My Posts', icon: BarChart3, to: ROUTES.BUYER_REQUESTS }]
      : isAuthenticated && !isBuyer
        ? [{ label: 'My Offers', icon: Zap, to: ROUTES.OFFERS }]
        : []),
    ...(isAuthenticated
      ? [
          { label: 'Orders', icon: Package, to: ROUTES.ORDERS },
          { label: 'Disputes', icon: Scale, to: ROUTES.DISPUTES },
          { label: 'Messages', icon: MessageSquare, to: ROUTES.MESSAGES },
          { label: 'Chat', icon: MessageCircle, to: ROUTES.CHAT },
          { label: 'Settings', icon: Settings, to: ROUTES.PROFILE },
        ]
      : []),
    ...(enabledStaff
      ? [{ label: 'Admin Dashboard', icon: Shield, to: '/admin' }]
      : []),
  ]

  const chiefAdminNavItems = [
    { label: 'Dashboard', icon: BarChart3, to: '/admin', end: true },
    { label: 'Orders', icon: Package, to: '/admin/orders' },
    { label: 'Analytics', icon: TrendingUp, to: '/admin/analytics' },
    { label: 'Revenue', icon: Banknote, to: '/admin/revenue' },
    { label: 'Disputes', icon: AlertTriangle, to: '/admin/disputes' },
    { label: 'Categories', icon: FolderTree, to: '/admin/categories' },
    { label: 'Demands', icon: FileText, to: '/admin/demands' },
    { label: 'Offers', icon: Tag, to: '/admin/offers' },
    { label: 'Escrows', icon: Lock, to: '/admin/escrows' },
    { label: 'Wallets', icon: Wallet, to: '/admin/wallets' },
    { label: 'Fees', icon: Sliders, to: '/admin/fees' },
    { label: 'Users', icon: Users, to: '/admin/users' },
    { label: 'Risk', icon: Activity, to: '/admin/risk' },
    { label: 'Calls', icon: PhoneCall, to: '/admin/calls' },
    { label: 'Staff', icon: Shield, to: '/admin/staff' },
    { label: 'Audit Log', icon: ClipboardList, to: '/admin/audit-log' },
    { label: 'Matching', icon: GitMerge, to: '/admin/matching' },
    { label: 'Matching Analytics', icon: TrendingUp, to: '/admin/matching/analytics' },
    { label: 'Discovery', icon: Compass, to: '/admin/discovery' },
    { label: 'Settings', icon: Sliders, to: '/admin/settings' },
    { label: 'Client area', icon: Home, to: ROUTES.HOME },
  ]
  const staffAdminNavItems = [
    { label: 'Dashboard', icon: BarChart3, to: '/admin', end: true },
    { label: 'Orders', icon: Package, to: '/admin/orders' },
    { label: 'Disputes', icon: AlertTriangle, to: '/admin/disputes' },
    { label: 'Demands', icon: FileText, to: '/admin/demands' },
    { label: 'Offers', icon: Tag, to: '/admin/offers' },
    { label: 'Users', icon: Users, to: '/admin/users' },
    { label: 'Calls', icon: PhoneCall, to: '/admin/calls' },
    { label: 'Client area', icon: Home, to: ROUTES.HOME },
  ]
  const adminNavItems = enabledStaff
    ? isChief ? chiefAdminNavItems : staffAdminNavItems
    : []
  const visibleNavItems = isAdminArea ? adminNavItems : regularNavItems

  const handleNavClick = collapseSidebar
  const navigateFromPromo = (path) => {
    setAdminCtaOpen(false)
    nav(path)
    handleNavClick()
  }

  return (
    <aside className={`sidebar${sidebarOpen ? ' sidebar--open' : ''}${sidebarCompact ? ' sidebar--compact' : ''}`}>

      {/* ── Logo / toggle row ── */}
      <div className="sb-logo-row">
        <button
          className="sb-toggle"
          onClick={sidebarOpen ? collapseSidebar : expandSidebar}
          aria-label={sidebarOpen ? 'Collapse sidebar to icons' : 'Expand sidebar'}
          aria-expanded={sidebarOpen}
        >
          {sidebarOpen ? (
            <PanelLeftClose size={20} strokeWidth={1.8} className="sb-toggle-icon" />
          ) : (
            <Menu size={20} strokeWidth={1.8} className="sb-toggle-icon" />
          )}
          {/* Square logo expands the compact rail. */}
          <img className="sb-logo-mark" src="/logo-collapse.png" alt="" aria-hidden="true" />
        </button>
        <Link to={ROUTES.HOME} className="sb-brand-link" aria-label={`${platformName} home`}>
          <img className="sb-logo-image" src="/logo-main.png" alt={platformName} />
        </Link>
      </div>
      {sidebarCompact && (
        <button
          className="sb-compact-close"
          onClick={closeSidebar}
          aria-label="Close compact sidebar"
          title="Close sidebar"
        >
          <X size={18} strokeWidth={1.8} />
        </button>
      )}

      {/* ── Nav links ── */}
      <nav className="sb-nav">
        {isAdminArea && <div className="sb-section-header">Admin Area</div>}
        {visibleNavItems.map(({ label, icon: Icon, to, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            className={({ isActive }) =>
              `sb-nav-item${isActive ? ' sb-nav-item--active' : ''}`
            }
            title={label}
            onClick={handleNavClick}
          >
            <span className="sb-nav-icon-wrap">
              <Icon size={18} strokeWidth={1.8} className="sb-nav-icon" />
              {label === 'Messages' && unreadCount > 0 && (
                <span className="sb-nav-badge">{unreadCount > 99 ? '99+' : unreadCount}</span>
              )}
            </span>
            <span className="sb-nav-label">{label}</span>
          </NavLink>
        ))}
      </nav>

      {/* ── Role-based promo card ── */}
      {(isAdminArea || isBuyer || isSeller) && <div className={`sb-promo${isAdminArea ? ' sb-promo--admin' : ''}`}>
        {isAdminArea ? (
          <>
            <div className="sb-promo-icon">
              <Shield size={20} strokeWidth={2} />
            </div>
            <p className="sb-promo-title">Admin actions</p>
            <p className="sb-promo-desc">Create a buyer demand or browse current demands.</p>
            <button
              className="sb-promo-btn sb-promo-btn--menu"
              onClick={() => setAdminCtaOpen((open) => !open)}
              aria-expanded={adminCtaOpen}
              aria-controls="sb-admin-cta-menu"
            >
              Admin CTA
              <ChevronDown size={16} className={adminCtaOpen ? 'sb-promo-chevron--open' : ''} />
            </button>
            {adminCtaOpen && (
              <div className="sb-promo-menu" id="sb-admin-cta-menu" aria-label="Admin actions">
                {canCreateDemand && (
                  <button className="sb-promo-menu-btn" onClick={() => navigateFromPromo(ROUTES.CREATE_BUYER_REQUEST)}>
                    <Plus size={15} strokeWidth={2.5} />
                    Post Demand
                  </button>
                )}
                <button className="sb-promo-menu-btn" onClick={() => navigateFromPromo(ROUTES.BROWSE_DEMANDS)}>
                  <Compass size={15} strokeWidth={2} />
                  Browse Demand
                </button>
              </div>
            )}
          </>
        ) : isBuyer ? (
          <>
            <div className="sb-promo-icon">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none"
                   stroke="#FF6B35" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <rect x="2" y="3" width="20" height="14" rx="2"/>
                <path d="M8 21h8M12 17v4"/>
              </svg>
            </div>
            <p className="sb-promo-title">Post a New Demand</p>
            <p className="sb-promo-desc">Tell sellers what you need and get competitive offers.</p>
            <button className="sb-promo-btn" onClick={() => navigateFromPromo(ROUTES.CREATE_BUYER_REQUEST)}>
              <Plus size={15} strokeWidth={2.5} />
              Post Demand
            </button>
          </>
        ) : (
          <>
            <div className="sb-promo-icon">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none"
                   stroke="#6C63FF" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="11" cy="11" r="8"/>
                <path d="M21 21l-4.35-4.35"/>
              </svg>
            </div>
            <p className="sb-promo-title">Browse Demands</p>
            <p className="sb-promo-desc">Find buyer requests and submit your offers.</p>
            <button className="sb-promo-btn" onClick={() => navigateFromPromo(ROUTES.BROWSE_DEMANDS)}>
              <Plus size={15} strokeWidth={2.5} />
              Browse Demands
            </button>
          </>
        )}
      </div>}

      {/* ── User profile ── */}
      <div className="sb-user">
        <div className="sb-user-avatar">
          {user?.avatar && !avatarError ? (
            <img src={user.avatar} alt="User" style={{ width: '100%', height: '100%', objectFit: 'cover', borderRadius: '50%' }} onError={() => setAvatarError(true)} />
          ) : (
            ([user?.first_name, user?.last_name].filter(Boolean).join(' ') || user?.email || 'J').charAt(0).toUpperCase()
          )}
        </div>
        <div className="sb-user-info">
          <span className="sb-user-name">{user?.name ?? ([user?.first_name, user?.last_name].filter(Boolean).join(' ') || 'User')}</span>
          <span className="sb-user-email">{user?.email ?? ''}</span>
        </div>
        <svg className="sb-user-chevron" width="14" height="14" viewBox="0 0 24 24"
             fill="none" stroke="#94a3b8" strokeWidth="2">
          <path d="M6 9l6 6 6-6"/>
        </svg>
      </div>
    </aside> 
  )
}
