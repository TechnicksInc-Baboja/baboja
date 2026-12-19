import { useState, useEffect, useCallback } from 'react'
import { adminService } from '../../services/adminService'
import DemandsHeader from './DemandsHeader'
import DemandsToolbar from './DemandsToolbar'
import DemandsTable from './DemandsTable'
import type { DemandRow } from './DemandsTable'
import AdminExportModal from '../../components/AdminExportModal'
import './AdminDemands.css'

interface DemandsResponse {
  results: DemandRow[]
  count: number
}

export default function AdminDemands() {
  const [demands, setDemands] = useState<DemandRow[]>([])
  const [totalDemands, setTotalDemands] = useState(0)
  const [moderationDistribution, setModerationDistribution] = useState<Record<string, number>>({})
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const [search, setSearch] = useState('')
  const [moderationFilter, setModerationFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [page, setPage] = useState(1)
  const [totalPages, setTotalPages] = useState(1)
  const [totalCount, setTotalCount] = useState(0)
  const [showExport, setShowExport] = useState(false)

  const fetchDemands = useCallback(async () => {
    setLoading(true); setError('')
    try {
      const params: any = { page }
      if (search.trim()) params.search = search.trim()
      if (moderationFilter) params.moderation_status = moderationFilter
      if (statusFilter) params.status = statusFilter
      const data = await adminService.demands(params) as DemandsResponse
      setDemands(data.results || [])
      setTotalPages(Math.ceil(data.count / 20) || 1)
      setTotalCount(data.count)
    } catch (e: any) {
      setError(e.message || 'Failed to load demands')
    } finally { setLoading(false) }
  }, [page, search, moderationFilter, statusFilter])

  const fetchAnalytics = useCallback(async () => {
    try {
      const data = await adminService.demandAnalytics() as { total_demands: number; moderation_distribution: Record<string, number> }
      setTotalDemands(data.total_demands)
      setModerationDistribution(data.moderation_distribution || {})
    } catch { /* analytics are non-critical */ }
  }, [])

  useEffect(() => { fetchDemands() }, [fetchDemands])
  useEffect(() => { fetchAnalytics() }, [fetchAnalytics])
  useEffect(() => { setPage(1) }, [search, moderationFilter, statusFilter])

  return (
    <div className="ad-dm-container">
      <DemandsHeader totalDemands={totalDemands} moderationDistribution={moderationDistribution} onModerationFilter={setModerationFilter} />

      {error && <div className="ad-dm-error">{error}</div>}

      <DemandsToolbar
        search={search}
        onSearchChange={setSearch}
        moderationFilter={moderationFilter}
        onModerationFilterChange={setModerationFilter}
        statusFilter={statusFilter}
        onStatusFilterChange={setStatusFilter}
        onExport={() => setShowExport(true)}
      />

      {loading && demands.length === 0 ? (
        <div className="ad-dm-loading"><div className="ad-dm-spinner" /> Loading demands...</div>
      ) : (
        <>
          <DemandsTable demands={demands} />

          {totalPages > 1 && (
            <div className="ad-dm-pagination">
              <button className="ad-dm-page-btn" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>Previous</button>
              <span className="ad-dm-page-info">Page {page} of {totalPages} ({totalCount} demands)</span>
              <button className="ad-dm-page-btn" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}>Next</button>
            </div>
          )}
        </>
      )}

      {showExport && (
        <AdminExportModal
          title="Export Demands"
          filename="admin_demands"
          exportMethod={({ fmt }) => adminService.demandsExport({ search, moderation_status: moderationFilter, status: statusFilter, fmt })}
          onClose={() => setShowExport(false)}
        />
      )}
    </div>
  )
}
