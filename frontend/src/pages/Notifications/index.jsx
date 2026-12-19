import { useState, useEffect, useCallback } from 'react'
import { Bell, Zap, CheckCircle, Lock, Package, CheckCheck, RefreshCw, X, RotateCcw, MessageSquare, AlertTriangle, Trash2, Wallet, UserPlus, Heart, Clock, ExternalLink, Sparkles, Camera, Video, Activity, Phone } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { notificationService, getNotificationUrl } from '../../services'
import Pagination from '../../components/Pagination'
import { PAGE_SIZE } from '../../utils/constants'

const NOTIF_ICONS = {
  offer_received:  Zap,
  offer_accepted:  CheckCircle,
  offer_rejected:  X,
  escrow_funded:   Lock,
  escrow_released: CheckCircle,
  escrow_refunded: RotateCcw,
  order_shipped:   Package,
  order_delivered: Package,
  new_message:     MessageSquare,
  incoming_call:   Phone,
  call_missed:     Phone,
  call_declined:   Phone,
  call_busy:       Phone,
  call_ended:      Phone,
  call_failed:     Phone,
  dispute_opened:  AlertTriangle,
  wallet_deposit:  Wallet,
  wallet_withdrawal: Wallet,
  transaction_activity: Wallet,
  signup_welcome:     UserPlus,
  match_found:        Heart,
  contact_fee_paid:      Wallet,
  contact_fee_received:  Wallet,
  contact_fee_expiring:  Clock,
  contact_fee_expired:   Clock,
  new_follower:          UserPlus,
  new_demand_for_you:    Sparkles,
  new_story_for_you:     Camera,
  new_reel_for_you:      Video,
  demand_activity:       Activity,
  demand_updated:        RefreshCw,
}

function formatRelativeTime(dateStr) {
  const now = new Date()
  const d = new Date(dateStr)
  const diffMs = now - d
  const diffMins = Math.floor(diffMs / 60000)
  if (diffMins < 1) return 'Just now'
  if (diffMins < 60) return `${diffMins}m ago`
  const diffHours = Math.floor(diffMins / 60)
  if (diffHours < 24) return `${diffHours}h ago`
  const diffDays = Math.floor(diffHours / 24)
  if (diffDays === 1) return 'Yesterday'
  if (diffDays < 7) return `${diffDays}d ago`
  return d.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: d.getFullYear() !== now.getFullYear() ? 'numeric' : undefined })
}

function formatFullTime(dateStr) {
  const d = new Date(dateStr)
  return d.toLocaleString('en-US', { month: 'long', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })
}

const DEMO_NOTIFICATIONS = [
  { id: 1,  type: 'offer_received',  title: 'New Offer',        message: 'TechSupplyCo placed an offer on your request "Ergonomic office chair".', is_read: false, created_at: '2026-06-25T08:30:00Z' },
  { id: 2,  type: 'offer_received',  title: 'New Offer',        message: 'OfficeFurniturePro placed an offer on your request "Standing desk".',      is_read: false, created_at: '2026-06-24T14:20:00Z' },
  { id: 3,  type: 'offer_accepted',  title: 'Ergonomic office chair', message: 'Sarah J. accepted your offer on "Ergonomic office chair".',          is_read: false, created_at: '2026-06-22T10:00:00Z' },
  { id: 4,  type: 'offer_accepted',  title: 'Conference table',       message: 'Mike R. accepted your offer on "Conference table".',                 is_read: true,  created_at: '2026-06-20T09:00:00Z' },
  { id: 5,  type: 'escrow_funded',   title: 'Ergonomic office chair', message: 'Buyer funded the escrow for order #1 — "Ergonomic office chair".',   is_read: false, created_at: '2026-06-22T14:05:00Z' },
  { id: 6,  type: 'escrow_funded',   title: 'Standing desk',          message: 'Escrow has been funded for order #2 — "Standing desk".',             is_read: true,  created_at: '2026-06-21T11:30:00Z' },
  { id: 7,  type: 'order_delivered', title: 'Ergonomic office chair', message: 'Order #1 — "Ergonomic office chair" has been completed successfully.', is_read: true, created_at: '2026-06-24T09:00:00Z' },
  { id: 8,  type: 'order_delivered', title: 'Monitor arm',            message: 'Order #3 — "Monitor arm" has been delivered.',                      is_read: true,  created_at: '2026-06-23T16:00:00Z' },
  { id: 9,  type: 'match_found',     title: 'Match Found!',     message: 'A seller matched your request "Standing desk". Check their offer.',       is_read: false, created_at: '2026-06-26T10:00:00Z' },
  { id: 10, type: 'wallet_deposit',  title: 'Deposit Received', message: 'Your wallet has been funded with $500.',                                    is_read: false, created_at: '2026-06-26T12:00:00Z' },
]

