import { useState, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import { AlertTriangle, Activity, Download } from 'lucide-react'
import { adminService } from '../../services/adminService'
import KpiCards from './KpiCards'
import AlertsFeed from './AlertsFeed'
import UsersRiskTable from './UsersRiskTable'
import RiskActionModal from './RiskActionModal'
import AdminExportModal from '../../components/AdminExportModal'
import './AdminRisk.css'

interface RiskUser {
  user_id: number; user_email: string; user_name: string; user_avatar: string | null
  user_role: string; user_is_verified: boolean; user_account_status: string
  user_last_login: string | null; risk_score: number; investigation_status: string
  trust_score_value: number | null; wallet_status: string; wallet_balance: string | null
  multiple_accounts_detected: boolean; excessive_disputes: boolean
}

interface Alert {
  id: number; user_email: string | null; user_name: string | null
  title: string; description: string; severity: string; status: string; created_at: string
}

interface ActivityLog {
  id: number; action: string; performed_by_email: string | null; note: string; created_at: string
}

export default function AdminRisk() {
  const nav = useNavigate()
  const [overview, setOverview] = useState<any>(null)
  const [users, setUsers] = useState<RiskUser[]>([])
  const [totalUsers, setTotalUsers] = useState(0)
  const [alerts, setAlerts] = useState<Alert[]>([])
  const [activities, setActivities] = useState<ActivityLog[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [page, setPage] = useState(1)
  const [totalPages, setTotalPages] = useState(1)

  const [actionAlert, setActionAlert] = useState<Alert | null>(null)
  const [showExport, setShowExport] = useState(false)

  const fetchOverview = useCallback(async () => {
    try { setOverview(await adminService.riskOverview()) } catch { /* ignore */ }
  }, [])

  const fetchUsers = useCallback(async () => {
    setLoading(true)
    try {
      const params: any = { page }
      if (search.trim()) params.search = search.trim()
      if (statusFilter) params.status = statusFilter
      const data: any = await adminService.riskUsers(params)
      setUsers(data.results || [])
      setTotalPages(Math.ceil(data.count / 20) || 1)
      setTotalUsers(data.count)
    } catch (e: any) {
      setError(e.message || 'Failed to load users')
    } finally { setLoading(false) }
  }, [page, search, statusFilter])

  const fetchAlerts = useCallback(async () => {
    try {
      const data: any = await adminService.riskAlerts({})
      setAlerts(data.results || [])
    } catch { /* ignore */ }
  }, [])

  const fetchActivity = useCallback(async () => {
    try {
      const data: any = await adminService.riskActivityLog({})
      setActivities(data.results || [])
    } catch { /* ignore */ }
  }, [])

  useEffect(() => { fetchOverview(); fetchUsers(); fetchAlerts(); fetchActivity() }, [fetchOverview, fetchUsers, fetchAlerts, fetchActivity])
  useEffect(() => { setPage(1) }, [search, statusFilter])

  const handleAlertAction = useCallback(async (note: string) => {
    if (!actionAlert) return
    try {
      await adminService.riskAlertAction(actionAlert.id, 'acknowledge', { note })
      setActionAlert(null)
      await Promise.all([fetchAlerts(), fetchActivity(), fetchUsers()])
    } catch (e: any) {
      setError(e.message || 'Failed to update alert')
    }
  }, [actionAlert, fetchAlerts, fetchActivity, fetchUsers])

  return (
    <div className="risk-container">
      {error && <div className="risk-error">{error}</div>}

      <KpiCards data={overview} />

      <div className="risk-two-col">
        <div className="risk-section">
          <div className="risk-section-header">
            <h2><AlertTriangle size={15} /> Recent Alerts ({alerts.length})</h2>
            <a onClick={() => nav('/admin/risk/alerts')}>View All</a>
          </div>
          <AlertsFeed alerts={alerts} onAction={setActionAlert} compact />
        </div>
        <div className="risk-section">
          <div className="risk-section-header">
            <h2><Activity size={15} /> Recent Activity ({activities.length})</h2>
            <a onClick={() => nav('/admin/risk/activity')}>View All</a>
          </div>
          <div className="risk-activity-list">
            {activities.length === 0 ? (
              <div className="risk-alert-empty">No recent activity.</div>
            ) : activities.slice(0, 8).map((log) => (
              <div key={log.id} className="risk-activity-item">
                <div className="risk-activity-action">{log.action.replace(/_/g, ' ')}</div>
                {log.note && <div className="risk-activity-note">{log.note}</div>}
                <div className="risk-activity-meta">by {log.performed_by_email || 'System'} · {new Date(log.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</div>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="risk-toolbar">
        <input className="risk-search" placeholder="Search by name or email..." value={search} onChange={(e) => setSearch(e.target.value)} />
        <select className="risk-filter" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
          <option value="">All Statuses</option>
          <option value="none">None</option>
          <option value="pending">Pending</option>
          <option value="investigating">Investigating</option>
          <option value="clear">Clear</option>
          <option value="escalated">Escalated</option>
        </select>
        <button className="risk-toolbar-btn" onClick={() => setShowExport(true)} style={{ marginLeft: 'auto' }}>
          <Download size={15} /> Export
        </button>
      </div>

      {loading && users.length === 0 ? (
        <div className="risk-loading"><div className="risk-spinner" /> Loading users...</div>
      ) : (
        <UsersRiskTable
          users={users}
          page={page}
          totalPages={totalPages}
          totalCount={totalUsers}
          onPageChange={setPage}
          onSelect={(u) => nav(`/admin/risk/${u.user_id}`)}
        />
      )}

      {actionAlert && (
        <RiskActionModal action="investigate" onSubmit={handleAlertAction} onClose={() => setActionAlert(null)} />
      )}

      {showExport && (
        <AdminExportModal
          title="Export Risk Data"
          filename="admin_risk"
          exportMethod={({ fmt }) => adminService.riskExport({ search, status: statusFilter, fmt })}
          onClose={() => setShowExport(false)}
        />
      )}
    </div>
  )
}
