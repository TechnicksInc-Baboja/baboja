// SellerInspection — Phase 10 (G): per-seller matching inspection.
//
// Trust score, match score, availability, capacity, delivery coverage,
// opportunities received, response rate, successful transaction rate
// and exclusion reasons — read-only aggregates served by the admin API.
import { useState, useEffect, useCallback, Fragment } from 'react'
import { UserSearch } from 'lucide-react'
import { adminMatchingService } from '../../services/adminMatchingService'

interface SellerInspection {
  seller_id: number
  seller_name?: string | null
  trust_score: string | number | null
  manual_trust_score: string | number | null
  match_score: { best: number | null; latest: number | null; records: number }
  availability: string
  is_accepting_orders: boolean
  capacity: {
    max_concurrent_orders: number | null
    active_workload: number | null
    completed_orders: number | null
  }
  delivery_coverage: {
    coverage_areas: string[]
    states_served: string[]
    cities_served: string[]
    supports_nationwide: boolean
    location?: string | null
  }
  opportunities_received: number
  opportunities_responded: number
  response_rate: number | string | null
  successful_transaction_rate: number | string | null
  admin_flags: string[]
  exclusions: { demand_id: number; reason: string; created_at: string }[]
}

const pct = (v: unknown) =>
  v === null || v === undefined ? '—' : `${Math.round(Number(v))}%`

export default function SellerInspection({ refreshSignal }: { refreshSignal?: number }) {
  const [rows, setRows] = useState<SellerInspection[]>([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [expandedId, setExpandedId] = useState<number | null>(null)
  const [error, setError] = useState(false)

  const load = useCallback(async (sellerId?: string) => {
    setLoading(true)
    try {
      const data = await adminMatchingService.getSellerInspection(sellerId || undefined)
      setRows(Array.isArray(data) ? (data as SellerInspection[]) : [])
      setError(false)
    } catch {
      setError(true)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { load() }, [load, refreshSignal])

  const filtered = rows.filter(r =>
    !search ||
    String(r.seller_id).includes(search) ||
    (r.seller_name ?? '').toLowerCase().includes(search.toLowerCase()))

  const availabilityBadge = (state: string, accepting: boolean) => {
    if (!accepting || state === 'busy' || state === 'temporarily_unavailable')
      return 'ame-badge-warning'
    return state === 'available'
      ? 'ame-badge-success'
      : 'ame-badge-inactive'
  }

  return (
    <div>
      <div className="ame-search" style={{ display: 'flex', gap: 8 }}>
        <input
          className="ame-input"
          placeholder="Filter by seller ID or name…"
          value={search}
          onChange={e => setSearch(e.target.value)}
        />
        <button className="ame-btn ame-btn-outline" onClick={() => load(search)}>
          <UserSearch size={14} /> Search
        </button>
      </div>

      {loading ? (
        <div className="ame-empty">Loading seller inspection data…</div>
      ) : error ? (
        <div className="ame-alert ame-alert-error">Failed to load seller inspection data.</div>
      ) : filtered.length === 0 ? (
        <div className="ame-empty">No sellers to inspect.</div>
      ) : (
        <div className="ame-table-wrap">
          <table className="ame-table">
            <thead>
              <tr>
                <th>Seller</th>
                <th>Trust</th>
                <th>Best Match</th>
                <th>Availability</th>
                <th>Capacity</th>
                <th>Opportunities</th>
                <th>Response Rate</th>
                <th>Success Rate</th>
                <th>Issues</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map(s => (
                <Fragment key={s.seller_id}>
                  <tr
                    onClick={() => setExpandedId(expandedId === s.seller_id ? null : s.seller_id)}
                    style={{ cursor: 'pointer' }}
                  >
                    <td>
                      <strong>#{s.seller_id}</strong>
                      {s.seller_name && <div className="ame-table-sub">{s.seller_name}</div>}
                    </td>
                    <td>
                      {s.trust_score ?? '—'}
                      {s.manual_trust_score != null && (
                        <div className="ame-table-sub">
                          admin: {String(s.manual_trust_score)}
                        </div>
                      )}
                    </td>
                    <td>
                      {s.match_score.best != null ? pct(s.match_score.best) : '—'}
                      <div className="ame-table-sub">{s.match_score.records} scored</div>
                    </td>
                    <td>
                      <span className={`ame-badge ${availabilityBadge(s.availability, s.is_accepting_orders)}`}>
                        {s.availability}
                      </span>
                    </td>
                    <td>
                      {s.capacity.active_workload ?? 0} active
                      <div className="ame-table-sub">
                        of {s.capacity.max_concurrent_orders ?? '—'} · {s.capacity.completed_orders ?? 0} done
                      </div>
                    </td>
                    <td>
                      {s.opportunities_received}
                      <div className="ame-table-sub">{s.opportunities_responded} acted</div>
                    </td>
                    <td>{pct(s.response_rate)}</td>
                    <td>{pct(s.successful_transaction_rate)}</td>
                    <td>
                      {s.admin_flags.length === 0 && s.exclusions.length === 0 ? (
                        <span className="ame-badge ame-badge-inactive">none</span>
                      ) : (
                        <span className="ame-badge ame-badge-danger">
                          {s.admin_flags.length + s.exclusions.length}
                        </span>
                      )}
                    </td>
                  </tr>
                  {expandedId === s.seller_id && (
                    <tr className="ame-row-details">
                      <td colSpan={9}>
                        <div className="ame-details-grid">
                          <div>
                            <h5>Delivery coverage</h5>
                            <p>
                              Location: {s.delivery_coverage.location ?? '—'}<br />
                              Nationwide: {s.delivery_coverage.supports_nationwide ? 'Yes' : 'No'}<br />
                              States: {s.delivery_coverage.states_served.join(', ') || '—'}<br />
                              Cities: {s.delivery_coverage.cities_served.join(', ') || '—'}
                            </p>
                          </div>
                          <div>
                            <h5>Admin restrictions</h5>
                            {s.admin_flags.length === 0
                              ? <p>None</p>
                              : <p>{s.admin_flags.join(', ')}</p>}
                          </div>
                          <div>
                            <h5>Demand exclusions</h5>
                            {s.exclusions.length === 0 ? (
                              <p>None</p>
                            ) : (
                              <ul className="ame-details-list">
                                {s.exclusions.map((x, i) => (
                                  <li key={i}>
                                    demand#{x.demand_id}: {x.reason}
                                  </li>
                                ))}
                              </ul>
                            )}
                          </div>
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