export default function NotificationsPage() {
  const nav = useNavigate()
  const [notifications, setNotifications] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [currentPage, setCurrentPage] = useState(1)
  const [totalCount, setTotalCount] = useState(0)
  const [totalPages, setTotalPages] = useState(0)
  const [isDemo, setIsDemo] = useState(false)
  const [detailNotif, setDetailNotif] = useState(null)
  const [actionError, setActionError] = useState(null)

  const unreadCount = notifications.filter((n) => !n.is_read).length

  const fetchNotifications = useCallback(async (page = 1) => {
    setLoading(true); setError(null); setIsDemo(false)
    try {
      const res = await notificationService.list({ page, page_size: PAGE_SIZE })
      const items = Array.isArray(res) ? res : (res.results ?? [])
      setNotifications(items)
      if (!Array.isArray(res)) {
        setTotalCount(res.count ?? items.length)
        setTotalPages(Math.ceil((res.count ?? items.length) / PAGE_SIZE))
      } else {
        setTotalCount(items.length)
        setTotalPages(Math.ceil(items.length / PAGE_SIZE))
      }
    } catch (err) {
      console.warn('Notifications API unavailable, using demo:', err.message)
      setIsDemo(true)
      const total = DEMO_NOTIFICATIONS.length
      setTotalCount(total)
      setTotalPages(Math.ceil(total / PAGE_SIZE))
      const start = (page - 1) * PAGE_SIZE
      setNotifications(DEMO_NOTIFICATIONS.slice(start, start + PAGE_SIZE))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { fetchNotifications(currentPage) }, [currentPage, fetchNotifications])

  const handlePageChange = (page) => {
    setCurrentPage(page)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  // Only touch local state after the API confirms the change. Pretending a
  // failed action succeeded left the next refresh showing the old value.
  const handleMarkRead = async (id) => {
    setActionError(null)
    try {
      await notificationService.markRead(id)
      setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, is_read: true } : n)))
      setDetailNotif((prev) => (prev?.id === id ? { ...prev, is_read: true } : prev))
    } catch {
      setActionError('Could not mark this notification as read. Please try again.')
    }
  }

  const handleMarkAllRead = async () => {
    setActionError(null)
    try {
      await notificationService.markAllRead()
      setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })))
    } catch {
      setActionError('Could not mark all notifications as read. Please try again.')
    }
  }

  const handleDelete = async (id) => {
    setActionError(null)
    try {
      await notificationService.delete(id)
      setNotifications((prev) => prev.filter((n) => n.id !== id))
      const remainingCount = Math.max(0, totalCount - 1)
      const remainingPages = Math.ceil(remainingCount / PAGE_SIZE)
      setTotalCount(remainingCount)
      setTotalPages(remainingPages)
      setDetailNotif((prev) => prev?.id === id ? null : prev)
      if (notifications.length === 1 && currentPage > remainingPages) {
        setCurrentPage(Math.max(1, remainingPages))
      }
    } catch {
      setActionError('Could not delete this notification. Please try again.')
    }
  }

  const openDetail = async (n) => {
    setDetailNotif(n)
    if (!n.is_read) handleMarkRead(n.id)
  }

  const openNotification = (n) => {
    const url = getNotificationUrl(n)
    if (url !== '/notifications') {
      if (!n.is_read) handleMarkRead(n.id)
      nav(url)
      return
    }
    openDetail(n)
  }

  const Icon = detailNotif ? NOTIF_ICONS[detailNotif.type] || Bell : Bell

  return (
    <div className="ntf-page">
      <div className="ntf-toolbar">
        <h2 className="ntf-toolbar-title">Notifications</h2>
        {totalCount > 0 && <span className="ntf-total-count">{totalCount} notification{totalCount !== 1 ? 's' : ''}</span>}
        <button className="ntf-mark-all-btn" disabled={unreadCount === 0} onClick={handleMarkAllRead}>
          <CheckCheck size={15} /> Mark all as read
        </button>
      </div>

      {actionError && (
        <div className="br-notice" role="alert" style={{ marginBottom: 12 }}>{actionError}</div>
      )}

      {loading ? (
        <div className="br-loading"><div className="br-spinner" /><span>Loading notifications…</span></div>
      ) : error ? (
        <div className="br-error">
          <p>{error}</p>
          <button className="br-retry-btn" onClick={() => fetchNotifications(currentPage)}><RefreshCw size={14} /> Retry</button>
        </div>
      ) : notifications.length === 0 ? (
        <div className="msg-empty" style={{ flex: 1 }}>
          <Bell size={48} />
          <h3>No notifications yet</h3>
          <p>When you receive new offers, order updates, or escrow notifications, they will appear here.</p>
        </div>
      ) : (
        <>
          {isDemo && (
            <div className="br-notice" style={{ margin: '0 0 12px' }}>
              Showing sample data — backend API is not available.
            </div>
          )}
          <div className="ntf-list">
            {notifications.map((n) => {
            const Icon = NOTIF_ICONS[n.type]
            return (
              <div key={n.id} className={`ntf-item${!n.is_read ? ' ntf-item--unread' : ''}`} onClick={() => openNotification(n)}>
                <div className={`ntf-item-icon ntf-icon-${n.type}`}>
                  {Icon && <Icon size={17} strokeWidth={2} />}
                </div>
                <div className="ntf-item-content">
                  <div className="ntf-item-title">{n.title}</div>
                  <div className="ntf-item-message">{n.message}</div>
                  <div className="ntf-item-time">{formatRelativeTime(n.created_at)}</div>
                </div>
                {!n.is_read && <div className="ntf-item-dot" />}
                <button className="ntf-mark-btn" onClick={(e) => { e.stopPropagation(); handleMarkRead(n.id) }}>
                  <CheckCheck size={12} /> Read
                </button>
                <button
                  type="button"
                  className="ntf-delete-btn"
                  aria-label={`Delete notification: ${n.title || n.type}`}
                  title="Delete notification"
                  onClick={(e) => { e.stopPropagation(); handleDelete(n.id) }}
                >
                  <Trash2 size={14} />
                </button>
              </div>
            )
          })}
        </div>
          <Pagination
            currentPage={currentPage}
            totalPages={totalPages}
            totalCount={totalCount}
            pageSize={PAGE_SIZE}
            loading={loading}
            onPageChange={handlePageChange}
          />
        </>
      )}

      {/* Detail Modal */}
      {detailNotif && (
        <div className="ntf-detail-overlay" onClick={() => setDetailNotif(null)}>
          <div className="ntf-detail-modal" onClick={(e) => e.stopPropagation()}>
            <button className="ntf-detail-close" onClick={() => setDetailNotif(null)}><X size={18} /></button>
            <div className="ntf-detail-header">
              <div className={`ntf-detail-icon ntf-icon-${detailNotif.type}`}>
                <Icon size={24} strokeWidth={2} />
              </div>
              <div>
                <h3 className="ntf-detail-title">{detailNotif.title}</h3>
                <div className="ntf-detail-time">{formatFullTime(detailNotif.created_at)}</div>
              </div>
            </div>
            <div className="ntf-detail-body">
              <p className="ntf-detail-message">{detailNotif.message}</p>
              {getNotificationUrl(detailNotif) !== '/notifications' && (
                <button className="ntf-detail-link" onClick={() => { setDetailNotif(null); nav(getNotificationUrl(detailNotif)) }}>
                  <ExternalLink size={14} /> View details
                </button>
              )}
            </div>
            <div className="ntf-detail-actions">
              {!detailNotif.is_read && (
                <button className="ntf-detail-action ntf-detail-action--read" onClick={() => handleMarkRead(detailNotif.id)}>
                  <CheckCheck size={15} /> Mark as read
                </button>
              )}
              <button className="ntf-detail-action ntf-detail-action--delete" onClick={() => handleDelete(detailNotif.id)}>
                <Trash2 size={15} /> Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}