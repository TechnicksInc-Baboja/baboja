import { useState, useEffect, useCallback } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { ArrowLeft, Shield, User, Banknote, Clock, Activity, RefreshCw, AlertTriangle, FileText } from 'lucide-react'
import { adminService } from '../../services/adminService'
import RiskActionModal from './RiskActionModal'

interface LoginLog {
  id: number; email_used: string; ip_address: string | null; status: string; created_at: string
}

interface ActivityLog {
  id: number; action: string; performed_by_email: string | null; note: string; created_at: string
}

interface RiskDetailData {
  user_id: number; user_email: string; user_name: string; user_avatar: string | null
  user_role: string; user_is_verified: boolean; user_account_status: string
  user_joined: string; user_last_login: string | null
  risk_score: number; investigation_status: string; investigation_note: string
  flagged_at: string | null; flagged_by: number | null
  last_reviewed_at: string | null; last_reviewed_by: number | null
  multiple_accounts_detected: boolean; excessive_disputes: boolean
  trust_score_value: number | null; trust_score_completed: number | null; trust_score_disputes: number | null; trust_score_cancellations: number | null
  wallet_id: number | null; wallet_status: string; wallet_balance: string | null; wallet_audit_logs: any[]
  login_logs: LoginLog[]; recent_transactions: any[]; dispute_count: number
  alerts: any[]; activity_logs: ActivityLog[]
  created_at: string; updated_at: string
}

const INV_LABELS: Record<string, string> = {
  none: 'None', pending: 'Pending', investigating: 'Investigating', clear: 'Clear', escalated: 'Escalated',
}

function statusLabel(s: string) { const m: Record<string, string> = { active: 'Active', suspended: 'Suspended', banned: 'Banned' }; return m[s] || s }

