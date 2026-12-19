import { useCallback, useEffect, useState } from 'react'
import { Activity, Ban, CheckCircle, Clock3, PhoneCall, RefreshCw, Search, Video, X } from 'lucide-react'
import { adminService } from '../../services/adminService'
import './AdminCalls.css'

const STATUSES = ['', 'ringing', 'connected', 'ended', 'missed', 'declined', 'busy', 'failed', 'cancelled']

function formatDate(value) {
  if (!value) return '—'
  return new Date(value).toLocaleString()
}

function formatDuration(seconds) {
  const value = Number(seconds || 0)
  return `${Math.floor(value / 60)}m ${String(value % 60).padStart(2, '0')}s`
}

function participantName(user) {
  return user?.name || user?.email || 'Unknown user'
}

function Kpi({ label, value, icon: Icon, tone = 'blue' }) {
  return (
    <div className="calls-kpi">
      <span className={`calls-kpi-icon calls-kpi-icon--${tone}`}><Icon size={18} /></span>
      <div><strong>{value ?? 0}</strong><span>{label}</span></div>
    </div>
  )
}

export default function AdminCalls() {
  const [overview, setOverview] = useState(null)
  const [rows, setRows] = useState([])
  const [restrictions, setRestrictions] = useState([])
  const [selected, setSelected] = useState(null)
  const [days, setDays] = useState('30')
  const [mode, setMode] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [pageCount, setPageCount] = useState(1)
  const [loading, setLoading] = useState(true)
  const [working, setWorking] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [showRestrictionForm, setShowRestrictionForm] = useState(false)
  const [userId, setUserId] = useState('')
  const [reason, setReason] = useState('')
  const [expiresAt, setExpiresAt] = useState('')

  const loadOverview = useCallback(async () => {
    try {
      setOverview(await adminService.callsOverview({ days }))
    } catch (e) {
      setError(e.message || 'Unable to load call monitoring data.')
    }
  }, [days])

  const loadCalls = useCallback(async () => {
    setLoading(true)
    try {
      const params = { page, page_size: 25 }
      if (mode) params.mode = mode
      if (statusFilter) params.status = statusFilter
      if (search.trim()) params.search = search.trim()
      const data = await adminService.calls(params)
      setRows(data.results || [])
      setPageCount(Math.ceil((data.count || 0) / 25) || 1)
    } catch (e) {
      setError(e.message || 'Unable to load call records.')
    } finally {
      setLoading(false)
    }
  }, [page, mode, statusFilter, search])

  const loadRestrictions = useCallback(async () => {
    try {
      const data = await adminService.callRestrictions({ page_size: 100 })
      setRestrictions(data.results || [])
    } catch (e) {
      setError(e.message || 'Unable to load calling restrictions.')
    }
  }, [])

  const refresh = useCallback(() => {
    setError('')
    return Promise.all([loadOverview(), loadCalls(), loadRestrictions()])
  }, [loadOverview, loadCalls, loadRestrictions])

  useEffect(() => { loadOverview() }, [loadOverview])
  useEffect(() => { loadCalls() }, [loadCalls])
  useEffect(() => { loadRestrictions() }, [loadRestrictions])
  useEffect(() => { setPage(1) }, [mode, statusFilter, search])

  const openCall = async (id) => {
    setError('')
    try {
      setSelected(await adminService.callDetail(id))
    } catch (e) {
      setError(e.message || 'Unable to load call details.')
    }
  }

  const createRestriction = async (event) => {
    event.preventDefault()
    setError('')
    setNotice('')
    setWorking(true)
    try {
      await adminService.createCallRestriction({
        user_id: Number(userId),
        reason: reason.trim(),
        expires_at: expiresAt ? new Date(expiresAt).toISOString() : null,
      })
      setUserId('')
      setReason('')
      setExpiresAt('')
      setShowRestrictionForm(false)
      setNotice('Calling restriction applied. Any active calls for this user were ended.')
      await Promise.all([loadRestrictions(), loadOverview()])
    } catch (e) {
      setError(e.message || 'Unable to apply calling restriction.')
    } finally {
      setWorking(false)
    }
  }

  const liftRestriction = async (id) => {
    setError('')
    setWorking(true)
    try {
      await adminService.liftCallRestriction(id)
      setNotice('Calling restriction lifted.')
      await Promise.all([loadRestrictions(), loadOverview()])
    } catch (e) {
      setError(e.message || 'Unable to lift calling restriction.')
    } finally {
      setWorking(false)
    }
  }

  const summary = overview?.summary || {}
  const activity = overview?.activity_by_date || []

  return (
    <main className="admin-calls">
      <header className="calls-header">
        <div>
          <h1>Call monitoring</h1>
          <p>Review call metadata, contact-access decisions, and user restrictions.</p>
        </div>
        <div className="calls-header-actions">
          <select aria-label="Activity period" value={days} onChange={(e) => setDays(e.target.value)}>
            <option value="7">Last 7 days</option>
            <option value="30">Last 30 days</option>
            <option value="90">Last 90 days</option>
            <option value="all">All time</option>
          </select>
          <button type="button" className="calls-button calls-button--secondary" onClick={refresh} disabled={loading}>
            <RefreshCw size={15} /> Refresh
          </button>
        </div>
      </header>

      {error && <div className="calls-message calls-message--error" role="alert">{error}</div>}
      {notice && <div className="calls-message calls-message--success" role="status">{notice}</div>}

      {!overview && loading ? (
        <div className="calls-loading">Loading call monitoring…</div>
      ) : !overview ? (
        <div className="calls-message calls-message--error">Call monitoring is unavailable for your staff account.</div>
      ) : (
        <>
          <section className="calls-kpi-grid" aria-label="Call summary">
            <Kpi label="Total calls" value={summary.total_calls} icon={PhoneCall} />
            <Kpi label="Voice calls" value={summary.voice_calls} icon={PhoneCall} tone="green" />
            <Kpi label="Video calls" value={summary.video_calls} icon={Video} tone="purple" />
            <Kpi label="Completed calls" value={summary.completed_calls} icon={CheckCircle} tone="green" />
            <Kpi label="Missed calls" value={summary.missed_calls} icon={Clock3} tone="amber" />
            <Kpi label="Failed calls" value={summary.failed_calls} icon={Activity} tone="red" />
            <Kpi label="Active now" value={summary.active_calls} icon={PhoneCall} tone="purple" />
            <Kpi label="Contact-access rejections" value={summary.contact_access_rejections} icon={Ban} tone="amber" />
          </section>

          <section className="calls-panel">
            <div className="calls-panel-heading">
              <div><h2>Call activity</h2><p>Average completed-call duration: {formatDuration(Math.round(summary.average_duration_seconds || 0))}</p></div>
              <span className="calls-restriction-count">{summary.users_with_call_restrictions || 0} users restricted</span>
            </div>
            {activity.length === 0 ? (
              <div className="calls-empty">No activity for this period.</div>
            ) : (
              <div className="calls-activity-list">
                {activity.map((day) => (
                  <div className="calls-activity-row" key={day.date}>
                    <time>{new Date(`${day.date}T00:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</time>
                    <span className="calls-activity-bar"><i style={{ width: `${Math.min(100, day.calls * 5)}%` }} /></span>
                    <b>{day.calls} calls</b>
                    {day.contact_access_rejections > 0 && <small>{day.contact_access_rejections} access rejections</small>}
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="calls-panel">
            <div className="calls-panel-heading"><div><h2>Call records</h2><p>Call media and signalling payloads are not displayed.</p></div></div>
            <div className="calls-toolbar">
              <label className="calls-search"><Search size={16} /><input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search participant, email, call or conversation" /></label>
              <select aria-label="Call type" value={mode} onChange={(e) => setMode(e.target.value)}>
                <option value="">All call types</option><option value="audio">Voice</option><option value="video">Video</option>
              </select>
              <select aria-label="Call status" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
                {STATUSES.map((value) => <option key={value} value={value}>{value ? value[0].toUpperCase() + value.slice(1) : 'All statuses'}</option>)}
              </select>
            </div>
            <div className="calls-table-wrap">
              <table className="calls-table">
                <thead><tr><th>Participants</th><th>Call</th><th>Status</th><th>Started</th><th>Duration</th><th>Demand</th></tr></thead>
                <tbody>
                  {rows.map((call) => (
                    <tr key={call.id} onClick={() => openCall(call.id)} tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && openCall(call.id)}>
                      <td><strong>{participantName(call.initiator)}</strong><small>#{call.initiator?.id} to #{call.recipient?.id} · {participantName(call.recipient)}</small></td>
                      <td>{call.mode === 'video' ? 'Video' : 'Voice'} <small>#{call.id}</small></td>
                      <td><span className={`calls-status calls-status--${call.status}`}>{call.status}</span></td>
                      <td>{formatDate(call.created_at)}</td>
                      <td>{formatDuration(call.duration_seconds)}</td>
                      <td>{call.demand?.title || `Conversation #${call.conversation_id}`}</td>
                    </tr>
                  ))}
                  {!loading && rows.length === 0 && <tr><td colSpan="6" className="calls-empty">No call records found.</td></tr>}
                  {loading && <tr><td colSpan="6" className="calls-empty">Loading call records…</td></tr>}
                </tbody>
              </table>
            </div>
            <div className="calls-pagination">
              <button type="button" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button>
              <span>Page {page} of {pageCount}</span>
              <button type="button" disabled={page >= pageCount} onClick={() => setPage(page + 1)}>Next</button>
            </div>
          </section>

          <section className="calls-panel">
            <div className="calls-panel-heading">
              <div><h2>Calling restrictions</h2><p>Restrictions prevent new calls and end any active call.</p></div>
              {overview.can_manage_restrictions && (
                <button type="button" className="calls-button" onClick={() => setShowRestrictionForm((open) => !open)}>
                  {showRestrictionForm ? <X size={15} /> : <Ban size={15} />}
                  {showRestrictionForm ? 'Cancel' : 'Restrict user'}
                </button>
              )}
            </div>
            {showRestrictionForm && overview.can_manage_restrictions && (
              <form className="calls-restriction-form" onSubmit={createRestriction}>
                <label>User ID<input required type="number" min="1" value={userId} onChange={(e) => setUserId(e.target.value)} /></label>
                <label>Reason<input required minLength="4" maxLength="2000" value={reason} onChange={(e) => setReason(e.target.value)} /></label>
                <label>Expires (optional)<input type="datetime-local" value={expiresAt} onChange={(e) => setExpiresAt(e.target.value)} /></label>
                <button type="submit" className="calls-button" disabled={working || reason.trim().length < 4}>Apply restriction</button>
              </form>
            )}
            {restrictions.length === 0 ? <div className="calls-empty">No active calling restrictions.</div> : (
              <div className="calls-restrictions">
                {restrictions.map((restriction) => (
                  <div className="calls-restriction" key={restriction.id}>
                    <div><strong>{restriction.user_name}</strong><small>{restriction.user_email} · User #{restriction.user_id}</small><p>{restriction.reason}</p><small>Applied {formatDate(restriction.created_at)} · {restriction.expires_at ? `Expires ${formatDate(restriction.expires_at)}` : 'No expiry'}</small></div>
                    {overview.can_manage_restrictions && <button type="button" className="calls-button calls-button--secondary" disabled={working} onClick={() => liftRestriction(restriction.id)}>Lift</button>}
                  </div>
                ))}
              </div>
            )}
          </section>
        </>
      )}

      {selected && (
        <div className="calls-modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && setSelected(null)}>
          <section className="calls-detail" role="dialog" aria-modal="true" aria-labelledby="call-detail-title">
            <button type="button" className="calls-close" aria-label="Close call details" onClick={() => setSelected(null)}><X size={18} /></button>
            <h2 id="call-detail-title">Call #{selected.id} details</h2>
            <div className="calls-detail-grid">
              <div><span>Buyer</span><strong>{participantName(selected.buyer)}</strong><small>User #{selected.buyer?.id} · {selected.buyer?.email}</small></div>
              <div><span>Seller</span><strong>{participantName(selected.seller)}</strong><small>User #{selected.seller?.id} · {selected.seller?.email}</small></div>
              <div><span>Initiator → recipient</span><strong>{participantName(selected.initiator)} → {participantName(selected.recipient)}</strong></div>
              <div><span>Call</span><strong>{selected.mode === 'video' ? 'Video' : 'Voice'} · {selected.status}</strong></div>
              <div><span>Started</span><strong>{formatDate(selected.created_at)}</strong></div>
              <div><span>Answered / ended</span><strong>{formatDate(selected.answered_at)} / {formatDate(selected.ended_at)}</strong></div>
              <div><span>Duration</span><strong>{formatDuration(selected.duration_seconds)}</strong></div>
              <div><span>End reason</span><strong>{selected.end_reason || '—'}</strong></div>
              <div><span>Demand</span><strong>{selected.demand?.title || '—'}</strong></div>
            </div>
            <h3>Contact-fee payment references</h3>
            {(selected.contact_payment_references || []).length === 0 ? <p className="calls-muted">No valid payment reference was recorded for this call.</p> : (
              <div className="calls-detail-list">
                {selected.contact_payment_references.map((payment, index) => (
                  <article key={`${payment.reference}-${index}`}>
                    <strong>{participantName(payment.payer)} · ₦{payment.amount}</strong>
                    <span>Reference: <code>{payment.reference}</code></span>
                    <span>Status: {payment.payment_status} · Verified: {payment.verified ? 'Yes' : 'No'} · Valid at call: {payment.valid_at_call ? 'Yes' : 'No'}</span>
                    {payment.invalidated_at && <span>Invalidated: {formatDate(payment.invalidated_at)}</span>}
                    <small>Active {formatDate(payment.activated_at)} – {formatDate(payment.expires_at)}</small>
                  </article>
                ))}
              </div>
            )}
            <h3>Permission audit</h3>
            {(selected.permission_events || []).length === 0 ? <p className="calls-muted">No permission audit events found for this conversation.</p> : (
              <div className="calls-detail-list">
                {selected.permission_events.map((event) => (
                  <article key={event.id}>
                    <strong>{event.action || 'Call permission'} · {event.status}</strong>
                    <span>{event.code}{event.reason ? ` · ${event.reason}` : ''}</span>
                    <small>{event.actor || 'System'} · {formatDate(event.created_at)}</small>
                  </article>
                ))}
              </div>
            )}
          </section>
        </div>
      )}
    </main>
  )
}
