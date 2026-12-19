import { useState, useEffect, useCallback } from 'react'
import { adminService } from '../../services/adminService'
import DisputesHeader from './DisputesHeader'
import DisputesToolbar from './DisputesToolbar'
import DisputesTable from './DisputesTable'
import type { DisputeRow } from './DisputesTable'
import AdminExportModal from '../../components/AdminExportModal'
import './AdminDisputes.css'

interface DisputesResponse {
  results: DisputeRow[]
  count: number
}

export default function AdminDisputes() {
  const [disputes, setDisputes] = useState<DisputeRow[]>([])
  const [totalDisputes, setTotalDisputes] = useState(0)
  const [statusDistribution, setStatusDistribution] = useState<Record<string, number>>({})
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [priorityFilter, setPriorityFilter] = useState('')
  const [page, setPage] = useState(1)
  const [totalPages, setTotalPages] = useState(1)
  const [totalCount, setTotalCount] = useState(0)
  const [showExport, setShowExport] = useState(false)

  const fetchDisputes = useCallback(async () => {
    setLoading(true); setError('')
    try {
      const params: any = { page }
      if (search.trim()) params.search = search.trim()
      if (statusFilter) params.status = statusFilter
      if (priorityFilter) params.priority = priorityFilter
      const data = await adminService.disputes(params) as DisputesResponse
      setDisputes(data.results || [])
      setTotalPages(Math.ceil(data.count / 20) || 1)
      setTotalCount(data.count)
    } catch (e: any) {
      setError(e.message || 'Failed to load disputes')
    } finally { setLoading(false) }
  }, [page, search, statusFilter, priorityFilter])

  const fetchAnalytics = useCallback(async () => {
    try {
      const data = await adminService.disputeAnalytics() as { total_disputes: number; status_distribution: Record<string, number> }
      setTotalDisputes(data.total_disputes)
      setStatusDistribution(data.status_distribution || {})
    } catch { /* analytics are non-critical */ }
  }, [])

  useEffect(() => { fetchDisputes() }, [fetchDisputes])
  useEffect(() => { fetchAnalytics() }, [fetchAnalytics])
  useEffect(() => { setPage(1) }, [search, statusFilter, priorityFilter])

  return (
    <div className="ad-rd-container">
      <DisputesHeader totalDisputes={totalDisputes} statusDistribution={statusDistribution} onStatusFilter={setStatusFilter} />

      {error && <div className="ad-rd-error">{error}</div>}

      <DisputesToolbar
        search={search}
        onSearchChange={setSearch}
        statusFilter={statusFilter}
        onStatusFilterChange={setStatusFilter}
        priorityFilter={priorityFilter}
        onPriorityFilterChange={setPriorityFilter}
        onExport={() => setShowExport(true)}
      />

      {loading && disputes.length === 0 ? (
        <div className="ad-rd-loading"><div className="ad-rd-spinner" /> Loading disputes...</div>
      ) : (
        <>
          <DisputesTable disputes={disputes} />

          {totalPages > 1 && (
            <div className="ad-rd-pagination">
              <button className="ad-rd-page-btn" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>Previous</button>
              <span className="ad-rd-page-info">Page {page} of {totalPages} ({totalCount} disputes)</span>
              <button className="ad-rd-page-btn" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}>Next</button>
            </div>
          )}
        </>
      )}

      {showExport && (
        <AdminExportModal
          title="Export Disputes"
          filename="admin_disputes"
          exportMethod={({ fmt }) => adminService.disputesExport({ search, status: statusFilter, priority: priorityFilter, fmt })}
          onClose={() => setShowExport(false)}
        />
      )}
    </div>
  )
}
