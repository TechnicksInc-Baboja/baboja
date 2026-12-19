import { useState, useEffect } from 'react'
import { Bell, RefreshCw, CheckCheck, Trash2, AlertTriangle, Info, DollarSign, MessageSquare, Shield, ShoppingBag, EyeOff, Edit, Lock, Snowflake, Ban, TrendingUp, TrendingDown, UserPlus, Sparkles, Camera, Video, Activity, Phone } from 'lucide-react'
import { notificationService, getNotificationUrl } from '../../../services/notificationService'
import { useNavigate } from 'react-router-dom'

const TYPE_ICONS = {
  offer_received: DollarSign,
  match_found: Bell,
  offer_accepted: CheckCheck,
  offer_rejected: AlertTriangle,
  escrow_funded: Shield,
  escrow_released: Shield,
  order_shipped: ShoppingBag,
  order_delivered: ShoppingBag,
  new_message: MessageSquare,
  incoming_call: Phone,
  call_missed: Phone,
  call_declined: Phone,
  call_busy: Phone,
  call_ended: Phone,
  call_failed: Phone,
  dispute_opened: AlertTriangle,
  signup_welcome: Info,
  demand_approved: CheckCheck,
  demand_rejected: AlertTriangle,
  demand_revision_requested: Edit,
  demand_flagged: AlertTriangle,
  demand_hidden: EyeOff,
  account_suspended: AlertTriangle,
  account_banned: AlertTriangle,
  wallet_locked: Lock,
  wallet_unlocked: Lock,
  wallet_frozen: Snowflake,
  wallet_unfrozen: Snowflake,
  wallet_withdrawals_suspended: Ban,
  wallet_withdrawals_enabled: CheckCheck,
  wallet_credited: TrendingUp,
  wallet_debited: TrendingDown,
  new_follower: UserPlus,
  new_demand_for_you: Sparkles,
  new_story_for_you: Camera,
  new_reel_for_you: Video,
  demand_activity: Activity,
  demand_updated: RefreshCw,
  contact_fee_paid: DollarSign,
  contact_fee_received: DollarSign,
  contact_fee_expiring: RefreshCw,
  contact_fee_expired: AlertTriangle,
}

const TYPE_COLORS = {
  offer_received: { bg: '#EEF2FF', color: '#6366f1' },
  match_found: { bg: '#FFF0EB', color: '#FF6B35' },
  offer_accepted: { bg: '#ECFDF5', color: '#10b981' },
  offer_rejected: { bg: '#FEF2F2', color: '#DC2626' },
  escrow_funded: { bg: '#F0FDF4', color: '#16A34A' },
  escrow_released: { bg: '#F0FDF4', color: '#16A34A' },
  order_shipped: { bg: '#FFFBEB', color: '#F59E0B' },
  order_delivered: { bg: '#ECFDF5', color: '#10b981' },
  new_message: { bg: '#EEF2FF', color: '#6366f1' },
  dispute_opened: { bg: '#FEF2F2', color: '#DC2626' },
  signup_welcome: { bg: '#F1F3F5', color: '#6B7280' },
  demand_approved: { bg: '#ECFDF5', color: '#10b981' },
  demand_rejected: { bg: '#FEF2F2', color: '#DC2626' },
  new_follower: { bg: '#FFF0EB', color: '#FF6B35' },
  demand_revision_requested: { bg: '#FFFBEB', color: '#F59E0B' },
  demand_flagged: { bg: '#FFF0EB', color: '#FF6B35' },
  demand_hidden: { bg: '#F1F3F5', color: '#6B7280' },
  account_suspended: { bg: '#FFFBEB', color: '#F59E0B' },
  account_banned: { bg: '#FEF2F2', color: '#DC2626' },
  wallet_locked: { bg: '#FFFBEB', color: '#F59E0B' },
  wallet_unlocked: { bg: '#ECFDF5', color: '#10b981' },
  wallet_frozen: { bg: '#EFF6FF', color: '#3B82F6' },
  wallet_unfrozen: { bg: '#ECFDF5', color: '#10b981' },
  wallet_withdrawals_suspended: { bg: '#FEF2F2', color: '#DC2626' },
  wallet_withdrawals_enabled: { bg: '#ECFDF5', color: '#10b981' },
  wallet_credited: { bg: '#ECFDF5', color: '#10b981' },
  wallet_debited: { bg: '#FEF2F2', color: '#DC2626' },
}

