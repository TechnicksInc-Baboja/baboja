import { useState, useEffect, useCallback } from 'react'
import { adminService } from '../../services/adminService'
import OffersHeader from './OffersHeader'
import OffersToolbar from './OffersToolbar'
import OffersTable from './OffersTable'
import type { OfferRow } from './OffersTable'
import AdminExportModal from '../../components/AdminExportModal'
import './AdminOffers.css'

interface OffersResponse {
  results: OfferRow[]
  count: number
}

export default function AdminOffers() {
  const [offers, setOffers] = useState<OfferRow[]>([])
  const [totalOffers, setTotalOffers] = useState(0)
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

  const fetchOffers = useCallback(async () => {
    setLoading(true); setError('')
    try {
      const params: any = { page }
      if (search.trim()) params.search = search.trim()
      if (moderationFilter) params.moderation_status = moderationFilter
      if (statusFilter) params.status = statusFilter
      const data = await adminService.offers(params) as OffersResponse
      setOffers(data.results || [])
      setTotalPages(Math.ceil(data.count / 20) || 1)
      setTotalCount(data.count)
    } catch (e: any) {
      setError(e.message || 'Failed to load offers')
    } finally { setLoading(false) }
  }, [page, search, moderationFilter, statusFilter])

  const fetchAnalytics = useCallback(async () => {
    try {
      const data = await adminService.offerAnalytics() as { total_offers: number; moderation_distribution: Record<string, number> }
      setTotalOffers(data.total_offers)
      setModerationDistribution(data.moderation_distribution || {})
    } catch { /* analytics are non-critical */ }
  }, [])

  useEffect(() => { fetchOffers() }, [fetchOffers])
  useEffect(() => { fetchAnalytics() }, [fetchAnalytics])
  useEffect(() => { setPage(1) }, [search, moderationFilter, statusFilter])

  return (
    <div className="ad-of-container">
      <OffersHeader totalOffers={totalOffers} moderationDistribution={moderationDistribution} onModerationFilter={setModerationFilter} />

      {error && <div className="ad-of-error">{error}</div>}

      <OffersToolbar
        search={search}
        onSearchChange={setSearch}
        moderationFilter={moderationFilter}
        onModerationFilterChange={setModerationFilter}
        statusFilter={statusFilter}
        onStatusFilterChange={setStatusFilter}
        onExport={() => setShowExport(true)}
      />

      {loading && offers.length === 0 ? (
        <div className="ad-of-loading"><div className="ad-of-spinner" /> Loading offers...</div>
      ) : (
        <>
          <OffersTable offers={offers} />

          {totalPages > 1 && (
            <div className="ad-of-pagination">
              <button className="ad-of-page-btn" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>Previous</button>
              <span className="ad-of-page-info">Page {page} of {totalPages} ({totalCount} offers)</span>
              <button className="ad-of-page-btn" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}>Next</button>
            </div>
          )}
        </>
      )}

      {showExport && (
        <AdminExportModal
          title="Export Offers"
          filename="admin_offers"
          exportMethod={({ fmt }) => adminService.offersExport({ search, moderation_status: moderationFilter, status: statusFilter, fmt })}
          onClose={() => setShowExport(false)}
        />
      )}
    </div>
  )
}
