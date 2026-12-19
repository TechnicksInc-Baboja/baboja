import { useState, useEffect, useCallback } from 'react'
import { adminService } from '../../services/adminService'
import WalletsHeader from './WalletsHeader'
import WalletsToolbar from './WalletsToolbar'
import WalletsTable from './WalletsTable'
import type { WalletRow } from './WalletsTable'
import WalletAnalytics from './WalletAnalytics'
import AdminExportModal from '../../components/AdminExportModal'
import './AdminWallets.css'

interface WalletsResponse {
  results: WalletRow[]
  count: number
}

export default function AdminWallets() {
  const [wallets, setWallets] = useState<WalletRow[]>([])
  const [analytics, setAnalytics] = useState<any>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [page, setPage] = useState(1)
  const [totalPages, setTotalPages] = useState(1)
  const [totalCount, setTotalCount] = useState(0)
  const [showExport, setShowExport] = useState(false)

  const fetchWallets = useCallback(async () => {
    setLoading(true); setError('')
    try {
      const params: any = { page }
      if (search.trim()) params.search = search.trim()
      if (statusFilter) params.status = statusFilter
      const data = await adminService.wallets(params) as WalletsResponse
      setWallets(data.results || [])
      setTotalPages(Math.ceil(data.count / 20) || 1)
      setTotalCount(data.count)
    } catch (e: any) {
      setError(e.message || 'Failed to load wallets')
    } finally { setLoading(false) }
  }, [page, search, statusFilter])

  const fetchAnalytics = useCallback(async () => {
    try {
      const data = await adminService.walletAnalytics()
      setAnalytics(data)
    } catch { /* analytics are non-critical */ }
  }, [])

  useEffect(() => { fetchWallets() }, [fetchWallets])
  useEffect(() => { fetchAnalytics() }, [fetchAnalytics])

  useEffect(() => { setPage(1) }, [search, statusFilter])

  return (
    <div className="ad-wl-container">
      <WalletsHeader analytics={analytics} />

      {error && <div className="ad-wl-error">{error}</div>}

      <WalletsToolbar
        search={search}
        onSearchChange={setSearch}
        statusFilter={statusFilter}
        onStatusFilterChange={setStatusFilter}
        onExport={() => setShowExport(true)}
      />

      {loading && wallets.length === 0 ? (
        <div className="ad-wl-loading"><div className="ad-wl-spinner" /> Loading wallets...</div>
      ) : (
        <>
          <WalletsTable wallets={wallets} />

          {totalPages > 1 && (
            <div className="ad-wl-pagination">
              <button className="ad-wl-page-btn" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>Previous</button>
              <span className="ad-wl-page-info">Page {page} of {totalPages} ({totalCount} wallets)</span>
              <button className="ad-wl-page-btn" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}>Next</button>
            </div>
          )}
        </>
      )}

      <WalletAnalytics data={analytics} />

      {showExport && (
        <AdminExportModal
          title="Export Wallets"
          filename="admin_wallets"
          exportMethod={({ fmt }) => adminService.walletsExport({ search, status: statusFilter, fmt })}
          onClose={() => setShowExport(false)}
        />
      )}
    </div>
  )
}