function formatDate(d: string | null) {
  if (!d) return '—'
  return new Date(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' })
}

const ACTIONS_MAP: Record<string, { action: string; label: string; cssClass: string }[]> = {
  none: [
    { action: 'investigate', label: 'Investigate', cssClass: 'risk-action-investigate' },
    { action: 'suspend', label: 'Suspend', cssClass: 'risk-action-suspend' },
    { action: 'escalate', label: 'Escalate', cssClass: 'risk-action-escalate' },
  ],
  pending: [
    { action: 'suspend', label: 'Suspend', cssClass: 'risk-action-suspend' },
    { action: 'lock_wallet', label: 'Lock Wallet', cssClass: 'risk-action-lock_wallet' },
    { action: 'escalate', label: 'Escalate', cssClass: 'risk-action-escalate' },
  ],
  investigating: [
    { action: 'suspend', label: 'Suspend', cssClass: 'risk-action-suspend' },
    { action: 'lock_wallet', label: 'Lock Wallet', cssClass: 'risk-action-lock_wallet' },
    { action: 'mark_safe', label: 'Mark Safe', cssClass: 'risk-action-mark_safe' },
    { action: 'escalate', label: 'Escalate', cssClass: 'risk-action-escalate' },
  ],
  clear: [
    { action: 'investigate', label: 'Investigate', cssClass: 'risk-action-investigate' },
    { action: 'suspend', label: 'Suspend', cssClass: 'risk-action-suspend' },
    { action: 'escalate', label: 'Escalate', cssClass: 'risk-action-escalate' },
  ],
  escalated: [
    { action: 'suspend', label: 'Suspend', cssClass: 'risk-action-suspend' },
    { action: 'lock_wallet', label: 'Lock Wallet', cssClass: 'risk-action-lock_wallet' },
    { action: 'mark_safe', label: 'Mark Safe', cssClass: 'risk-action-mark_safe' },
  ],
}

export default function UserRiskDetail() {
  const { userId } = useParams()
  const nav = useNavigate()
  const [data, setData] = useState<RiskDetailData | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [actionModal, setActionModal] = useState<string | null>(null)
  const [actionLoading, setActionLoading] = useState<string | null>(null)

  const fetchData = useCallback(async () => {
    if (!userId) return
    setLoading(true); setError('')
    try {
      const res = await adminService.riskUserDetail(parseInt(userId)) as RiskDetailData
      setData(res)
    } catch (e: any) {
      setError(e.message || 'Failed to load user risk profile')
    } finally { setLoading(false) }
  }, [userId])

  useEffect(() => { fetchData() }, [fetchData])

  const handleAction = useCallback(async (note: string) => {
    if (!userId || !actionModal) return
    setActionLoading(actionModal); setError('')
    try {
      await adminService.riskUserAction(parseInt(userId), actionModal, { note })
      setActionModal(null)
      await fetchData()
    } catch (e: any) {
      setError(e.message || 'Action failed.')
    } finally { setActionLoading(null) }
  }, [userId, actionModal, fetchData])

  if (loading) return (
    <div className="risk-detail">
      <button className="risk-back-btn" onClick={() => nav('/admin/risk')}><ArrowLeft size={14} /> Back to Risk Dashboard</button>
      <div className="risk-loading"><div className="risk-spinner" /> Loading risk profile...</div>
    </div>
  )

  if (error || !data) return (
    <div className="risk-detail">
      <button className="risk-back-btn" onClick={() => nav('/admin/risk')}><ArrowLeft size={14} /> Back to Risk Dashboard</button>
      <div className="risk-error">{error || 'User risk profile not found'}</div>
    </div>
  )

  const availableActions = ACTIONS_MAP[data.investigation_status] || []

  return (
    <div className="risk-detail">
      <button className="risk-back-btn" onClick={() => nav('/admin/risk')}><ArrowLeft size={14} /> Back to Risk Dashboard</button>

      <div className="risk-card" style={{ marginBottom: 20 }}>
        <div className="risk-summary">
          <div className="risk-party">
            <div className="risk-party-avatar">
              {data.user_avatar ? <img src={data.user_avatar} alt="" /> : (data.user_name || data.user_email).charAt(0).toUpperCase()}
            </div>
            <div className="risk-party-info">
              <h2 style={{ fontSize: 18, margin: 0 }}>{data.user_name || data.user_email}</h2>
              <p>{data.user_email} · {data.user_role}</p>
            </div>
          </div>
          <div style={{ marginLeft: 'auto', textAlign: 'right' }}>
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 4 }}>
              <span className={`risk-badge risk-inv-${data.investigation_status}`}><span className="risk-dot" />{INV_LABELS[data.investigation_status]}</span>
              <span className={`risk-badge ${data.user_account_status === 'suspended' ? 'risk-inv-escalated' : 'risk-inv-clear'}`}><span className="risk-dot" />{statusLabel(data.user_account_status)}</span>
            </div>
          </div>
        </div>
      </div>

      <div className="risk-detail-actions">
        {availableActions.map((btn) => (
          <button key={btn.action} className={`risk-action-btn ${btn.cssClass}`} onClick={() => setActionModal(btn.action)} disabled={actionLoading === btn.action}>
            {actionLoading === btn.action ? 'Processing...' : btn.label}
          </button>
        ))}
        <button className="risk-action-btn" style={{ background: 'rgba(148,163,184,0.1)', color: '#94a3b8' }} onClick={fetchData}>
          <RefreshCw size={13} /> Refresh
        </button>
      </div>

      {error && <div className="risk-error">{error}</div>}

      <div className="risk-detail-grid">
        <div className="risk-card">
          <div className="risk-card-title"><Activity size={15} /> Activity Log</div>
          {(!data.activity_logs || data.activity_logs.length === 0) ? (
            <p style={{ color: '#64748b', fontSize: 13 }}>No activity logged yet.</p>
          ) : (
            <ul className="risk-timeline">
              {data.activity_logs.map((log) => (
                <li key={log.id} className="risk-timeline-item">
                  <div className="risk-timeline-dot" />
                  <div className="risk-timeline-action">{log.action.replace(/_/g, ' ')}</div>
                  {log.note && <div className="risk-timeline-note">{log.note}</div>}
                  <div className="risk-timeline-meta">by {log.performed_by_email || 'System'} · {formatDate(log.created_at)}</div>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="risk-card">
          <div className="risk-card-title"><Clock size={15} /> Login History</div>
          {(!data.login_logs || data.login_logs.length === 0) ? (
            <p style={{ color: '#64748b', fontSize: 13 }}>No login logs available.</p>
          ) : (
            <div className="risk-login-log">
              {data.login_logs.map((log: any) => (
                <div key={log.id} className="risk-login-log-item">
                  <span className={`risk-login-status risk-login-status-${log.status}`}>{log.status}</span>
                  <span className="risk-login-ip">{log.ip_address || '—'}</span>
                  <span className="risk-login-time">{formatDate(log.created_at)}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="risk-card">
          <div className="risk-card-title"><Shield size={15} /> Trust Score</div>
          <table className="risk-info-table">
            <tbody>
              <tr><td>Trust Score</td><td className="risk-amount">{data.trust_score_value != null ? data.trust_score_value : '—'}</td></tr>
              <tr><td>Completed Orders</td><td>{data.trust_score_completed != null ? data.trust_score_completed : '—'}</td></tr>
              <tr><td>Disputes</td><td>{data.trust_score_disputes != null ? data.trust_score_disputes : '—'}</td></tr>
              <tr><td>Cancellations</td><td>{data.trust_score_cancellations != null ? data.trust_score_cancellations : '—'}</td></tr>
            </tbody>
          </table>
        </div>

        <div className="risk-card">
          <div className="risk-card-title"><Banknote size={15} /> Wallet</div>
          <table className="risk-info-table">
            <tbody>
              <tr><td>Wallet ID</td><td>{data.wallet_id != null ? `#${data.wallet_id}` : '—'}</td></tr>
              <tr><td>Status</td><td><span className={`risk-badge ${data.wallet_status === 'locked' ? 'risk-inv-escalated' : data.wallet_status === 'active' ? 'risk-inv-clear' : 'risk-inv-none'}`}><span className="risk-dot" />{data.wallet_status || '—'}</span></td></tr>
              <tr><td>Balance</td><td className="risk-amount">{data.wallet_balance ? `₦${parseFloat(data.wallet_balance).toLocaleString('en-US', { minimumFractionDigits: 2 })}` : '—'}</td></tr>
            </tbody>
          </table>
        </div>

        <div className="risk-card">
          <div className="risk-card-title"><User size={15} /> Account Info</div>
          <table className="risk-info-table">
            <tbody>
              <tr><td>Joined</td><td>{formatDate(data.user_joined)}</td></tr>
              <tr><td>Last Login</td><td>{formatDate(data.user_last_login)}</td></tr>
              <tr><td>Verified</td><td>{data.user_is_verified ? 'Yes' : 'No'}</td></tr>
              <tr><td>Role</td><td style={{ textTransform: 'capitalize' }}>{data.user_role}</td></tr>
            </tbody>
          </table>
        </div>

        <div className="risk-card">
          <div className="risk-card-title"><AlertTriangle size={15} /> Risk Indicators</div>
          <table className="risk-info-table">
            <tbody>
              <tr><td>Risk Score</td><td className="risk-amount">{data.risk_score}</td></tr>
              <tr><td>Multiple Accounts</td><td>{data.multiple_accounts_detected ? <span className="risk-badge risk-inv-escalated">Detected</span> : 'No'}</td></tr>
              <tr><td>Excessive Disputes</td><td>{data.excessive_disputes ? <span className="risk-badge risk-inv-investigating">Yes</span> : 'No'}</td></tr>
              <tr><td>Total Disputes</td><td>{data.dispute_count}</td></tr>
            </tbody>
          </table>
        </div>

        <div className="risk-card">
          <div className="risk-card-title"><FileText size={15} /> Risk Alerts ({data.alerts?.length || 0})</div>
          {!data.alerts || data.alerts.length === 0 ? (
            <p style={{ color: '#64748b', fontSize: 13 }}>No alerts.</p>
          ) : (
            <div className="risk-alert-list" style={{ maxHeight: 250 }}>
              {data.alerts.map((a: any) => (
                <div key={a.id} className="risk-alert-item">
                  <div className={`risk-alert-dot ${a.severity === 'critical' ? 'risk-alert-dot-critical' : a.severity === 'high' ? 'risk-alert-dot-high' : a.severity === 'medium' ? 'risk-alert-dot-medium' : 'risk-alert-dot-low'}`} />
                  <div className="risk-alert-content">
                    <div className="risk-alert-title">{a.title}</div>
                    <div className="risk-alert-meta">
                      <span className={`risk-alert-badge risk-alert-badge-${a.status}`}>{a.status}</span>
                      <span>{formatDate(a.created_at)}</span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="risk-card">
          <div className="risk-card-title"><Clock size={15} /> Timestamps</div>
          <table className="risk-info-table">
            <tbody>
              <tr><td>Created</td><td>{formatDate(data.created_at)}</td></tr>
              <tr><td>Updated</td><td>{formatDate(data.updated_at)}</td></tr>
              <tr><td>Flagged At</td><td>{formatDate(data.flagged_at)}</td></tr>
              <tr><td>Last Reviewed</td><td>{formatDate(data.last_reviewed_at)}</td></tr>
            </tbody>
          </table>
        </div>
      </div>

      {actionModal && (
        <RiskActionModal action={actionModal} onSubmit={handleAction} onClose={() => setActionModal(null)} />
      )}
    </div>
  )
}
