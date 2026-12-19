import { useState, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowLeft, Activity } from 'lucide-react'
import { adminService } from '../../services/adminService'
import './AdminRisk.css'

interface ActivityLog {
  id: number; action: string; performed_by_email: string | null; note: string; created_at: string
}

export default function AdminRiskActivity() {
  const nav = useNavigate()
  const [activities, setActivities] = useState<ActivityLog[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [page, setPage] = useState(1)
  const [totalPages, setTotalPages] = useState(1)

  const fetchActivity = useCallback(async () => {
    setLoading(true)
    try {
      const params: any = { page, page_size: 20 }
      const data: any = await adminService.riskActivityLog(params)
      setActivities(data.results || [])
      setTotalPages(Math.ceil(data.count / 20) || 1)
    } catch (e: any) {
      setError(e.message || 'Failed to load activity log')
    } finally { setLoading(false) }
  }, [page])

  useEffect(() => { fetchActivity() }, [fetchActivity])

  return (
    <div className="risk-container">
      <button className="risk-back-btn" onClick={() => nav('/admin/risk')}><ArrowLeft size={14} /> Back to Risk Dashboard</button>
      {error && <div className="risk-error">{error}</div>}

      <div className="risk-section">
        <div className="risk-section-header">
          <h2><Activity size={15} /> Activity Log ({activities.length})</h2>
        </div>
        <div className="risk-activity-list" style={{ maxHeight: 'none' }}>
          {loading && activities.length === 0 ? (
            <div className="risk-loading"><div className="risk-spinner" /> Loading activity...</div>
          ) : activities.length === 0 ? (
            <div className="risk-empty">No activity recorded.</div>
          ) : activities.map((log) => (
            <div key={log.id} className="risk-activity-item">
              <div className="risk-activity-action">{log.action.replace(/_/g, ' ')}</div>
              {log.note && <div className="risk-activity-note">{log.note}</div>}
              <div className="risk-activity-meta">by {log.performed_by_email || 'System'} · {new Date(log.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</div>
            </div>
          ))}
        </div>
        {totalPages > 1 && (
          <div className="risk-pagination">
            <button className="risk-page-btn" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button>
            <span className="risk-page-info">Page {page} of {totalPages}</span>
            <button className="risk-page-btn" disabled={page >= totalPages} onClick={() => setPage(page + 1)}>Next</button>
          </div>
        )}
      </div>
    </div>
  )
}
