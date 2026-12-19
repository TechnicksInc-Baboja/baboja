import { useMemo } from 'react'
import { motion } from 'framer-motion'
import { UserPlus, Store, ShieldCheck, Lock, Scale } from 'lucide-react'

interface ActivityIcon {
  icon: any
  gradient: string
}

const ACTIVITY_ICONS: Record<string, ActivityIcon> = {
  new_buyer:      { icon: UserPlus,     gradient: 'linear-gradient(135deg, #3B82F6, #2563EB)' },
  new_seller:     { icon: Store,        gradient: 'linear-gradient(135deg, #6366F1, #4F46E5)' },
  escrow_created:  { icon: ShieldCheck, gradient: 'linear-gradient(135deg, #10B981, #059669)' },
  escrow_released: { icon: ShieldCheck, gradient: 'linear-gradient(135deg, #06B6D4, #0891B2)' },
  wallet_locked:  { icon: Lock,         gradient: 'linear-gradient(135deg, #F59E0B, #D97706)' },
  dispute_opened: { icon: Scale,        gradient: 'linear-gradient(135deg, #F43F5E, #E11D48)' },
}

function formatTimestamp(ts: string) {
  const d = new Date(ts)
  const now = Date.now()
  const diff = now - d.getTime()
  const mins = Math.floor(diff / 60000)
  if (mins < 1) return 'Just now'
  if (mins < 60) return `${mins}m ago`
  const hours = Math.floor(mins / 60)
  if (hours < 24) return `${hours}h ago`
  const days = Math.floor(hours / 24)
  if (days < 7) return `${days}d ago`
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
}

function buildDescription(item: any): string {
  switch (item.type) {
    case 'new_buyer':
      return `<strong>${item.user_name ?? 'Unknown'}</strong> registered as a buyer`
    case 'new_seller':
      return `<strong>${item.user_name ?? 'Unknown'}</strong> registered as a seller`
    case 'escrow_created':
      return `Escrow <strong>#${item.order_id}</strong> created for ₦${parseFloat(item.amount ?? 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}`
    case 'escrow_released':
      return `Escrow <strong>#${item.order_id}</strong> released - ₦${parseFloat(item.amount ?? 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}`
    case 'wallet_locked':
      return `Wallet locked for <strong>${item.user_email ?? 'Unknown'}</strong> - ₦${parseFloat(item.amount ?? 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}`
    case 'dispute_opened':
      return `Dispute <strong>#${item.dispute_id}</strong> opened - ${item.reason ?? ''}`
    default:
      return item.description ?? 'Unknown activity'
  }
}

export default function ActivityFeed({ items }: { items: any[] }) {
  const sorted = useMemo(() =>
    [...items].sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()),
    [items],
  )

  return (
    <motion.div
      className="ad-activity-card"
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, delay: 0.9 }}
    >
      <h3 className="ad-activity-heading">Recent Activity</h3>
      <div className="ad-activity-list">
        {sorted.length === 0 && (
          <div className="ad-activity-empty">No recent activity</div>
        )}
        {sorted.map((item, i) => {
          const cfg = (ACTIVITY_ICONS[item.type] ?? ACTIVITY_ICONS.new_buyer)!
          const Icon = cfg.icon
          return (
            <div key={`${item.type}-${i}`} className="ad-activity-item">
              <div className="ad-activity-dot" style={{ background: cfg.gradient }}>
                <Icon size={12} strokeWidth={2.5} color="#fff" />
              </div>
              <div className="ad-activity-body">
                <p className="ad-activity-desc" dangerouslySetInnerHTML={{ __html: buildDescription(item) }} />
                <p className="ad-activity-time">{formatTimestamp(item.timestamp)}</p>
              </div>
            </div>
          )
        })}
      </div>
    </motion.div>
  )
}
