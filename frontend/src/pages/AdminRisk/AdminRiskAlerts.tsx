import { useState, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'
import { adminService } from '../../services/adminService'
import AlertsFeed from './AlertsFeed'
import RiskActionModal from './RiskActionModal'
import './AdminRisk.css'

interface Alert {
  id: number; user_email: string | null; user_name: string | null
  title: string; description: string; severity: string; status: string; created_at: string
}

export default function AdminRiskAlerts() {
  const nav = useNavigate()
  const [alerts, setAlerts] = useState<Alert[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [page, setPage] = useState(1)
  const [totalPages, setTotalPages] = useState(1)
  const [severityFilter, setSeverityFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [actionAlert, setActionAlert] = useState<Alert | null>(null)

  const fetchAlerts = useCallback(async () => {
    setLoading(true)
    try {
      const params: any = { page, page_size: 20 }
      if (severityFilter) params.severity = severityFilter
      if (statusFilter) params.status = statusFilter
      const data: any = await adminService.riskAlerts(params)
      setAlerts(data.results || [])
      setTotalPages(Math.ceil(data.count / 20) || 1)
    } catch (e: any) {
      setError(e.message || 'Failed to load alerts')
    } finally { setLoading(false) }
  }, [page, severityFilter, statusFilter])

  useEffect(() => { fetchAlerts() }, [fetchAlerts])
  useEffect(() => { setPage(1) }, [severityFilter, statusFilter])

  const handleAlertAction = useCallback(async (note: string) => {
    if (!actionAlert) return
    try {
      await adminService.riskAlertAction(actionAlert.id, 'acknowledge', { note })
      setActionAlert(null)
      await fetchAlerts()
    } catch (e: any) {
      setError(e.message || 'Failed to update alert')
    }
  }, [actionAlert, fetchAlerts])

  return (
    <div className="risk-container">
      <button className="risk-back-btn" onClick={() => nav('/admin/risk')}><ArrowLeft size={14} /> Back to Risk Dashboard</button>
      {error && <div className="risk-error">{error}</div>}

      <div className="risk-table-wrap">
        <div className="risk-toolbar">
          <select className="risk-filter" value={severityFilter} onChange={(e) => setSeverityFilter(e.target.value)}>
            <option value="">All Severities</option>
            <option value="critical">Critical</option>
            <option value="high">High</option>
            <option value="medium">Medium</option>
            <option value="low">Low</option>
          </select>
          <select className="risk-filter" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
            <option value="">All Statuses</option>
            <option value="open">Open</option>
            <option value="acknowledged">Acknowledged</option>
            <option value="resolved">Resolved</option>
            <option value="dismissed">Dismissed</option>
          </select>
        </div>

        {loading && alerts.length === 0 ? (
          <div className="risk-loading"><div className="risk-spinner" /> Loading alerts...</div>
        ) : (
          <>
            <AlertsFeed alerts={alerts} onAction={setActionAlert} />
            {alerts.length === 0 && !loading && <div className="risk-empty">No alerts found.</div>}
            {totalPages > 1 && (
              <div className="risk-pagination">
                <button className="risk-page-btn" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button>
                <span className="risk-page-info">Page {page} of {totalPages}</span>
                <button className="risk-page-btn" disabled={page >= totalPages} onClick={() => setPage(page + 1)}>Next</button>
              </div>
            )}
          </>
        )}
      </div>

      {actionAlert && (
        <RiskActionModal action="investigate" onSubmit={handleAlertAction} onClose={() => setActionAlert(null)} />
      )}
    </div>
  )
}
