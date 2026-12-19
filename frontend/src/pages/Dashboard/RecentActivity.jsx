import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { Bell, DollarSign, Package, MessageCircle, AlertTriangle, CheckCircle, ChevronRight } from 'lucide-react'
import { notificationService } from '../../services'
import { timeAgo } from '../../utils/helpers'

const NOTIFICATION_ICONS = {
  offer_received:  { Icon: Bell,       color: '#6366f1', bg: '#EEF2FF' },
  offer_accepted:  { Icon: CheckCircle, color: '#16A34A', bg: '#F0FDF4' },
  offer_rejected:  { Icon: AlertTriangle, color: '#DC2626', bg: '#FEF2F2' },
  escrow_funded:   { Icon: DollarSign, color: '#2563EB', bg: '#EFF6FF' },
  escrow_released: { Icon: DollarSign, color: '#16A34A', bg: '#F0FDF4' },
  escrow_refunded: { Icon: DollarSign, color: '#D97706', bg: '#FFFBEB' },
  order_shipped:   { Icon: Package,   color: '#16A34A', bg: '#F0FDF4' },
  order_delivered: { Icon: CheckCircle, color: '#059669', bg: '#F0FDF4' },
  new_message:     { Icon: MessageCircle, color: '#2563EB', bg: '#EFF6FF' },
  dispute_opened:  { Icon: AlertTriangle, color: '#DC2626', bg: '#FEF2F2' },
}

export default function RecentActivity() {
  const nav = useNavigate()
  const [activities, setActivities] = useState(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const res = await notificationService.list({ page_size: 5 })
        if (cancelled) return
        setActivities(Array.isArray(res) ? res : (res.results ?? []))
      } catch {
        if (cancelled) return
        setFailed(true)
        setActivities([])
      }
    })()
    return () => { cancelled = true }
  }, [])

  const items = activities

  return (
    <div className="ra-card">
      <div className="ra-card-header">
        <h3 className="ra-card-title">Recent Activity</h3>
      </div>
      <div className="ra-card-body">
        {items === null ? (
          <p className="ra-empty">Loading…</p>
        ) : failed ? (
          <p className="ra-empty">Couldn't load recent activity.</p>
        ) : items.length === 0 ? (
          <p className="ra-empty">No activity yet.</p>
        ) : items.map((act) => {
          const cfg = NOTIFICATION_ICONS[act.type] ?? { Icon: Bell, color: '#64748B', bg: '#F1F5F9' }
          const Icon = cfg.Icon
          return (
            <div key={act.id} className="ra-item">
              <div className="ra-item-avatar" style={{ background: cfg.bg, color: cfg.color }}>
                <Icon size={14} strokeWidth={2} />
              </div>
              <div className="ra-item-content">
                <div className="ra-item-title">{act.title}</div>
                {act.message && <div className="ra-item-desc">{act.message}</div>}
                <div className="ra-item-time">{timeAgo(act.created_at)}</div>
              </div>
              <ChevronRight size={14} className="ra-item-chevron" strokeWidth={2} />
            </div>
          )
        })}
      </div>
      <div className="ra-card-footer">
        <button className="ra-card-link" onClick={() => nav('/notifications')}>
          View all activity
          <ChevronRight size={14} strokeWidth={2} />
        </button>
      </div>
    </div>
  )
}
