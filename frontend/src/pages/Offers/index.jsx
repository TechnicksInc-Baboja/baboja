import { useState, useEffect } from 'react'
import { RefreshCw, Inbox, List, LayoutGrid } from 'lucide-react'
import { offersService } from '../../services'
import { PAGE_SIZE } from '../../utils/constants'
import Pagination from '../../components/Pagination'
import OwnerOfferCard, { OwnerOfferCardSkeleton } from './OwnerOfferCard'
import { useRightPanel } from '../../context/RightPanelContext'

const DEMO_OFFERS = [
  {
    id: 1, buyer_request: 1, buyer_request_title: 'Ergonomic office chair – mesh back, adjustable arms',
    offered_price: '375.00', delivery_days: 10, status: 'pending',
    message: 'I can supply high-quality mesh back chairs with adjustable arms. 2-year warranty included.',
    created_at: '2026-06-21T09:00:00Z',
    seller_profile: { business_name: 'TechSupplyCo', first_name: 'John', last_name: 'Doe', email: 'john@example.com', overall_rating: 4.7, total_reviews: 128, verification_status: 'verified', avatar: null },
  },
  {
    id: 2, buyer_request: 2, buyer_request_title: 'MacBook Pro M2 – Space Gray, 16GB RAM',
    offered_price: '1750.00', delivery_days: 5, status: 'accepted',
    message: 'Brand new sealed box. Available immediately.',
    created_at: '2026-06-20T14:00:00Z',
    seller_profile: { business_name: 'GadgetHub NG', first_name: 'Sarah', last_name: 'Smith', email: 'sarah@example.com', overall_rating: 4.5, total_reviews: 89, verification_status: 'verified', avatar: null },
  },
  {
    id: 3, buyer_request: 1, buyer_request_title: 'Ergonomic office chair – mesh back, adjustable arms',
    offered_price: '420.00', delivery_days: 7, status: 'rejected',
    message: 'Premium ergonomic chair with lumbar support. White-glove delivery included.',
    created_at: '2026-06-19T11:00:00Z',
    seller_profile: { business_name: 'FurniturePro', first_name: 'Mike', last_name: 'Johnson', email: 'mike@example.com', overall_rating: 4.2, total_reviews: 56, verification_status: 'pending', avatar: null },
  },
  {
    id: 4, buyer_request: 3, buyer_request_title: 'Custom print order – Mizco Printing Limited',
    offered_price: '950.00', delivery_days: 14, status: 'pending',
    message: 'Full-color A5 flyers on 170gsm gloss paper. Design file will be provided.',
    created_at: '2026-06-18T08:00:00Z',
    seller_profile: { business_name: 'PrintMaster Ltd', first_name: 'Alice', last_name: 'Wang', email: 'alice@example.com', overall_rating: 4.8, total_reviews: 203, verification_status: 'verified', avatar: null },
  },
]

export default function OffersPage() {
  const [data, setData] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [currentPage, setCurrentPage] = useState(1)
  const [totalCount, setTotalCount] = useState(0)
  const [totalPages, setTotalPages] = useState(0)
  const [isDemo, setIsDemo] = useState(false)
  const [viewMode, setViewMode] = useState('list')

  const fetchList = async (page = 1) => {
    setLoading(true); setError(null); setIsDemo(false)
    try {
      const res = await offersService.list({ page, page_size: PAGE_SIZE })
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
      console.warn('Offers API unavailable, showing demo data:', err.message)
      const total = DEMO_OFFERS.length
      setTotalCount(total)
      setTotalPages(Math.ceil(total / PAGE_SIZE))
      const start = (page - 1) * PAGE_SIZE
      setData(DEMO_OFFERS.slice(start, start + PAGE_SIZE))
      setIsDemo(true)
    } finally { setLoading(false) }
  }

  useEffect(() => { fetchList(currentPage) }, [currentPage])

  const handlePageChange = (page) => {
    setCurrentPage(page)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const handleOfferWithdrawn = (id, buyerRequest) => {
    setData((prev) => prev.filter((o) => o.id !== id))
    setTotalCount((prev) => Math.max(0, prev - 1))
    if (buyerRequest) {
      window.__brStatusCache = window.__brStatusCache || {}
      window.__brStatusCache[buyerRequest.id] = buyerRequest
    }
  }

  const { setPanelContent } = useRightPanel()

  useEffect(() => {
    setPanelContent(
      <div className="br-side-card">
        <h3 className="br-side-title">My Offers</h3>
        <p className="br-side-text">
          Review the status of offers you've submitted. Chat with buyers, withdraw pending offers, or track accepted ones.
        </p>
      </div>,
      'page-right--panels',
      'My Offers'
    )
    return () => setPanelContent(null)
  }, [setPanelContent])

  return (
    <>
      <div className="page-left">
        <div className="br-page">
          <div className="br-page-header">
            <div>
              <h2 className="br-page-title">My Offers</h2>
              <p className="br-page-subtitle">Track and manage your submitted offers.</p>
            </div>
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
          </div>

          {loading && (
            <div className={`oof-skeleton-grid${viewMode === 'grid' ? ' oof-skeleton-grid--cols' : ''}`}>
              {[1,2,3,4,5,6].map((n) => (
                <OwnerOfferCardSkeleton key={n} />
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

          {!loading && !error && isDemo && data.length > 0 && (
            <div className="br-notice">
              Showing sample data — backend API is not available.
            </div>
          )}

          {!loading && !error && data.length === 0 && (
            <div className="br-empty">
              <div className="br-empty-icon"><Inbox size={32} strokeWidth={1.5} /></div>
              <h3>No offers yet</h3>
              <p>Browse buyer requests and submit your first offer.</p>
            </div>
          )}

          {!loading && !error && data.length > 0 && (
            <>
              <div className={`oof-grid${viewMode === 'grid' ? ' oof-grid--cols' : ''}`}>
                {data.map((d, i) => (
                  <OwnerOfferCard key={d.id} offer={d} index={i} onWithdrawn={handleOfferWithdrawn} />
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
    </>
  )
}