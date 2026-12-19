import { useState, useEffect, useCallback, useMemo } from 'react'
import { RefreshCw } from 'lucide-react'
import { adminService } from '../../services/adminService'
import AnalyticsHeader from './AnalyticsHeader'
import KpiCards from './KpiCards'
import ChartViews from './ChartView'
import ChartDrillDown from './ChartDrillDown'
import ExportModal from './ExportModal'
import './AdminAnalytics.css'

function defaultDates(period: string) {
  const now = new Date()
  const to = now.toISOString().slice(0, 10)
  const from = new Date(
    period === 'daily' ? now.getTime() - 30 * 86400000
    : period === 'weekly' ? now.getTime() - 12 * 7 * 86400000
    : period === 'yearly' ? now.getTime() - 5 * 365 * 86400000
    : now.getTime() - 365 * 86400000
  ).toISOString().slice(0, 10)
  return { dateFrom: from, dateTo: to }
}

export default function AdminAnalytics() {
  const [period, setPeriod] = useState('monthly')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  const [overview, setOverview] = useState<any>(null)
  const [chartData, setChartData] = useState<Record<string, any[]>>({})
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [drillDown, setDrillDown] = useState<{ metric: string; key: string } | null>(null)
  const [showExport, setShowExport] = useState(false)
  const invalidDateRange = Boolean(dateFrom && dateTo && dateFrom > dateTo)

  const dates = useMemo(() => defaultDates(period), [period])
  useEffect(() => {
    setDateFrom(dates.dateFrom)
    setDateTo(dates.dateTo)
  }, [dates.dateFrom, dates.dateTo])

  const fetchAll = useCallback(async () => {
    if (!dateFrom || !dateTo || dateFrom > dateTo) return

    setLoading(true)
    setError(null)
    const params = { period, from: dateFrom, to: dateTo }

    try {
      const [ov, demands, offers, escrows, wallets, users, revenue, conv] = await Promise.all([
        adminService.analyticsOverview(params),
        adminService.analyticsDemands(params),
        adminService.analyticsOffers(params),
        adminService.analyticsEscrows(params),
        adminService.analyticsWallets(params),
        adminService.analyticsUsers(params),
        adminService.analyticsRevenue(params),
        adminService.analyticsConversion(params),
      ])
      setOverview(ov)
      setChartData({
        demands: (demands as any).data ?? [],
        offers: (offers as any).data ?? [],
        escrows: (escrows as any).data ?? [],
        wallets: (wallets as any).data ?? [],
        users: (users as any).data ?? [],
        revenue: (revenue as any).data ?? [],
        conversion: (conv as any).data ?? [],
      })
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to load analytics')
    } finally {
      setLoading(false)
    }
  }, [period, dateFrom, dateTo])

  useEffect(() => {
    if (dateFrom && dateTo) fetchAll()
  }, [dateFrom, dateTo, fetchAll])

  const handlePeriodChange = (p: string) => {
    const nextDates = defaultDates(p)
    setError(null)
    setPeriod(p)
    setDateFrom(nextDates.dateFrom)
    setDateTo(nextDates.dateTo)
  }

  const handleDrillDown = (metric: string, key: string) => {
    setDrillDown({ metric, key })
  }

  if (error) {
    return (
      <div className="aa-container">
        <div className="aa-error-state">
          <div className="aa-error-icon">!</div>
          <p className="aa-error-text">{error}</p>
          <button className="aa-retry-btn" onClick={fetchAll}>
            <RefreshCw size={14} /> Retry
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="aa-container">
      <AnalyticsHeader
        period={period}
        onPeriodChange={handlePeriodChange}
        dateFrom={dateFrom}
        dateTo={dateTo}
        onFromChange={(value) => { setError(null); setDateFrom(value) }}
        onToChange={(value) => { setError(null); setDateTo(value) }}
        onExport={() => setShowExport(true)}
        loading={loading}
        onRefresh={fetchAll}
        dateRangeValid={!invalidDateRange}
      />
      {invalidDateRange && (
        <div className="aa-date-error" role="alert">
          The start date must be on or before the end date.
        </div>
      )}
      <p className="aa-definition">
        Platform revenue follows the Revenue report: completed order commissions, recorded
        contact-access fees, and Reel fees. Escrow ledger mirrors, wallet deposits, admin
        credits, and subscription prices without recorded payments are excluded.
      </p>

      {loading && (
        <>
          <div className="aa-kpi-grid">
            {Array.from({ length: 7 }).map((_, i) => (
              <div key={i} className="aa-kpi-card" style={{ padding: 0 }}>
                <div className="aa-kpi-indicator">
                  <div className="aa-skeleton" style={{ width: 4, height: '100%', borderRadius: 0 }} />
                </div>
                <div style={{ flex: 1, display: 'flex', alignItems: 'stretch', padding: '14px 16px' }}>
                  <div className="aa-skeleton" style={{ width: 20, height: 20, borderRadius: 6, marginRight: 12, flexShrink: 0 }} />
                  <div style={{ flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 5 }}>
                    <div className="aa-skeleton" style={{ width: '45%', height: 9 }} />
                    <div className="aa-skeleton" style={{ width: '60%', height: 20 }} />
                  </div>
                </div>
              </div>
            ))}
          </div>
          <div className="aa-charts-grid">
            {Array.from({ length: 7 }).map((_, i) => (
              <div key={i} className={`aa-chart-card${i === 6 ? ' aa-chart-full' : ''}`}>
                <div className="aa-skeleton" style={{ width: '45%', height: 13, marginBottom: 14 }} />
                <div className="aa-skeleton" style={{ width: '100%', height: 220 }} />
              </div>
            ))}
          </div>
        </>
      )}

      {!invalidDateRange && !loading && overview && (
        <>
          <KpiCards data={overview} />
          <ChartViews data={chartData} onDrillDown={handleDrillDown} />
        </>
      )}

      {!invalidDateRange && !loading && !overview && (
        <div className="aa-empty-state">No analytics data available. Adjust the date range and try again.</div>
      )}

      {drillDown && (
        <ChartDrillDown
          metric={drillDown.metric}
          periodKey={drillDown.key}
          onClose={() => setDrillDown(null)}
        />
      )}

      {showExport && (
        <ExportModal
          period={period}
          dateFrom={dateFrom}
          dateTo={dateTo}
          onClose={() => setShowExport(false)}
        />
      )}
    </div>
  )
}
