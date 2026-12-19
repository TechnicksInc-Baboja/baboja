import { useState, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import { Plus, RefreshCw, Inbox, List, LayoutGrid } from 'lucide-react'
import { buyerRequestService } from '../../services'
import { ROUTES, PAGE_SIZE } from '../../utils/constants'
import { togglePaused as toggleSharedPaused } from '../../services/pausedRequests'
import Pagination from '../../components/Pagination'
import ConfirmModal from '../../components/ConfirmModal'
import OwnerPostCard, { OwnerPostCardSkeleton } from './OwnerPostCard'
import { useRightPanel } from '../../context/RightPanelContext'

const ABOUT_REQUESTS_CONTENT = (
  <div className="br-side-card">
    <h3 className="br-side-title">About Requests</h3>
    <p className="br-side-text">
      Buyer requests let you describe what you need. Sellers will submit offers
      based on your requirements, budget, and timeline.
    </p>
  </div>
)

export default function BuyerRequestsPage() {
  const nav = useNavigate()
  const [data, setData] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [currentPage, setCurrentPage] = useState(1)
  const [totalCount, setTotalCount] = useState(0)
  const [totalPages, setTotalPages] = useState(0)
  const [viewMode, setViewMode] = useState('list')
  const [deleteTarget, setDeleteTarget] = useState(null)
  const [deleteError, setDeleteError] = useState(null)

  const fetchList = useCallback(async (page = 1) => {
    setLoading(true); setError(null)
    window.__brStatusCache = {}
    try {
      const res = await buyerRequestService.list({ page, page_size: PAGE_SIZE, buyer: 'me' })
      const items = Array.isArray(res) ? res : (res.results ?? [])
      setData(items)
      if (!Array.isArray(res)) {
        setTotalCount(res.count ?? items.length)
        setTotalPages(Math.ceil((res.count ?? items.length) / PAGE_SIZE))
      } else {
        setTotalCount(items.length)
        setTotalPages(Math.ceil(items.length / PAGE_SIZE))
      }
    } catch (err) {
      setData([])
      setTotalCount(0)
      setTotalPages(0)
      setError(err?.data?.detail || err?.message || 'Could not load your posts. Please try again.')
    } finally { setLoading(false) }
  }, [])

  useEffect(() => { fetchList(currentPage) }, [fetchList, currentPage])

  const handlePageChange = (page) => {
    setCurrentPage(page)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const handleDelete = useCallback(async (id) => {
    try {
      await buyerRequestService.delete(id)
      setData((prev) => prev.filter((r) => r.id !== id))
      setDeleteTarget(null)
      setDeleteError(null)
    } catch (err) {
      setDeleteError(err?.response?.data?.detail || err?.message || 'Failed to delete. The request may have active offers.')
    }
  }, [])

  const handleTogglePause = useCallback(async (id, currentlyPublic) => {
    const next = !currentlyPublic
    setData((prev) => prev.map((r) => r.id === id ? { ...r, is_public: next } : r))
    toggleSharedPaused(id)
    try {
      await buyerRequestService.update(id, { is_public: next })
    } catch (err) { console.error('Toggle pause failed:', err) }
  }, [])

  const handleEdit = useCallback((id) => {
    nav(`/buyer-requests/${id}`, { state: { autoEdit: true } })
  }, [nav])

  const { setPanelContent } = useRightPanel()

  useEffect(() => {
    setPanelContent(ABOUT_REQUESTS_CONTENT, 'page-right--panels', 'About Requests')
    return () => setPanelContent(null)
  }, [setPanelContent])

  return (
    <>
      <div className="page-left">
        <div className="br-page">
          <div className="br-page-header">
            <div>
              <h2 className="br-page-title">My Posts</h2>
              <p className="br-page-subtitle">Manage your posted demands.</p>
            </div>
            <div className="br-header-actions">
              <div className="br-view-toggle">
                <button
                  className={`br-view-btn${viewMode === 'list' ? ' br-view-btn--active' : ''}`}
                  onClick={() => setViewMode('list')}
                  title="List view"
                >
                  <List size={17} />
                </button>
                <button
                  className={`br-view-btn${viewMode === 'grid' ? ' br-view-btn--active' : ''}`}
                  onClick={() => setViewMode('grid')}
                  title="Grid view"
                >
                  <LayoutGrid size={17} />
                </button>
              </div>
              <button className="br-create-btn" onClick={() => nav(ROUTES.CREATE_BUYER_REQUEST)}>
                <Plus size={16} strokeWidth={2.5} />
                New Request
              </button>
            </div>
          </div>

          {loading && (
            <div className={`opc-skeleton-grid${viewMode === 'grid' ? ' opc-skeleton-grid--cols' : ''}`}>
              {[1,2,3,4,5,6].map((n) => (
                <OwnerPostCardSkeleton key={n} />
              ))}
            </div>
          )}

          {error && (
            <div className="br-error">
              <p>{error}</p>
              <button className="br-retry-btn" onClick={() => fetchList(currentPage)}>
                <RefreshCw size={14} /> Retry
              </button>
            </div>
          )}

          {!loading && !error && data.length === 0 && (
            <div className="br-empty">
              <div className="br-empty-icon"><Inbox size={32} strokeWidth={1.5} /></div>
              <h3>No requests yet</h3>
              <p>Create your first buyer request to start receiving offers from sellers.</p>
              <button className="br-empty-btn" onClick={() => nav(ROUTES.CREATE_BUYER_REQUEST)}>
                <Plus size={15} /> Create Request
              </button>
            </div>
          )}

          {!loading && !error && data.length > 0 && (
            <>
              <div className={`opc-grid${viewMode === 'grid' ? ' opc-grid--cols' : ''}`}>
                {data.map((d, i) => (
                  <OwnerPostCard
                    key={d.id}
                    post={d}
                    index={i}
                    onEdit={handleEdit}
                    onDelete={() => setDeleteTarget(d.id)}
                    onTogglePause={handleTogglePause}
                  />
                ))}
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

      <ConfirmModal
        open={!!deleteTarget}
        title="Delete Request"
        message="Are you sure you want to delete this request? This action cannot be undone. All associated offers will also be removed."
        confirmLabel="Delete"
        cancelLabel="Cancel"
        variant="danger"
        onConfirm={() => handleDelete(deleteTarget)}
        onCancel={() => { setDeleteTarget(null); setDeleteError(null) }}
        error={deleteError}
      />
    </>
  )
}