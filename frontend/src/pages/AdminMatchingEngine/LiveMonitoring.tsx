// LiveMonitoring — Phase 10 (F): live matching monitoring.
//
// Auto-refreshing snapshot of every active matching campaign: current
// wave and threshold, eligible sellers, notifications, offers,
// negotiation state, next scheduled wave, failed matching jobs and
// notification failures.
import { useState, useEffect, useCallback, useRef } from 'react'
import { Activity, RefreshCw, Eye } from 'lucide-react'

export interface MonitorData {
  global: {
    matching_enabled: boolean
    matching_paused: boolean
    capacity_evaluation_enabled: boolean
    geographic_evaluation_enabled: boolean
    reputation_ranking_enabled: boolean
  }
  active_demands: {
    demand_id: number
    title?: string
    market_status?: string
    negotiation_state: string
    current_threshold: number
    cycle_count: number
    last_run_at: string | null
    eligible_seller_count: number
    sellers_notified: number
    offers_received: number
    wave_count: number
    next_scheduled_wave: {
      id: number
      wave_number: number
      scheduled_at: string | null
      min_score: string | null
    } | null
  }[]
  failed_jobs: { demand_id: number; event: string; error?: string; created_at: string }[]
  notification_failures: {
    wave_dispatch_failures_24h: number
    push_failures_24h: number
  }
}

interface Props {
  adminMatchingService: any
  onInspectDemand: (demandId: number) => void
}

const REFRESH_MS = 30_000

export default function LiveMonitoring({ adminMatchingService, onInspectDemand }: Props) {
  const [data, setData] = useState<MonitorData | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const timer = useRef<ReturnType<typeof setInterval> | null>(null)

  const fetchMonitor = useCallback(async (silent = false) => {
    if (!silent) setLoading(true)
    try {
      setData(await adminMatchingService.getMonitor() as MonitorData)
      setError(false)
    } catch {
      setError(true)
    } finally {
      setLoading(false)
    }
  }, [adminMatchingService])

  useEffect(() => {
    fetchMonitor()
    timer.current = setInterval(() => {
      if (document.visibilityState === 'visible') fetchMonitor(true)
    }, REFRESH_MS)
    return () => { if (timer.current) clearInterval(timer.current) }
  }, [fetchMonitor])

  const fmt = (iso: string | null) =>
    iso ? new Date(iso).toLocaleString() : '—'

  if (loading && !data) return <div className="ame-empty">Loading live monitor…</div>

  const active = data?.active_demands ?? []

  return (
    <div className="ame-monitor">
      <div className="ame-monitor-row">
        <div className="ame-stat">
          <span className="ame-stat-value">{active.length}</span>
          <span className="ame-stat-label">Active demands in matching</span>
        </div>
        <div className="ame-stat">
          <span className="ame-stat-value">
            {active.reduce((a, d) => a + d.eligible_seller_count, 0)}
          </span>
          <span className="ame-stat-label">Eligible sellers (scored)</span>
        </div>
        <div className="ame-stat">
          <span className="ame-stat-value">
            {active.reduce((a, d) => a + d.sellers_notified, 0)}
          </span>
          <span className="ame-stat-label">Sellers notified</span>
        </div>
        <div className="ame-stat">
          <span className="ame-stat-value">
            {active.reduce((a, d) => a + d.offers_received, 0)}
          </span>
          <span className="ame-stat-label">Offers received</span>
        </div>
        <div className="ame-stat">
          <span className="ame-stat-value ame-stat-danger">
            {data?.failed_jobs.length ?? 0}
          </span>
          <span className="ame-stat-label">Failed matching jobs (24h)</span>
        </div>
        <div className="ame-stat">
          <span className="ame-stat-value ame-stat-warn">
            {(data?.notification_failures.wave_dispatch_failures_24h ?? 0) +
              (data?.notification_failures.push_failures_24h ?? 0)}
          </span>
          <span className="ame-stat-label">Notification failures (24h)</span>
        </div>
      </div>

      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, margin: '4px 0 12px' }}>
        <span style={{ color: '#64748b', fontSize: 12, alignSelf: 'center' }}>
          Auto-refreshes every 30s
        </span>
        <button className="ame-btn ame-btn-outline ame-btn-sm" onClick={() => fetchMonitor()}>
          <RefreshCw size={14} /> Refresh
        </button>
      </div>

      {error && <div className="ame-alert ame-alert-error">Failed to load monitor data.</div>}

      {active.length === 0 ? (
        <div className="ame-empty">
          <Activity size={20} style={{ marginBottom: 6 }} />
          <div>No demands are currently in an active matching campaign.</div>
        </div>
      ) : (
        <div className="ame-table-wrap">
          <table className="ame-table">
            <thead>
              <tr>
                <th>Demand</th>
                <th>Negotiation State</th>
                <th>Threshold</th>
                <th>Waves</th>
                <th>Eligible</th>
                <th>Notified</th>
                <th>Offers</th>
                <th>Next Wave</th>
                <th>Last Run</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {active.map(d => (
                <tr key={d.demand_id}>
                  <td>
                    <strong>#{d.demand_id}</strong>
                    {d.title && <div className="ame-table-sub">{d.title}</div>}
                  </td>
                  <td>
                    <span className={`ame-badge ${
                      d.negotiation_state === 'paused' ? 'ame-badge-warning' :
                      d.negotiation_state === 'matching' ? 'ame-badge-active' :
                      d.negotiation_state === 'negotiating' ? 'ame-badge-success' : 'ame-badge-inactive'
                    }`}>
                      {d.negotiation_state}
                    </span>
                  </td>
                  <td>{Math.round((d.current_threshold ?? 0) * 100)}%</td>
                  <td>{d.wave_count}</td>
                  <td>{d.eligible_seller_count}</td>
                  <td>{d.sellers_notified}</td>
                  <td>{d.offers_received}</td>
                  <td>
                    {d.next_scheduled_wave ? (
                      <span>
                        Wave #{d.next_scheduled_wave.wave_number}
                        <div className="ame-table-sub">
                          {fmt(d.next_scheduled_wave.scheduled_at)}
                        </div>
                      </span>
                    ) : '—'}
                  </td>
                  <td className="ame-table-sub">{fmt(d.last_run_at)}</td>
                  <td>
                    <button
                      className="ame-btn ame-btn-outline ame-btn-sm"
                      onClick={() => onInspectDemand(d.demand_id)}
                      title="Open demand inspection"
                    >
                      <Eye size={13} /> Inspect
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {(data?.failed_jobs.length ?? 0) > 0 && (
        <div className="ame-monitor-failures">
          <h4>Recent matching failures</h4>
          <ul>
            {data!.failed_jobs.map((j, i) => (
              <li key={i}>
                <strong>demand#{j.demand_id}</strong> · {j.event} · {fmt(j.created_at)}
                {j.error && <div className="ame-table-sub">{j.error}</div>}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}
