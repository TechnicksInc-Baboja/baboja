// DemandInspection — Phase 10 (H) + manual interventions (I).
//
// Full demand inspection (original demand, extracted requirements,
// matching state, threshold, history, participants, offers,
// notifications, exclusion reasons, errors) plus the intervention
// actions: pause, resume, restart, exclude a seller, re-evaluate
// eligibility. Every intervention prompts for a reason and is recorded
// in the admin audit log.
import { useState, useEffect, useCallback } from 'react'
import { Search, RefreshCw, PauseCircle, PlayCircle, RotateCcw, UserX, ScanEye } from 'lucide-react'
import { adminMatchingService } from '../../services/adminMatchingService'
import { useReasonPrompt } from './useReasonPrompt'

interface Inspection {
  demand: Record<string, any> | null
  extracted_requirements: Record<string, any>
  matching_state: {
    status: string | null
    current_threshold: number | null
    is_active: boolean
    cycle_count: number
    last_run_at: string | null
  }
  history: { event: string; metadata: any; created_at: string }[]
  participating_sellers: {
    seller_id: number
    seller_name?: string | null
    total_score: string
    ai_score?: string | null
    is_notified: boolean
  }[]
  exclusion_reasons: Record<string, string>
  offers: { id: number; seller_id: number; price: string; status: string }[]
  notifications: { id: number; seller_id: number; threshold_used: number; status: string }[]
  admin_exclusions: { seller_id: number; seller_name?: string | null; reason: string }[]
  errors: { event: string; metadata: any; created_at: string }[]
}

interface Props {
  initialDemandId?: number | null
}

