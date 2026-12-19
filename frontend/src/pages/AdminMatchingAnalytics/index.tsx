import { useState, useEffect, useCallback } from 'react'
import { RefreshCw, TrendingUp, CheckCircle, Target, DollarSign, ShoppingCart, Repeat, Activity } from 'lucide-react'
import { adminMatchingService } from '../../services/adminMatchingService'
import './AdminMatchingAnalytics.css'

interface Funnel {
  matching_started: number
  reached_negotiating: number
  reached_offer_accepted: number
  reached_completed: number
  matching_to_negotiating_pct: number
  negotiating_to_accepted_pct: number
  accepted_to_completed_pct: number
}

interface SuccessRate {
  rate: number
  total: number
  succeeded: number
  failed: number
  pending: number
}

interface OfferConversion {
  rate: number
  total: number
  accepted: number
  rejected: number
  pending: number
}

interface AvgTime {
  avg_hours: number
  min_hours: number
  max_hours: number
  sample_size: number
}

interface SellerResponseRate {
  rate: number
  notified: number
  responded: number
}

interface TrustBucket {
  bucket: string
  count: number
  successful: number
  success_rate: number
}

interface TrustCorrelation {
  buckets: TrustBucket[]
  pearson_r: number
  sample_size: number
}

interface OrderCompletionRate {
  rate: number
  total_demands: number
  completed_orders: number
}

interface TotalOrderValue {
  total: number
  average: number
  order_count: number
}

interface BuyerEngagement {
  rate: number
  total_buyers: number
  matching_buyers: number
}

interface BuyerRepeat {
  rate: number
  total: number
  repeat: number
}

interface AnalyticsData {
  period: string
  computed_at: string
  funnel: Funnel
  success_rate: SuccessRate
  offer_conversion: OfferConversion
  avg_time_to_offer: AvgTime
  seller_response_rate: SellerResponseRate
  trust_correlation: TrustCorrelation
  order_completion_rate: OrderCompletionRate
  total_order_value: TotalOrderValue
  avg_time_to_completion: AvgTime
  buyer_engagement_rate: BuyerEngagement
  buyer_repeat_rate: BuyerRepeat
  active_buyers: number
}

const PERIODS = [
  { label: '7d', value: '7' },
  { label: '30d', value: '30' },
  { label: '90d', value: '90' },
  { label: 'All', value: 'all' },
]

function pct(value: number): string {
  return `${Math.round(value)}%`
}

function formatCurrency(value: number): string {
  return new Intl.NumberFormat('en-NG', { style: 'currency', currency: 'NGN' }).format(value)
}

