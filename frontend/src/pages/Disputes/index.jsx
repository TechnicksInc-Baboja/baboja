import { useState, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import { Calendar, ArrowRight, RefreshCw, Scale } from 'lucide-react'
import { disputeService } from '../../services'
import Pagination from '../../components/Pagination'
import { PAGE_SIZE } from '../../utils/constants'
import { useRightPanel } from '../../context/RightPanelContext'

const DISPUTE_STATUS_STYLES = {
  open:      { bg: '#FEF2F2', color: '#DC2626', label: 'Open' },
  reviewing: { bg: '#FFFBEB', color: '#D97706', label: 'Reviewing' },
  resolved:  { bg: '#F0FDF4', color: '#16A34A', label: 'Resolved' },
  rejected:  { bg: '#F1F5F9', color: '#64748B', label: 'Rejected' },
}

function formatDate(dateStr) {
  if (!dateStr) return ''
  const d = new Date(dateStr)
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
}

const DISPUTE_PROCESS_CONTENT = (
  <div className="br-side-card">
    <h3 className="br-side-title">Dispute Process</h3>
    <p className="br-side-text">
      Disputes can be opened when an escrow is funded or locked. Once opened, the funds are frozen
      and an admin will review the case. Both parties can submit evidence. The admin may release funds
      to the seller, refund the buyer, or split the amount between both parties.
    </p>
  </div>
)

export default function DisputesPage() {
  const nav = useNavigate()
  const { setPanelContent } = useRightPanel()

  useEffect(() => {
    setPanelContent(DISPUTE_PROCESS_CONTENT, 'page-right--panels', 'Dispute Process')
    return () => setPanelContent(null)
  }, [setPanelContent])
  const [disputes, setDisputes] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [currentPage, setCurrentPage] = useState(1)
  const [totalCount, setTotalCount] = useState(0)
  const [totalPages, setTotalPages] = useState(0)

  const fetchDisputes = useCallback(async (page = 1) => {
    setLoading(true); setError(null)
    try {
      const res = await disputeService.list({ page, page_size: PAGE_SIZE })
      const items = Array.isArray(res) ? res : (res.results ?? [])
      setDisputes(items)
      if (!Array.isArray(res)) {
        setTotalCount(res.count ?? items.length)
        setTotalPages(Math.ceil((res.count ?? items.length) / PAGE_SIZE))
      } else {
        setTotalCount(items.length)
        setTotalPages(Math.ceil(items.length / PAGE_SIZE))
      }
    } catch (err) {
      console.warn('Failed to load disputes:', err.message)
      setError(err?.message ?? 'Failed to load disputes')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { fetchDisputes(currentPage) }, [currentPage, fetchDisputes])

  const handlePageChange = (page) => {
    setCurrentPage(page)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  return (
    <>
      <div className="page-left">
        <div className="od-page">
          <div className="br-page-header">
            <div>
              <h2 className="br-page-title">Disputes</h2>
              <p className="br-page-subtitle">Manage disputes and track resolution status.</p>
            </div>
          </div>

          {loading ? (
            <div className="br-loading" style={{ padding: 40 }}><div className="br-spinner" /><span>Loading disputes…</span></div>
          ) : error ? (
            <div className="br-error" style={{ padding: 40 }}>
              <p>{error}</p>
              <button className="br-retry-btn" onClick={() => fetchDisputes(currentPage)}><RefreshCw size={14} /> Retry</button>
            </div>
          ) : !disputes || disputes.length === 0 ? (
            <div className="br-empty">
              <div className="br-empty-icon"><Scale size={32} strokeWidth={1.5} /></div>
              <h3>No disputes</h3>
              <p>Disputes will appear here when opened.</p>
            </div>
          ) : (
            <>
              <div className="od-list">
                {disputes.map((d) => {
                  const ds = DISPUTE_STATUS_STYLES[d.status] ?? DISPUTE_STATUS_STYLES.open
                  return (
                    <div key={d.id} className="od-card" onClick={() => nav(`/disputes/${d.id}`)}>
                      <div className="od-card-top">
                        <h3 className="od-card-title">Dispute #{d.id} — Order #{d.order}</h3>
                        <span className="br-badge" style={{ background: ds.bg, color: ds.color }}>
                          {ds.label}
                        </span>
                      </div>
                      <p style={{ margin: '4px 0', fontSize: 13, color: '#666' }}>{d.reason}</p>
                      <div className="od-card-meta">
                        <span><Calendar size={11} /> {formatDate(d.created_at)}</span>
                        <span className="od-view-link">View Details <ArrowRight size={12} /></span>
                      </div>
                    </div>
                  )
                })}
              </div>
              <Pagination
                currentPage={currentPage}
                totalPages={totalPages}
                totalCount={totalCount}
                pageSize={PAGE_SIZE}
                loading={loading}
                onPageChange={handlePageChange}
              />
            </>
          )}
        </div>
      </div>
    </>
  )
}
