import { useState, useEffect, useCallback, useRef } from 'react'
import { adminService } from '../../services/adminService'
import AuditLogHeader from './AuditLogHeader'
import AuditLogToolbar from './AuditLogToolbar'
import AuditLogTable from './AuditLogTable'
import AuditLogTimeline from './AuditLogTimeline'
import AuditLogDetail from './AuditLogDetail'
import AuditLogExport from './AuditLogExport'
import './AdminAuditLog.css'

export interface AuditLogEntry {
  id: number
  actor: number | null
  actor_email: string
  actor_name: string
  target_user: number | null
  target_email: string
  target_name: string
  resource_type: string
  resource_id: number | null
  resource_ref: string
  action: string
  action_group: string
  description: string
  details: Record<string, any>
  status: string
  ip_address: string | null
  user_agent: string
  created_at: string
}

export interface AuditLogStats {
  total: number
  today_count: number
  group_counts: Record<string, number>
}

const INITIAL_FILTERS = {
  search: '',
  action_group: '',
  action: '',
  status: '',
  date_from: '',
  date_to: '',
}

export default function AdminAuditLog() {
  const [logs, setLogs] = useState<AuditLogEntry[]>([])
  const [stats, setStats] = useState<AuditLogStats | null>(null)
  const [page, setPage] = useState(1)
  const [totalPages, setTotalPages] = useState(1)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [filters, setFilters] = useState(INITIAL_FILTERS)
  const [viewMode, setViewMode] = useState<'table' | 'timeline'>('table')
  const [selectedLog, setSelectedLog] = useState<AuditLogEntry | null>(null)
  const [exportOpen, setExportOpen] = useState(false)
  const searchRef = useRef(filters.search)

  const fetchLogs = useCallback(async (p: number, f: typeof filters) => {
    setLoading(true); setError('')
    try {
      const params: any = { page: p }
      if (f.search) params.search = f.search
      if (f.action_group) params.action_group = f.action_group
      if (f.action) params.action = f.action
      if (f.status) params.status = f.status
      if (f.date_from) params.date_from = f.date_from
      if (f.date_to) params.date_to = f.date_to
      const data = await adminService.auditLog(params) as any
      setLogs(data.results || [])
      setTotalPages(Math.ceil(data.count / 20) || 1)
    } catch (e: any) {
      setError(e.message || 'Failed to load audit log')
    } finally { setLoading(false) }
  }, [])

  const fetchStats = useCallback(async () => {
    try { setStats(await adminService.auditLogStats() as AuditLogStats) } catch { /* ignore */ }
  }, [])

  useEffect(() => { fetchStats() }, [fetchStats])

  useEffect(() => {
    const timer = setTimeout(() => {
      if (searchRef.current !== filters.search) {
        searchRef.current = filters.search
        setPage(1)
        fetchLogs(1, filters)
        return
      }
    }, 300)
    return () => clearTimeout(timer)
  }, [filters, fetchLogs])

  // Search is deliberately excluded below: it is debounced by the effect
  // above, so reacting to it here would fire a request on every keystroke.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { fetchLogs(page, filters) }, [page,
    filters.action_group, filters.action, filters.status,
    filters.date_from, filters.date_to, fetchLogs])

  const handleFilterChange = (f: typeof filters) => { setFilters(f); setPage(1) }

  return (
    <div className="aa-container">
      <AuditLogHeader stats={stats} />
      <AuditLogToolbar
        filters={filters}
        onChange={handleFilterChange}
        viewMode={viewMode}
        onViewModeChange={setViewMode}
        onExport={() => setExportOpen(true)}
      />
      {error && <div className="aa-error">{error}</div>}
      {loading && logs.length === 0 ? (
        <div className="aa-loading"><div className="aa-spinner" /> Loading audit log...</div>
      ) : viewMode === 'table' ? (
        <AuditLogTable logs={logs} onSelect={setSelectedLog} />
      ) : (
        <AuditLogTimeline logs={logs} onSelect={setSelectedLog} />
      )}
      {totalPages > 1 && (
        <div className="aa-pagination">
          <button className="aa-page-btn" disabled={page <= 1} onClick={() => setPage(page - 1)}>‹</button>
          {Array.from({ length: Math.min(totalPages, 5) }).map((_, i) => {
            const start = Math.max(1, page - 2)
            const pg = start + i
            if (pg > totalPages) return null
            return <button key={pg} className={`aa-page-btn ${pg === page ? 'aa-page-btn--active' : ''}`} onClick={() => setPage(pg)}>{pg}</button>
          })}
          <span className="aa-page-info">of {totalPages}</span>
          <button className="aa-page-btn" disabled={page >= totalPages} onClick={() => setPage(page + 1)}>›</button>
        </div>
      )}
      {selectedLog && <AuditLogDetail log={selectedLog} onClose={() => setSelectedLog(null)} />}
      {exportOpen && <AuditLogExport filters={filters} onClose={() => setExportOpen(false)} />}
    </div>
  )
}
