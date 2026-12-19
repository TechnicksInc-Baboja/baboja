import { useState, useEffect, useCallback, useRef } from 'react'
import { ChartNoAxesCombined, RefreshCw } from 'lucide-react'
import { Link } from 'react-router-dom'
import { adminService } from '../../services/adminService'
import { cn } from '../../lib/utils'
import KpiCards from './KpiCards'
import Charts from './Charts'
import ActivityFeed from './ActivityFeed'
import OrderStatusBreakdown from '../Dashboard/OrderStatusBreakdown'
import MonthlyActivity from '../Dashboard/MonthlyActivity'
import LiveDemandMonitor from './components/LiveDemandMonitor'
import SellerTrustAnalytics from './components/SellerTrustAnalytics'
import './AdminGlobal.css'

export default function AdminDashboard() {
  const hasLoaded = useRef(false)
  const [data, setData] = useState<{
    kpis: Record<string, number | string>
    charts: Record<string, any[]>
    order_status_breakdown?: Record<string, number>
    monthly_activity?: { month: string; count: number }[]
    recent_activity: any[]
  } | null>(null)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const fetchData = useCallback(async () => {
    if (hasLoaded.current) setRefreshing(true)
    else setLoading(true)
    setError(null)
    try {
      const res: any = await adminService.dashboard()
      setData(res)
      hasLoaded.current = true
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to load admin dashboard')
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }, [])

  useEffect(() => { fetchData() }, [fetchData])

  if (loading) {
    return (
      <div className="ad-container">
        <div className="ad-header">
          <div className="ad-header-content">
            <div className="ad-eyebrow"><ChartNoAxesCombined size={15} /> MARKETPLACE OVERVIEW</div>
            <h1>Admin Dashboard</h1>
            <p>Loading marketplace overview…</p>
          </div>
        </div>
        <div className="ad-kpi-grid">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="ad-kpi-card">
              <div className="ad-skeleton" style={{ width: 40, height: 40, borderRadius: 10, marginBottom: 14 }} />
              <div className="ad-skeleton" style={{ width: '60%', height: 11, marginBottom: 8 }} />
              <div className="ad-skeleton" style={{ width: '45%', height: 26 }} />
            </div>
          ))}
        </div>
        <div className="ad-charts-grid">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className={cn('ad-chart-card', i === 4 && 'ad-chart-full')}>
              <div className="ad-skeleton" style={{ width: '50%', height: 15, marginBottom: 18 }} />
              <div className="ad-skeleton" style={{ width: '100%', height: 230 }} />
            </div>
          ))}
        </div>
        <div className="ad-skeleton" style={{ width: '100%', height: 200, marginBottom: 20 }} />
        <div className="ad-skeleton" style={{ width: '100%', height: 300 }} />
      </div>
    )
  }

  if (error && !data) {
    return (
      <div className="ad-container">
        <div className="ad-error-state">
          <div className="ad-error-icon">!</div>
          <p className="ad-error-text">{error}</p>
          <button className="ad-retry-btn" onClick={fetchData}>
            <RefreshCw size={14} /> Retry
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="ad-container">
      <div className="ad-header">
        <div className="ad-header-top">
          <div className="ad-header-content">
            <div className="ad-eyebrow"><ChartNoAxesCombined size={15} /> MARKETPLACE OVERVIEW</div>
            <h1>Admin Dashboard</h1>
            <p>
              <strong>{data?.kpis?.active_buyers ?? 0}</strong> buyers
              &middot; <strong>{data?.kpis?.active_sellers ?? 0}</strong> sellers
              &middot; <strong>{data?.kpis?.active_demands ?? 0}</strong> active demands
            </p>
          </div>
          <div className="ad-header-actions">
            <Link to="/admin/revenue" className="ad-revenue-link">Revenue report</Link>
            <button type="button" className="ad-refresh-btn" onClick={fetchData} disabled={refreshing}>
              <RefreshCw size={15} className={refreshing ? 'ad-spin' : ''} />
              {refreshing ? 'Refreshing…' : 'Refresh'}
            </button>
          </div>
        </div>
      </div>

      {error && (
        <div className="ad-message-error" role="alert">
          <span>{error}</span>
          <button type="button" onClick={fetchData}>Retry</button>
        </div>
      )}
      <KpiCards data={data?.kpis} />
      <Charts data={data?.charts} />
      <div className="ad-charts-grid">
        <div className="ad-chart-card">
          <OrderStatusBreakdown breakdown={data?.order_status_breakdown} />
        </div>
        <div className="ad-chart-card">
          <MonthlyActivity data={data?.monthly_activity} />
        </div>
      </div>
      <ActivityFeed items={data?.recent_activity ?? []} />

      <div style={{ marginTop: 28, display: 'flex', flexDirection: 'column', gap: 20 }}>
        <LiveDemandMonitor />
        <SellerTrustAnalytics />
      </div>
    </div>
  )
}
