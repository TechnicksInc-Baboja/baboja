// AdminActionLogPanel — Phase 10 (I): visibility of every
// administrative matching action (identity, action, target, reason,
// timestamp). Read-only.
import { useState, useEffect, useCallback } from 'react'
import { ClipboardList, RefreshCw } from 'lucide-react'
import { adminMatchingService } from '../../services/adminMatchingService'

interface ActionLogRow {
  id: number
  admin_email: string
  action: string
  target_type: string
  target_id: string
  reason: string
  created_at: string
}

export default function AdminActionLogPanel({ refreshSignal }: { refreshSignal?: number }) {
  const [rows, setRows] = useState<ActionLogRow[]>([])
  const [actionFilter, setActionFilter] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)

  const load = useCallback(async (action?: string) => {
    setLoading(true)
    try {
      const data = await adminMatchingService.getAdminActionLogs(
        action ? { action } : undefined)
      const list = (data as any)?.results ?? data
      setRows(Array.isArray(list) ? (list as ActionLogRow[]) : [])
      setError(false)
    } catch {
      setError(true)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { load() }, [load, refreshSignal])

  return (
    <div>
      <div className="ame-search" style={{ display: 'flex', gap: 8 }}>
        <input
          className="ame-input"
          placeholder="Filter by action, e.g. config_update, matching_pause, exclude_seller_from_demand…"
          value={actionFilter}
          onChange={e => setActionFilter(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter') load(actionFilter) }}
        />
        <button className="ame-btn ame-btn-primary ame-btn-sm" onClick={() => load(actionFilter)}>
          Filter
        </button>
        <button className="ame-btn ame-btn-outline ame-btn-sm" onClick={() => load(actionFilter)} title="Refresh">
          <RefreshCw size={13} />
        </button>
      </div>

      {loading && !rows.length ? (
        <div className="ame-empty">Loading action log…</div>
      ) : error ? (
        <div className="ame-alert ame-alert-error">Failed to load the action log.</div>
      ) : rows.length === 0 ? (
        <div className="ame-empty">
          <ClipboardList size={18} style={{ marginBottom: 6 }} />
          <div>No matching administrative actions recorded yet.</div>
        </div>
      ) : (
        <div className="ame-table-wrap">
          <table className="ame-table">
            <thead>
              <tr>
                <th>Time</th>
                <th>Administrator</th>
                <th>Action</th>
                <th>Target</th>
                <th>Reason</th>
              </tr>
            </thead>
            <tbody>
              {rows.slice(0, 50).map(l => (
                <tr key={l.id}>
                  <td style={{ whiteSpace: 'nowrap' }}>
                    {new Date(l.created_at).toLocaleString()}
                  </td>
                  <td>{l.admin_email}</td>
                  <td><span className="ame-badge ame-badge-inactive">{l.action}</span></td>
                  <td>{l.target_type}#{l.target_id}</td>
                  <td className="ame-table-sub" style={{ maxWidth: 360 }}>
                    {l.reason || <span style={{ color: '#64748b' }}>—</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
