import { useState, useEffect, useCallback } from 'react'
import { adminService } from '../../services/adminService'
import EscrowsHeader from './EscrowsHeader'
import EscrowsToolbar from './EscrowsToolbar'
import EscrowsTable from './EscrowsTable'
import type { EscrowRow } from './EscrowsTable'
import AdminExportModal from '../../components/AdminExportModal'
import './AdminEscrows.css'

interface EscrowsResponse {
  results: EscrowRow[]
  count: number
}

export default function AdminEscrows() {
  const [escrows, setEscrows] = useState<EscrowRow[]>([])
  const [totalEscrows, setTotalEscrows] = useState(0)
  const [totalVolume, setTotalVolume] = useState('0')
  const [averageAmount, setAverageAmount] = useState('0')
  const [statusDistribution, setStatusDistribution] = useState<Record<string, number>>({})
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [page, setPage] = useState(1)
  const [totalPages, setTotalPages] = useState(1)
  const [totalCount, setTotalCount] = useState(0)
  const [showExport, setShowExport] = useState(false)

  const fetchEscrows = useCallback(async () => {
    setLoading(true); setError('')
    try {
      const params: any = { page }
      if (search.trim()) params.search = search.trim()
      if (statusFilter) params.status = statusFilter
      const data = await adminService.escrows(params) as EscrowsResponse
      setEscrows(data.results || [])
      setTotalPages(Math.ceil(data.count / 20) || 1)
      setTotalCount(data.count)
    } catch (e: any) {
      setError(e.message || 'Failed to load escrows')
    } finally { setLoading(false) }
  }, [page, search, statusFilter])

  const fetchAnalytics = useCallback(async () => {
    try {
      const data = await adminService.escrowAnalytics() as { total_escrows: number; total_volume: string; average_amount: string; status_distribution: Record<string, number> }
      setTotalEscrows(data.total_escrows)
      setTotalVolume(data.total_volume)
      setAverageAmount(data.average_amount)
      setStatusDistribution(data.status_distribution || {})
    } catch { /* analytics are non-critical */ }
  }, [])

  useEffect(() => { fetchEscrows() }, [fetchEscrows])
  useEffect(() => { fetchAnalytics() }, [fetchAnalytics])
  useEffect(() => { setPage(1) }, [search, statusFilter])

  return (
    <div className="ad-es-container">
      <EscrowsHeader totalEscrows={totalEscrows} totalVolume={totalVolume} averageAmount={averageAmount} statusDistribution={statusDistribution} onStatusFilter={setStatusFilter} />

      {error && <div className="ad-es-error">{error}</div>}

      <EscrowsToolbar
        search={search}
        onSearchChange={setSearch}
        statusFilter={statusFilter}
        onStatusFilterChange={setStatusFilter}
        onExport={() => setShowExport(true)}
      />

      {loading && escrows.length === 0 ? (
        <div className="ad-es-loading"><div className="ad-es-spinner" /> Loading escrows...</div>
      ) : (
        <>
          <EscrowsTable escrows={escrows} />

          {totalPages > 1 && (
            <div className="ad-es-pagination">
              <button className="ad-es-page-btn" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>Previous</button>
              <span className="ad-es-page-info">Page {page} of {totalPages} ({totalCount} escrows)</span>
              <button className="ad-es-page-btn" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}>Next</button>
            </div>
          )}
        </>
      )}

      {showExport && (
        <AdminExportModal
          title="Export Escrows"
          filename="admin_escrows"
          exportMethod={({ fmt }) => adminService.escrowsExport({ search, status: statusFilter, fmt })}
          onClose={() => setShowExport(false)}
        />
      )}
    </div>
  )
}