export default function DemandInspection({ initialDemandId }: Props) {
  const [demandId, setDemandId] = useState(initialDemandId ? String(initialDemandId) : '')
  const [data, setData] = useState<Inspection | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [excludeSellerInput, setExcludeSellerInput] = useState('')
  const { ask, view } = useReasonPrompt()

  const runAction = useCallback(
    async (title: string, requireReason: boolean, action: (reason: string) => Promise<any>) => {
      ask(
        { title, requireReason, description: 'Recorded in the admin audit log.' },
        async (reason) => {
          setLoading(true)
          try {
            await action(reason)
            if (demandId) {
              setData(
                await adminMatchingService.getDemandInspection(
                  parseInt(demandId, 10)) as Inspection)
            }
          } catch (err) {
            setError(err instanceof Error ? err.message : 'Action failed')
          } finally {
            setLoading(false)
          }
        },
      )
    },
    [ask, demandId],
  )

  const load = useCallback(async (id?: string | number) => {
    const target = String(id ?? demandId).trim()
    if (!target) return
    setLoading(true)
    setError('')
    try {
      setData(
        await adminMatchingService.getDemandInspection(
          parseInt(target, 10)) as Inspection)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Demand not found')
      setData(null)
    } finally {
      setLoading(false)
    }
  }, [demandId])

  // Autoload when another panel (e.g. live monitor) requests a demand.
  useEffect(() => {
    if (initialDemandId) setDemandId(String(initialDemandId))
  }, [initialDemandId])
  useEffect(() => {
    if (initialDemandId) load(initialDemandId)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialDemandId])

  const state = data?.matching_state

  return (
    <div>
      {view}
      <div className="ame-search" style={{ display: 'flex', gap: 8 }}>
        <input
          className="ame-input"
          placeholder="Demand ID…"
          type="number"
          value={demandId}
          onChange={e => setDemandId(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter') load() }}
          style={{ maxWidth: 180 }}
        />
        <button className="ame-btn ame-btn-primary" onClick={() => load()} disabled={loading || !demandId}>
          <Search size={14} /> Inspect
        </button>
        {data && (
          <button className="ame-btn ame-btn-outline" onClick={() => load()} title="Refresh">
            <RefreshCw size={14} />
          </button>
        )}
      </div>

      {loading && !data && <div className="ame-empty">Inspecting demand…</div>}
      {loading && data && <div className="ame-alert ame-alert-success ame-alert-tight">Applying…</div>}
      {error && <div className="ame-alert ame-alert-error">{error}</div>}

      {!data && !loading && !error && (
        <div className="ame-empty">
          <ScanEye size={20} style={{ marginBottom: 6 }} />
          <div>Enter a demand ID to see its full matching history.</div>
        </div>
      )}

      {data && state && (
        <div>
          {/* ── Matching state + interventions ─────────────────────── */}
          <div className="ame-details-grid" style={{ marginBottom: 16 }}>
            <div>
              <h5>Matching state</h5>
              <p>
                Status: <span className={`ame-badge ${
                  state.status === 'paused' ? 'ame-badge-warning' :
                  state.status === 'matching' ? 'ame-badge-active' : 'ame-badge-inactive'
                }`}>{state.status ?? 'none'}</span><br />
                Current threshold: <strong>{state.current_threshold != null ? `${Math.round(state.current_threshold * 100)}%` : '—'}</strong><br />
                Cycles: {state.cycle_count}<br />
                Last run: {state.last_run_at ? new Date(state.last_run_at).toLocaleString() : '—'}
              </p>
            </div>
            <div>
              <h5>Manual interventions</h5>
              <div className="ame-actions">
                <button
                  className="ame-btn ame-btn-warning ame-btn-sm"
                  onClick={() => runAction(`Pause demand#${demandId}`, false,
                    r => adminMatchingService.pauseDemand(parseInt(demandId, 10), r))}
                >
                  <PauseCircle size={13} /> Pause
                </button>
                <button
                  className="ame-btn ame-btn-primary ame-btn-sm"
                  onClick={() => runAction(`Resume demand#${demandId}`, false,
                    r => adminMatchingService.resumeDemand(parseInt(demandId, 10), r))}
                >
                  <PlayCircle size={13} /> Resume
                </button>
                <button
                  className="ame-btn ame-btn-outline ame-btn-sm"
                  onClick={() => runAction(`Restart matching campaign for demand#${demandId}`, true,
                    r => adminMatchingService.restartDemandMatching(parseInt(demandId, 10), r))}
                >
                  <RotateCcw size={13} /> Restart
                </button>
                <button
                  className="ame-btn ame-btn-outline ame-btn-sm"
                  onClick={() => runAction(`Re-evaluate seller eligibility for demand#${demandId}`, false,
                    r => adminMatchingService.reevaluateSellerEligibility(parseInt(demandId, 10), r))}
                >
                  <ScanEye size={13} /> Re-check eligibility
                </button>
              </div>
              {state.status === 'paused' && (
                <p className="ame-table-sub" style={{ marginTop: 6 }}>Demand is paused.</p>
              )}
            </div>
          </div>

          {/* ── Extracted requirements ─────────────────────────────── */}
          <div className="ame-details-grid" style={{ marginBottom: 16 }}>
            <div>
              <h5>Original demand</h5>
              <p>
                <strong>{data.demand?.title ?? `#${demandId}`}</strong><br />
                {data.demand?.description ?? ''}
              </p>
            </div>
            <div>
              <h5>Extracted requirements</h5>
              <p>
                Subcategory: {data.extracted_requirements.subcategory ?? '—'}<br />
                Quantity: {data.extracted_requirements.quantity ?? '—'} {data.extracted_requirements.unit_of_measurement ?? ''}<br />
                Delivery: {data.extracted_requirements.delivery_destination ?? data.demand?.location ?? '—'}<br />
                Deadline: {data.extracted_requirements.delivery_deadline ?? '—'}<br />
                Partial fulfilment: {data.extracted_requirements.allows_partial_fulfilment == null
                  ? 'not specified' : data.extracted_requirements.allows_partial_fulfilment ? 'yes' : 'no'}
                {data.extracted_requirements.product_specifications && (
                  <><br />Specifications: {data.extracted_requirements.product_specifications}</>
                )}
              </p>
            </div>
          </div>

          {/* ── Participating sellers + exclusion reasons ──────────── */}
          <div className="ame-table-wrap" style={{ marginBottom: 16 }}>
            <table className="ame-table">
              <thead>
                <tr>
                  <th>Seller</th>
                  <th>Match Score</th>
                  <th>Notified</th>
                  <th>Live Exclusion Reason</th>
                  <th>Exclude From Demand</th>
                </tr>
              </thead>
              <tbody>
                {data.participating_sellers.length === 0 ? (
                  <tr><td colSpan={5} className="ame-empty">No sellers scored for this demand yet.</td></tr>
                ) : data.participating_sellers.map(s => (
                  <tr key={s.seller_id}>
                    <td>
                      <strong>#{s.seller_id}</strong>
                      {s.seller_name && <div className="ame-table-sub">{s.seller_name}</div>}
                    </td>
                    <td>{Number(s.total_score).toFixed(1)}{s.ai_score ? ` (AI ${Number(s.ai_score).toFixed(2)})` : ''}</td>
                    <td>
                      <span className={`ame-badge ${s.is_notified ? 'ame-badge-success' : 'ame-badge-inactive'}`}>
                        {s.is_notified ? 'Yes' : 'No'}
                      </span>
                    </td>
                    <td style={{ color: '#fca5a5', fontSize: 12 }}>
                      {data.exclusion_reasons[s.seller_id] ?? '—'}
                    </td>
                    <td>
                      <div style={{ display: 'flex', gap: 4 }}>
                        <input
                          className="ame-input"
                          style={{ width: 96 }}
                          placeholder="Seller ID"
                          value={excludeSellerInput}
                          onChange={e => setExcludeSellerInput(e.target.value)}
                        />
                        <button
                          className="ame-btn ame-btn-danger ame-btn-sm"
                          onClick={
                            () => runAction(
                              `Exclude seller from demand#${demandId}`,
                              true,
                              async r => {
                                await adminMatchingService.excludeSellerFromDemand(
                                  parseInt(demandId, 10),
                                  parseInt(excludeSellerInput, 10),
                                  r)
                                setExcludeSellerInput('')
                              })
                          }
                          title="Hard per-demand exclusion (requires a reason)"
                        >
                          <UserX size={13} /> Exclude
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* ── Offers / notifications / exclusions ────────────────── */}
          <div className="ame-details-grid" style={{ marginBottom: 16 }}>
            <div>
              <h5>Offers received ({data.offers.length})</h5>
              {data.offers.length === 0 ? <p>None yet.</p> : (
                <ul className="ame-details-list">
                  {data.offers.map(o => (
                    <li key={o.id}>
                      seller#{o.seller_id} · ₦{o.price} · <span className="ame-badge ame-badge-inactive">{o.status}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div>
              <h5>Notifications ({data.notifications.length})</h5>
              {data.notifications.length === 0 ? <p>None sent.</p> : (
                <ul className="ame-details-list">
                  {data.notifications.slice(0, 10).map(n => (
                    <li key={n.id}>
                      seller#{n.seller_id} · threshold {Math.round(n.threshold_used * 100)}% · {n.status}
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div>
              <h5>Admin exclusions</h5>
              {data.admin_exclusions.length === 0 ? (
                <p>None</p>
              ) : (
                <ul className="ame-details-list">
                  {data.admin_exclusions.map((x, i) => (
                    <li key={i}>
                      seller#{x.seller_id}{x.seller_name ? ` (${x.seller_name})` : ''}: {x.reason}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          {/* ── Matching history ───────────────────────────────────── */}
          <div style={{ marginBottom: 16 }}>
            <h5>Matching history</h5>
            <div className="ame-table-wrap">
              <table className="ame-table">
                <thead>
                  <tr><th>When</th><th>Event</th><th>Detail</th></tr>
                </thead>
                <tbody>
                  {data.history.slice(0, 20).map((h, i) => (
                    <tr key={i}>
                      <td style={{ whiteSpace: 'nowrap' }}>{new Date(h.created_at).toLocaleString()}</td>
                      <td><span className="ame-badge ame-badge-inactive">{h.event}</span></td>
                      <td className="ame-table-sub">
                        {h.metadata?.reason || h.metadata?.error || JSON.stringify(h.metadata ?? {})}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* ── Errors ─────────────────────────────────────────────── */}
          {data.errors.length > 0 && (
            <div>
              <h5>Errors</h5>
              <ul className="ame-details-list ame-errors-list">
                {data.errors.map((e, i) => (
                  <li key={i} style={{ color: '#fca5a5' }}>
                    {e.event} · {new Date(e.created_at).toLocaleString()} ·{' '}
                    {String(e.metadata?.error ?? 'unknown error')}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
