import { useState, useEffect } from 'react'
import { Briefcase, TrendingUp, Gem, Handshake } from 'lucide-react'
import { orderService, offersService, buyerRequestService } from '../../services'
import { useApp } from '../../context/AppContext'

export default function StatsRow() {
  const { user } = useApp()
  const [stats, setStats] = useState(null)

  useEffect(() => {
    if (!user) return undefined
    let cancelled = false
    ;(async () => {
      try {
        const [reqsRes, offersRes, ordersRes] = await Promise.all([
          buyerRequestService.list({ buyer: 'me', page_size: 1 }),
          offersService.list({ page_size: 1 }),
          orderService.list({ page_size: 1 }),
        ])
        if (cancelled) return
        const reqCount = reqsRes.count ?? (Array.isArray(reqsRes) ? reqsRes.length : 0)
        const offerCount = offersRes.count ?? (Array.isArray(offersRes) ? offersRes.length : 0)
        const orderCount = ordersRes.count ?? (Array.isArray(ordersRes) ? ordersRes.length : 0)
        setStats([
          { label: 'Active Requests', value: String(reqCount), Icon: Briefcase, iconColor: '#FF6B35', iconBg: '#FFF0EB' },
          { label: 'Total Bids',      value: String(offerCount), Icon: TrendingUp, iconColor: '#10b981', iconBg: '#ECFDF5' },
          { label: 'Offers Received', value: String(offerCount), Icon: Gem,        iconColor: '#6366f1', iconBg: '#EEF2FF' },
          { label: 'Orders',          value: String(orderCount), Icon: Handshake,  iconColor: '#f59e0b', iconBg: '#FFFBEB' },
        ])
      } catch {
        /* leave placeholders — never invent numbers */
      }
    })()
    return () => { cancelled = true }
  }, [user])

  // No demo fallback: unknown figures render as "—", never invented numbers.
  const items = stats ?? [
    { label: 'Active Requests', value: '—', Icon: Briefcase, iconColor: '#FF6B35', iconBg: '#FFF0EB' },
    { label: 'Total Bids',      value: '—', Icon: TrendingUp, iconColor: '#10b981', iconBg: '#ECFDF5' },
    { label: 'Offers Received', value: '—', Icon: Gem,        iconColor: '#6366f1', iconBg: '#EEF2FF' },
    { label: 'Orders',          value: '—', Icon: Handshake,  iconColor: '#f59e0b', iconBg: '#FFFBEB' },
  ]

  return (
    <div className="stats-row">
      {items.map(({ label, value, Icon, iconColor, iconBg, trend }) => (
        <div key={label} className="stat-card">
          <div className="stat-card-body">
            <p className="stat-card-label">{label}</p>
            <div className="stat-card-value-row">
              <span className="stat-card-value">{value}</span>
              {trend && <span className="stat-card-trend">↑ {trend}</span>}
            </div>
          </div>
          <div className="stat-card-icon-wrap" style={{ background: iconBg }}>
            <Icon size={22} color={iconColor} strokeWidth={1.8} />
          </div>
        </div>
      ))}
    </div>
  )
}
