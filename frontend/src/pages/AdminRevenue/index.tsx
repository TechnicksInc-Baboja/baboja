import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Banknote,
  ChartNoAxesCombined,
  CircleDollarSign,
  ContactRound,
  RefreshCw,
  Video,
} from 'lucide-react'
import {
  Bar,
  CartesianGrid,
  Cell,
  ComposedChart,
  Legend,
  Line,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'

import { adminService } from '../../services/adminService'
import './AdminRevenue.css'

type RevenueDatum = {
  key: string
  order_commissions?: string
  seller_contact_fees?: string
  buyer_contact_fees?: string
  reel_post_fees?: string
  reel_comment_fees?: string
  total?: string
}

type RevenueOverview = {
  kpis?: {
    revenue?: {
      current?: number | string
      change_pct?: number | null
    }
  }
}

const REVENUE_SOURCES = [
  { key: 'order_commissions', label: 'Order commissions', color: '#818cf8', icon: Banknote },
  { key: 'seller_contact_fees', label: 'Seller contact access', color: '#22c55e', icon: ContactRound },
  { key: 'buyer_contact_fees', label: 'Buyer contact access', color: '#38bdf8', icon: ContactRound },
  { key: 'reel_post_fees', label: 'Reel posting fees', color: '#f59e0b', icon: Video },
  { key: 'reel_comment_fees', label: 'Reel comment access', color: '#f472b6', icon: Video },
] as const

const PERIODS = [
  { key: 'daily', label: 'Daily' },
  { key: 'weekly', label: 'Weekly' },
  { key: 'monthly', label: 'Monthly' },
  { key: 'yearly', label: 'Yearly' },
]

function defaultDates(period: string) {
  const now = new Date()
  const to = now.toISOString().slice(0, 10)
  const from = new Date(
    period === 'daily' ? now.getTime() - 30 * 86400000
      : period === 'weekly' ? now.getTime() - 12 * 7 * 86400000
        : period === 'yearly' ? now.getTime() - 5 * 365 * 86400000
          : now.getTime() - 365 * 86400000,
  ).toISOString().slice(0, 10)
  return { from, to }
}

function numericValue(value: string | number | undefined) {
  if (value == null || value === '') return 0
  const parsed = Number(value ?? 0)
  if (!Number.isFinite(parsed)) {
    throw new Error('Revenue data contains an invalid amount.')
  }
  return parsed
}

function formatNaira(value: string | number | undefined) {
  return `₦${numericValue(value).toLocaleString('en-NG', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`
}

function RevenueTooltip({ active, payload, label }: any) {
  if (!active || !payload?.length) return null
  return (
    <div className="ar-tooltip">
      <strong>{label}</strong>
      {payload.map((entry: any) => (
        <div key={entry.dataKey} style={{ color: entry.color }}>
          {entry.name}: {formatNaira(entry.value)}
        </div>
      ))}
    </div>
  )
}

export default function AdminRevenue() {
  const initialDates = useMemo(() => defaultDates('monthly'), [])
  const [period, setPeriod] = useState('monthly')
  const [dateFrom, setDateFrom] = useState(initialDates.from)
  const [dateTo, setDateTo] = useState(initialDates.to)
  const [overview, setOverview] = useState<RevenueOverview | null>(null)
  const [chartData, setChartData] = useState<RevenueDatum[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const fetchRevenue = useCallback(async () => {
    if (!dateFrom || !dateTo || dateFrom > dateTo) return

    setLoading(true)
    setError(null)
    const params = { period, from: dateFrom, to: dateTo }
    try {
      const [overviewResponse, revenueResponse] = await Promise.all([
        adminService.analyticsOverview(params),
        adminService.analyticsRevenue(params),
      ])
      const nextOverview = overviewResponse as RevenueOverview
      const nextRows = (revenueResponse as { data?: unknown }).data
      const totalValue = nextOverview.kpis?.revenue?.current

      if (totalValue == null) {
        throw new Error('Total revenue data is unavailable.')
      }
      if (!Array.isArray(nextRows)) {
        throw new Error('Revenue breakdown data is unavailable.')
      }

      const rows = nextRows as RevenueDatum[]
      const summaryTotal = numericValue(totalValue)
      const breakdownTotal = rows.reduce((total, row) => {
        for (const source of REVENUE_SOURCES) {
          if (row[source.key] == null) {
            throw new Error(`Revenue data is missing ${source.label.toLowerCase()}.`)
          }
          numericValue(row[source.key])
        }
        if (row.total == null) {
          throw new Error('Revenue data is missing the period total.')
        }
        numericValue(row.total)
        return total + REVENUE_SOURCES.reduce(
          (subtotal, source) => subtotal + numericValue(row[source.key]),
          0,
        )
      }, 0)

      if (Math.abs(summaryTotal - breakdownTotal) > 0.01) {
        throw new Error('Revenue total does not match the source breakdown. Refresh and try again.')
      }

      setOverview(nextOverview)
      setChartData(rows)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to load platform revenue')
    } finally {
      setLoading(false)
    }
  }, [dateFrom, dateTo, period])

  useEffect(() => {
    fetchRevenue()
  }, [fetchRevenue])

  const handlePeriodChange = (nextPeriod: string) => {
    setPeriod(nextPeriod)
    const nextDates = defaultDates(nextPeriod)
    setDateFrom(nextDates.from)
    setDateTo(nextDates.to)
  }

  const sourceTotals = useMemo(
    () => REVENUE_SOURCES.map((source) => ({
      ...source,
      value: chartData.reduce(
        (sum, row) => sum + numericValue(row[source.key]),
        0,
      ),
    })),
    [chartData],
  )
  const totalRevenue = numericValue(overview?.kpis?.revenue?.current)
  const revenueChange = overview?.kpis?.revenue?.change_pct
  const hasRevenue = sourceTotals.some((source) => source.value > 0)
  const invalidDateRange = Boolean(dateFrom && dateTo && dateFrom > dateTo)

  return (
    <div className="ar-container">
      <header className="ar-header">
        <div>
          <div className="ar-eyebrow"><ChartNoAxesCombined size={15} /> FINANCIAL OVERVIEW</div>
          <h1>Platform Revenue</h1>
          <p>Track earned marketplace fees and see how each source contributes over time.</p>
        </div>
        <button className="ar-refresh" onClick={fetchRevenue} disabled={loading}>
          <RefreshCw size={15} className={loading ? 'ar-spin' : ''} />
          {loading ? 'Loading…' : 'Refresh'}
        </button>
        <div className="ar-filters">
          <div className="ar-periods" aria-label="Revenue period">
            {PERIODS.map((item) => (
              <button
                key={item.key}
                type="button"
                aria-pressed={period === item.key}
                className={period === item.key ? 'ar-period ar-period--active' : 'ar-period'}
                onClick={() => handlePeriodChange(item.key)}
              >
                {item.label}
              </button>
            ))}
          </div>
          <label className="ar-date">
            <span>From</span>
            <input
              type="date"
              value={dateFrom}
              onChange={(event) => setDateFrom(event.target.value)}
              aria-label="Revenue start date"
            />
          </label>
          <label className="ar-date">
            <span>To</span>
            <input
              type="date"
              value={dateTo}
              onChange={(event) => setDateTo(event.target.value)}
              aria-label="Revenue end date"
            />
          </label>
        </div>
      </header>

      <p className="ar-definition">
        Revenue counts completed order commissions, contact-access fees, and Reel fees.
        Escrow ledger mirrors, wallet deposits, admin credits, and subscription plan prices
        without recorded payments are excluded.
      </p>

      {invalidDateRange ? (
        <div className="ar-message ar-message--error" role="alert">
          The start date must be on or before the end date.
        </div>
      ) : null}
      {error ? (
        <div className="ar-message ar-message--error" role="alert">
          <span>{error}</span>
          <button type="button" onClick={fetchRevenue}>Retry</button>
        </div>
      ) : null}

      {!error && loading ? (
        <div className="ar-loading" aria-live="polite">Loading revenue data…</div>
      ) : null}

      {!error && !loading ? (
        <>
          <section className="ar-kpis" aria-label="Revenue key performance indicators">
            <article className="ar-kpi ar-kpi--total">
              <span className="ar-kpi-icon"><CircleDollarSign size={19} /></span>
              <span className="ar-kpi-label">Total platform revenue</span>
              <strong>{formatNaira(totalRevenue)}</strong>
              <span className={`ar-change${(revenueChange ?? 0) < 0 ? ' ar-change--down' : ''}`}>
                {revenueChange == null
                  ? 'No previous-period comparison'
                  : `${revenueChange > 0 ? '+' : ''}${revenueChange.toFixed(1)}% vs previous period`}
              </span>
            </article>
            {sourceTotals.map((source) => {
              const Icon = source.icon
              return (
                <article className="ar-kpi" key={source.key}>
                  <span className="ar-kpi-icon" style={{ color: source.color }}>
                    <Icon size={18} />
                  </span>
                  <span className="ar-kpi-label">{source.label}</span>
                  <strong>{formatNaira(source.value)}</strong>
                </article>
              )
            })}
          </section>

          <section className="ar-chart-grid">
            <article className="ar-panel ar-panel--wide">
              <div className="ar-panel-heading">
                <div>
                  <h2>Revenue over time</h2>
                  <p>Completed income by source for each selected period.</p>
                </div>
                <span className="ar-panel-icon"><ChartNoAxesCombined size={17} /></span>
              </div>
              {hasRevenue ? (
                <ResponsiveContainer width="100%" height={310}>
                  <ComposedChart data={chartData} margin={{ top: 8, right: 12, left: 4, bottom: 4 }}>
                    <CartesianGrid stroke="#e8edf4" strokeDasharray="4 4" vertical={false} />
                    <XAxis dataKey="key" tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                    <YAxis
                      tick={{ fontSize: 11, fill: '#64748b' }}
                      axisLine={false}
                      tickLine={false}
                      tickFormatter={(value: number) => `₦${value.toLocaleString('en-NG')}`}
                    />
                    <Tooltip content={<RevenueTooltip />} />
                    <Legend />
                    {sourceTotals.map((source) => (
                      <Bar
                        key={source.key}
                        dataKey={source.key}
                        name={source.label}
                        stackId="revenue"
                        fill={source.color}
                        maxBarSize={34}
                      />
                    ))}
                    <Line
                      type="monotone"
                      dataKey="total"
                      name="Total"
                      stroke="#0f172a"
                      strokeWidth={2}
                      dot={false}
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              ) : (
                <div className="ar-empty">No earned revenue was recorded for this date range.</div>
              )}
            </article>

            <article className="ar-panel">
              <div className="ar-panel-heading">
                <div>
                  <h2>Revenue by source</h2>
                  <p>Share of total earned fees.</p>
                </div>
              </div>
              {hasRevenue ? (
                <ResponsiveContainer width="100%" height={310}>
                  <PieChart>
                    <Pie
                      data={sourceTotals.filter((source) => source.value > 0)}
                      dataKey="value"
                      nameKey="label"
                      innerRadius={66}
                      outerRadius={104}
                      paddingAngle={3}
                    >
                      {sourceTotals.filter((source) => source.value > 0).map((source) => (
                        <Cell key={source.key} fill={source.color} />
                      ))}
                    </Pie>
                    <Tooltip
                      formatter={(value) => formatNaira(
                        typeof value === 'number' || typeof value === 'string' ? value : 0,
                      )}
                    />
                    <Legend />
                  </PieChart>
                </ResponsiveContainer>
              ) : (
                <div className="ar-empty">No source breakdown is available yet.</div>
              )}
            </article>
          </section>

          <section className="ar-panel ar-breakdown" aria-labelledby="ar-breakdown-title">
            <div className="ar-panel-heading">
              <div>
                <h2 id="ar-breakdown-title">Revenue breakdown</h2>
                <p>Source totals for the selected date range.</p>
              </div>
            </div>
            <div className="ar-source-list">
              {sourceTotals.map((source) => (
                <div className="ar-source-row" key={source.key}>
                  <span className="ar-source-dot" style={{ backgroundColor: source.color }} />
                  <span>{source.label}</span>
                  <strong>{formatNaira(source.value)}</strong>
                </div>
              ))}
              <div className="ar-source-row ar-source-row--total">
                <span className="ar-source-dot" />
                <span>Total platform revenue</span>
                <strong>{formatNaira(totalRevenue)}</strong>
              </div>
            </div>
          </section>
        </>
      ) : null}
    </div>
  )
}