function timeAgo(dateStr) {
  if (!dateStr) return ''
  const diff = Date.now() - new Date(dateStr).getTime()
  const mins = Math.floor(diff / 60000)
  if (mins < 1) return 'Just now'
  if (mins < 60) return `${mins}m ago`
  const hours = Math.floor(mins / 60)
  if (hours < 24) return `${hours}h ago`
  const days = Math.floor(hours / 24)
  return `${days}d ago`
}

export default function NotificationCenter() {
  const navigate = useNavigate()
  const [notifications, setNotifications] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)

  const fetchData = async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await notificationService.list({ page_size: 50 })
      setNotifications(Array.isArray(res?.results) ? res.results : Array.isArray(res) ? res : [])
    } catch (err) {
      setError(err.message ?? 'Failed to load notifications')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { fetchData() }, [])

  const handleMarkRead = async (id) => {
    try {
      await notificationService.markRead(id)
      setNotifications((prev) =>
        prev.map((n) => (n.id === id ? { ...n, is_read: true } : n))
      )
    } catch {}
  }

  const handleMarkAllRead = async () => {
    try {
      await notificationService.markAllRead()
      setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })))
    } catch {}
  }

  const handleDelete = async (id) => {
    try {
      await notificationService.delete(id)
      setNotifications((prev) => prev.filter((n) => n.id !== id))
    } catch {}
  }

  const handleClick = (n) => {
    const url = getNotificationUrl(n)
    if (url && url !== '/notifications') {
      navigate(url)
    }
    if (!n.is_read) handleMarkRead(n.id)
  }

  const unreadCount = notifications.filter((n) => !n.is_read).length

  return (
    <div className="nc-card">
      <div className="nc-header">
        <div className="nc-header-left">
          <h3 className="nc-title">Notifications</h3>
          {unreadCount > 0 && <span className="nc-unread-badge">{unreadCount}</span>}
        </div>
        <div className="nc-header-actions">
          {unreadCount > 0 && (
            <button className="nc-mark-btn" onClick={handleMarkAllRead} title="Mark all read">
              <CheckCheck size={14} />
            </button>
          )}
          <button className="nc-refresh-btn" onClick={fetchData} disabled={loading}>
            <RefreshCw size={14} className={loading ? 'nc-spin' : ''} />
          </button>
        </div>
      </div>

      {error && (
        <div className="nc-error">
          <AlertTriangle size={14} />
          <span>{error}</span>
          <button className="nc-retry-btn" onClick={fetchData}>Retry</button>
        </div>
      )}

      {!error && notifications.length === 0 && (
        <div className="nc-empty">
          <Bell size={32} strokeWidth={1.5} color="#D1D5DB" />
          <p>No notifications yet</p>
        </div>
      )}

      <div className="nc-list">
        {notifications.map((n) => {
          const Icon = TYPE_ICONS[n.type] ?? Bell
          const colors = TYPE_COLORS[n.type] ?? { bg: '#F1F3F5', color: '#6B7280' }
          return (
            <div
              key={n.id}
              className={`nc-item ${n.is_read ? '' : 'nc-item--unread'}`}
              onClick={() => handleClick(n)}
            >
              <div className="nc-item-icon" style={{ background: colors.bg, color: colors.color }}>
                <Icon size={16} />
              </div>
              <div className="nc-item-body">
                <p className="nc-item-title">{n.title ?? n.type.replace(/_/g, ' ')}</p>
                {n.message && <p className="nc-item-message">{n.message}</p>}
                <span className="nc-item-time">{timeAgo(n.created_at)}</span>
              </div>
              <button
                className="nc-delete-btn"
                onClick={(e) => { e.stopPropagation(); handleDelete(n.id) }}
                title="Delete"
              >
                <Trash2 size={12} />
              </button>
            </div>
          )
        })}
      </div>
    </div>
  )
}