export default function AdminMatchingAnalytics() {
  const [period, setPeriod] = useState('30')
  const [data, setData] = useState<AnalyticsData | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const fetchAnalytics = useCallback(async (p: string) => {
    setLoading(true)
    setError(null)
    try {
      const res = await adminMatchingService.getAnalytics(Number(p))
      setData(res as AnalyticsData)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to load analytics')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { fetchAnalytics(period) }, [period, fetchAnalytics])

  const cols = [
    { label: 'Match Success', icon: CheckCircle, value: data ? pct(data.success_rate.rate) : '—', sub: `${data?.success_rate.succeeded ?? '?'} / ${data?.success_rate.total ?? '?'}` },
    { label: 'Offer Conversion', icon: TrendingUp, value: data ? pct(data.offer_conversion.rate) : '—', sub: `${data?.offer_conversion.accepted ?? '?'} accepted` },
    { label: 'Order Completion', icon: Target, value: data ? pct(data.order_completion_rate.rate) : '—', sub: `${data?.order_completion_rate.completed_orders ?? '?'} completed` },
    { label: 'Total Value', icon: DollarSign, value: data ? formatCurrency(data.total_order_value.total) : '—', sub: `${data?.total_order_value.order_count ?? '?'} orders` },
    { label: 'Buyer Engagement', icon: ShoppingCart, value: data ? pct(data.buyer_engagement_rate.rate) : '—', sub: `${data?.buyer_engagement_rate.matching_buyers ?? '?'} / ${data?.buyer_engagement_rate.total_buyers ?? '?'}` },
    { label: 'Buyer Repeat', icon: Repeat, value: data ? pct(data.buyer_repeat_rate.rate) : '—', sub: `${data?.buyer_repeat_rate.repeat ?? '?'} repeated` },
    { label: 'Active Buyers', icon: Activity, value: data ? String(data.active_buyers) : '—', sub: 'distinct buyers' },
  ]

  if (loading) {
    return <div className="ama-container"><div className="ama-loading">Loading analytics…</div></div>
  }

  return (
    <div className="ama-container">
      {/* Header */}
      <div className="ama-header">
        <div>
          <h1>Matching Analytics</h1>
          <p>Operational KPIs &amp; business impact of the matching engine</p>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          {data?.computed_at && (
            <span style={{ fontSize: 12, color: '#94a3b8' }}>
              Updated {new Date(data.computed_at).toLocaleTimeString()}
            </span>
          )}
          <div className="ama-period-selector">
            {PERIODS.map(p => (
              <button
                key={p.value}
                className={`ama-period-btn${period === p.value ? ' ama-period-btn--active' : ''}`}
                onClick={() => setPeriod(p.value)}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {error && <div className="ama-alert ama-alert--error">{error}</div>}
      {!data && !error && <div className="ama-empty">No analytics data available.</div>}
      {!data && <div style={{ marginTop: 16, textAlign: 'center' }}>
        <button className="ame-btn ame-btn-primary" onClick={() => fetchAnalytics(period)}>
          <RefreshCw size={14} strokeWidth={2} /> Retry
        </button>
      </div>}
      {!data && <div style={{ marginTop: 24 }}> </div>}

      {data && (
        <>
          {/* Summary row */}
          <div className="ama-summary-row">
            {cols.map(c => (
              <div key={c.label} className="ama-summary-card">
                <div className="ama-summary-card-label">{c.label}</div>
                <div className="ama-summary-card-value">{c.value}</div>
                <div className="ama-summary-card-sub">{c.sub}</div>
              </div>
            ))}
          </div>

          {/* Funnel */}
          <FunnelCard funnel={data.funnel} />

          {/* Two-col row 1 */}
          <div className="ama-two-col">
            <SuccessRateCard data={data.success_rate} />
            <ConversionCard data={data.offer_conversion} />
          </div>

          {/* Two-col row 2 */}
          <div className="ama-two-col">
            <AvgTimeCard title="Avg Time to First Offer" data={data.avg_time_to_offer} suffix="hours" />
            <AvgTimeCard title="Avg Time to Completion" data={data.avg_time_to_completion} suffix="hours" />
          </div>

          {/* Two-col row 3 */}
          <div className="ama-two-col">
            <ResponseRateCard data={data.seller_response_rate} />
            <TrustCorrelationCard data={data.trust_correlation} />
          </div>

          {/* Buyer metrics */}
          <div className="ama-two-col">
            <BuyerEngagementCard data={data.buyer_engagement_rate} />
            <BuyerRepeatCard data={data.buyer_repeat_rate} activeBuyers={data.active_buyers} />
          </div>
        </>
      )}
    </div>
  )
}

/* ── Sub-components ─────────────────────────────────────────────────── */

function FunnelCard({ funnel }: { funnel: Funnel }) {
  const steps = [
    { label: 'Matching Started', value: funnel.matching_started, pct: 100 },
    { label: 'Negotiating', value: funnel.reached_negotiating, pct: funnel.matching_to_negotiating_pct },
    { label: 'Offer Accepted', value: funnel.reached_offer_accepted, pct: funnel.negotiating_to_accepted_pct },
    { label: 'Completed', value: funnel.reached_completed, pct: funnel.accepted_to_completed_pct },
  ]
  const maxVal = funnel.matching_started || 1

  return (
    <div className="ama-funnel-card">
      <h3 className="ama-funnel-title">Matching Funnel</h3>
      <div className="ama-funnel-steps">
        {steps.map((s, i) => (
          <div key={s.label} className="ama-funnel-step">
            <div className="ama-funnel-step-value">{s.value}</div>
            <div className="ama-funnel-step-label">{s.label}</div>
            {i > 0 && s.pct > 0 && <div className="ama-funnel-step-pct">{pct(s.pct)} conversion</div>}
          </div>
        ))}
      </div>
      <div className="ama-funnel-bar-container">
        {steps.map((s, i) => (
          <div key={s.label} className="ama-funnel-bar-row">
            <span className="ama-funnel-bar-label">{s.label}</span>
            <div className="ama-funnel-bar-track">
              <div
                className="ama-funnel-bar-fill"
                style={{
                  width: `${(s.value / maxVal) * 100}%`,
                  background: ['#6366f1', '#8b5cf6', '#a855f7', '#c084fc'][i],
                }}
              />
            </div>
            <span className="ama-funnel-bar-pct">{s.value}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

function SuccessRateCard({ data }: { data: SuccessRate }) {
  const succeededPct = data.total > 0 ? (data.succeeded / data.total) * 100 : 0
  const failedPct = data.total > 0 ? (data.failed / data.total) * 100 : 0
  const pendingPct = data.total > 0 ? (data.pending / data.total) * 100 : 0

  return (
    <div className="ama-card">
      <h3 className="ama-card-title">Match Success Rate</h3>
      <div className="ama-big-number">{pct(data.rate)}</div>
      <div className="ama-big-sub">{data.succeeded} succeeded · {data.failed} failed · {data.pending} pending</div>
      <div className="ama-conversion-breakdown" style={{ marginTop: 16 }}>
        <span className="ama-conversion-chip">
          <span className="ama-conversion-chip-dot" style={{ background: '#10b981' }} />
          Succeeded {pct(succeededPct)}
        </span>
        <span className="ama-conversion-chip">
          <span className="ama-conversion-chip-dot" style={{ background: '#ef4444' }} />
          Failed {pct(failedPct)}
        </span>
        <span className="ama-conversion-chip">
          <span className="ama-conversion-chip-dot" style={{ background: '#f59e0b' }} />
          Pending {pct(pendingPct)}
        </span>
      </div>
    </div>
  )
}

function ConversionCard({ data }: { data: OfferConversion }) {
  const acceptedPct = data.total > 0 ? (data.accepted / data.total) * 100 : 0
  const rejectedPct = data.total > 0 ? (data.rejected / data.total) * 100 : 0
  const pendingPct = data.total > 0 ? (data.pending / data.total) * 100 : 0

  return (
    <div className="ama-card">
      <h3 className="ama-card-title">Offer Conversion Rate</h3>
      <div className="ama-big-number">{pct(data.rate)}</div>
      <div className="ama-big-sub">{data.total} total offers</div>
      <div className="ama-conversion-breakdown">
        <span className="ama-conversion-chip">
          <span className="ama-conversion-chip-dot" style={{ background: '#10b981' }} />
          Accepted {data.accepted} ({pct(acceptedPct)})
        </span>
        <span className="ama-conversion-chip">
          <span className="ama-conversion-chip-dot" style={{ background: '#ef4444' }} />
          Rejected {data.rejected} ({pct(rejectedPct)})
        </span>
        <span className="ama-conversion-chip">
          <span className="ama-conversion-chip-dot" style={{ background: '#f59e0b' }} />
          Pending {data.pending} ({pct(pendingPct)})
        </span>
      </div>
    </div>
  )
}

function AvgTimeCard({ title, data, suffix }: { title: string; data: AvgTime; suffix: string }) {
  return (
    <div className="ama-card">
      <h3 className="ama-card-title">{title}</h3>
      <div className="ama-big-number">{data.sample_size > 0 ? data.avg_hours.toFixed(1) : '—'}</div>
      <div className="ama-big-sub">{suffix}{data.sample_size > 0 ? ` (sample: ${data.sample_size})` : ' — no data'}</div>
      {data.sample_size > 0 && (
        <div className="ama-meta-row">
          <span className="ama-meta-item">Min <strong>{data.min_hours.toFixed(1)}</strong></span>
          <span className="ama-meta-item">Max <strong>{data.max_hours.toFixed(1)}</strong></span>
          <span className="ama-meta-item">Sample <strong>{data.sample_size}</strong></span>
        </div>
      )}
    </div>
  )
}

function ResponseRateCard({ data }: { data: SellerResponseRate }) {
  return (
    <div className="ama-card">
      <h3 className="ama-card-title">Seller Response Rate</h3>
      <div className="ama-big-number">{pct(data.rate)}</div>
      <div className="ama-big-sub">{data.responded} responded · {data.notified} notified</div>
      {data.notified > 0 && (
        <div className="ama-meta-row">
          <span className="ama-meta-item">Responded <strong>{data.responded}</strong></span>
          <span className="ama-meta-item">Notified <strong>{data.notified}</strong></span>
        </div>
      )}
    </div>
  )
}

function BuyerEngagementCard({ data }: { data: BuyerEngagement }) {
  return (
    <div className="ama-card">
      <h3 className="ama-card-title">Buyer Engagement Rate</h3>
      <div className="ama-big-number">{pct(data.rate)}</div>
      <div className="ama-big-sub">{data.matching_buyers} matching · {data.total_buyers} total buyers</div>
      {data.total_buyers > 0 && (
        <div className="ama-meta-row">
          <span className="ama-meta-item">Matching Buyers <strong>{data.matching_buyers}</strong></span>
          <span className="ama-meta-item">Total Buyers <strong>{data.total_buyers}</strong></span>
        </div>
      )}
    </div>
  )
}

function BuyerRepeatCard({ data, activeBuyers }: { data: BuyerRepeat; activeBuyers: number }) {
  return (
    <div className="ama-card">
      <h3 className="ama-card-title">Buyer Repeat Rate</h3>
      <div className="ama-big-number">{pct(data.rate)}</div>
      <div className="ama-big-sub">{data.repeat} repeat · {data.total} total</div>
      <div className="ama-meta-row">
        <span className="ama-meta-item">Active Buyers <strong>{activeBuyers}</strong></span>
        <span className="ama-meta-item">Repeat <strong>{data.repeat}</strong></span>
      </div>
    </div>
  )
}

function TrustCorrelationCard({ data }: { data: TrustCorrelation }) {
  const maxCount = Math.max(...data.buckets.map(b => b.count), 1)

  return (
    <div className="ama-card">
      <h3 className="ama-card-title">Trust Score Correlation</h3>
      {data.sample_size < 3 ? (
        <div className="ama-correlation-empty">Not enough data ({data.sample_size} samples, need ≥3)</div>
      ) : (
        <>
          <div className="ama-pearson">
            Pearson r = <strong>{data.pearson_r}</strong>
            {' '}
            <span style={{ color: data.pearson_r > 0.3 ? '#10b981' : data.pearson_r < -0.3 ? '#ef4444' : '#64748b' }}>
              ({data.pearson_r > 0.3 ? 'positive' : data.pearson_r < -0.3 ? 'negative' : 'weak'} correlation)
            </span>
            {' · '}
            n = {data.sample_size}
          </div>
          {data.buckets.map(b => {
            const totalWidth = b.count > 0 ? (b.count / maxCount) * 100 : 0
            const successWidth = b.count > 0 ? (b.successful / b.count) * totalWidth : 0
            return (
              <div key={b.bucket} className="ama-bucket-row">
                <span className="ama-bucket-label">{b.bucket}</span>
                <div className="ama-bucket-track">
                  {b.count > 0 && (
                    <>
                      <div className="ama-bucket-fill-success" style={{ width: `${successWidth}%` }} />
                      <div className="ama-bucket-fill-fail" style={{ width: `${totalWidth - successWidth}%` }} />
                    </>
                  )}
                </div>
                <span className="ama-bucket-stats">
                  {b.successful}/{b.count} ({pct(b.success_rate)})
                </span>
              </div>
            )
          })}
        </>
      )}
    </div>
  )
}
