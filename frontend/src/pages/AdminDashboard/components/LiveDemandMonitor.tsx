import { useState, useEffect, useRef } from 'react'
import { motion } from 'framer-motion'
import { RefreshCw, FileText, AlertTriangle, Activity } from 'lucide-react'
import { adminService } from '../../../services/adminService'
import { adminMatchingService } from '../../../services/adminMatchingService'

interface DemandItem {
  id: number
  title: string
  status: string
  buyer_name?: string
  category_name?: string
  offer_count?: number
  created_at: string
}

const STATUS_BADGES: Record<string, { label: string; bg: string; color: string }> = {
  draft: { label: 'Draft', bg: '#F1F3F5', color: '#495057' },
  open: { label: 'Open', bg: '#FFF0EB', color: '#FF6B35' },
  matching: { label: 'Matching', bg: '#EEF2FF', color: '#6366f1' },
  matched: { label: 'Matched', bg: '#ECFDF5', color: '#10b981' },
  in_negotiation: { label: 'Negotiating', bg: '#FFFBEB', color: '#F59E0B' },
  fulfilled: { label: 'Fulfilled', bg: '#F0FDF4', color: '#16A34A' },
  cancelled: { label: 'Cancelled', bg: '#FEF2F2', color: '#DC2626' },
}

function timeAgo(dateStr: string) {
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

export default function LiveDemandMonitor() {
  const [demands, setDemands] = useState<DemandItem[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [globalStatus, setGlobalStatus] = useState<any>(null)
  const intervalRef = useRef<ReturnType<typeof setInterval> | undefined>(undefined)

  const fetchData = async () => {
    try {
      const [demandsRes, statusRes] = await Promise.allSettled([
        adminService.demands({ page_size: 20 }),
        adminMatchingService.getGlobalStatus(),
      ])
      if (demandsRes.status === 'fulfilled') {
        const d: any = demandsRes.value
        setDemands(d.results ?? d ?? [])
      }
      if (statusRes.status === 'fulfilled') {
        setGlobalStatus(statusRes.value)
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to load')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    fetchData()
    intervalRef.current = setInterval(() => {
      if (document.visibilityState === 'visible') fetchData()
    }, 15000)
    return () => { if (intervalRef.current) clearInterval(intervalRef.current) }
  }, [])

  const activeDemands = demands.filter((d) => ['open', 'matching', 'matched', 'in_negotiation'].includes(d.status))

  return (
    <div className="ad-chart-card ad-chart-full">
      <div className="ad-chart-title" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Activity size={16} color="#6366f1" />
          Live Demand Monitor
        </span>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          {globalStatus && (
            <span style={{ fontSize: 12, color: '#6B7280' }}>
              {globalStatus.active_demands ?? activeDemands.length} active
              &middot; {globalStatus.sellers_scored_today ?? 0} scored today
            </span>
          )}
          <button
            className="ad-retry-btn"
            onClick={fetchData}
            disabled={loading}
            style={{ padding: '4px 10px', fontSize: 12 }}
          >
            <RefreshCw size={12} className={loading ? 'ad-shimmer' : ''} />
            Auto
          </button>
        </div>
      </div>

      {error && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '12px 0', color: '#DC2626', fontSize: 13 }}>
          <AlertTriangle size={14} />
          <span>{error}</span>
        </div>
      )}

      <div style={{ maxHeight: 400, overflowY: 'auto' }}>
        {loading && demands.length === 0 ? (
          <div style={{ padding: 24, textAlign: 'center', color: '#9CA3AF', fontSize: 13 }}>Loading demands…</div>
        ) : activeDemands.length === 0 ? (
          <div style={{ padding: 24, textAlign: 'center', color: '#9CA3AF', fontSize: 13 }}>
            <FileText size={24} strokeWidth={1.5} style={{ margin: '0 auto 8px', display: 'block', opacity: 0.4 }} />
            No active demands
          </div>
        ) : (
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
            <thead>
              <tr style={{ borderBottom: '1px solid #E5E7EB' }}>
                <th style={{ textAlign: 'left', padding: '8px 10px', fontWeight: 600, color: '#6B7280', fontSize: 11, textTransform: 'uppercase' }}>Demand</th>
                <th style={{ textAlign: 'left', padding: '8px 10px', fontWeight: 600, color: '#6B7280', fontSize: 11, textTransform: 'uppercase' }}>Status</th>
                <th style={{ textAlign: 'left', padding: '8px 10px', fontWeight: 600, color: '#6B7280', fontSize: 11, textTransform: 'uppercase' }}>Buyer</th>
                <th style={{ textAlign: 'center', padding: '8px 10px', fontWeight: 600, color: '#6B7280', fontSize: 11, textTransform: 'uppercase' }}>Offers</th>
                <th style={{ textAlign: 'right', padding: '8px 10px', fontWeight: 600, color: '#6B7280', fontSize: 11, textTransform: 'uppercase' }}>Created</th>
              </tr>
            </thead>
            <tbody>
              {activeDemands.map((d, i) => {
                const badge = STATUS_BADGES[d.status] ?? { label: d.status, bg: '#F1F3F5', color: '#6B7280' }
                return (
                  <motion.tr
                    key={d.id}
                    initial={{ opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.2, delay: i * 0.02 }}
                    style={{ borderBottom: '1px solid #F3F4F6' }}
                  >
                    <td style={{ padding: '10px 10px', fontWeight: 500, color: '#111827' }}>{d.title}</td>
                    <td style={{ padding: '10px 10px' }}>
                      <span style={{
                        display: 'inline-block',
                        padding: '2px 8px',
                        borderRadius: 6,
                        fontSize: 11,
                        fontWeight: 600,
                        background: badge.bg,
                        color: badge.color,
                      }}>
                        {badge.label}
                      </span>
                    </td>
                    <td style={{ padding: '10px 10px', color: '#6B7280' }}>{d.buyer_name ?? '—'}</td>
                    <td style={{ padding: '10px 10px', textAlign: 'center', color: '#6B7280' }}>{d.offer_count ?? 0}</td>
                    <td style={{ padding: '10px 10px', textAlign: 'right', color: '#9CA3AF', fontSize: 12 }}>{timeAgo(d.created_at)}</td>
                  </motion.tr>
                )
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  )
}
