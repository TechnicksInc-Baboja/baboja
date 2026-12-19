import { useState, useEffect, useRef, useCallback, useMemo } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { motion, AnimatePresence } from 'framer-motion'
import {
  Search, SlidersHorizontal, X, RefreshCw, Inbox,
  Filter, LayoutGrid, List,
} from 'lucide-react'
import { buyerRequestService, categoryService } from '../../services'
import { matchingService } from '../../services/adminMatchingService'
import { getCategoryPath } from '../../utils/categoryLabels'
import CategoryRow, { CategoryRowSkeleton } from './CategoryRow'
import DemandDetailPreview from './DemandDetailPreview'
import AllDemandsRight from '../AllDemands/AllDemandsRight'
import { useRightPanel } from '../../context/RightPanelContext'
import ContactFeeModal from '../../components/ContactFeeGate'
import { useContactFeeGate } from '../../components/ContactFeeGate/useContactFeeGate'
import { useApp } from '../../context/AppContext'

function computeMatchScore(demand, trustScore) {
  if (trustScore !== null) {
    let score = trustScore
    const cat = demand.category_name?.toLowerCase() || ''
    if (cat === 'electronics' || cat === 'it & software') score += 5
    if (cat === 'industrial supplies' || cat === 'packaging') score += 3
    if (demand.urgency === 'urgent') score += 3
    if (demand.urgency === 'high') score += 2
    return Math.min(score, 100)
  }
  let score = 50
  const cat = demand.category_name?.toLowerCase() || ''
  if (cat === 'electronics' || cat === 'it & software') score += 20
  if (cat === 'industrial supplies' || cat === 'packaging') score += 15
  if (cat === 'office furniture') score += 10
  if (demand.urgency === 'urgent') score += 10
  if (demand.urgency === 'high') score += 5
  if ((demand.offer_count ?? demand.offers_count ?? 0) < 3) score += 10
  if (demand.location?.toLowerCase().includes('lagos')) score += 5
  return Math.min(score, 100)
}

function debounce(fn, ms) {
  let timer
  return (...args) => {
    clearTimeout(timer)
    timer = setTimeout(() => fn(...args), ms)
  }
}

export default function BrowseDemands() {
  const nav = useNavigate()
  const { isSeller } = useApp()
  const contactFee = useContactFeeGate()
  const ensureContactAccess = contactFee.ensureAccess
  const [searchParams] = useSearchParams()
  const urlCategory = searchParams.get('category') || ''

  const [demands, setDemands] = useState([])
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState(null)
  const [page, setPage] = useState(1)
  const [hasMore, setHasMore] = useState(true)

  const [searchQuery, setSearchQuery] = useState('')
  const [showFilters, setShowFilters] = useState(false)
  const [selectedDemand, setSelectedDemand] = useState(null)
  const [savedIds, setSavedIds] = useState(new Set())
  const [viewMode, setViewMode] = useState('list')
  const [filters, setFilters] = useState({
    category: urlCategory,
    budgetMin: '',
    budgetMax: '',
    location: '',
    urgency: '',
    postedTime: '',
  })

  const [sellerTrustScore, setSellerTrustScore] = useState(null)
  const [categories, setCategories] = useState([])
  const [categoryError, setCategoryError] = useState(null)
  const { setPanelContent, close, open, isOpen } = useRightPanel()

  const handleCategoryClick = useCallback((categoryId) => {
    close()
    setFilters((prev) => ({ ...prev, category: String(categoryId) }))
  }, [close])

  const handleViewAll = useCallback(() => {
    close()
  }, [close])

  const handleSelectDemand = useCallback((demand) => {
    setSelectedDemand(demand)
    // On mobile this opens the shared right-panel drawer. Desktop renders the
    // panel inline, so the call is a no-op there.
    open()
  }, [open])

  const handleCloseDetail = useCallback(() => {
    setSelectedDemand(null)
    close()
  }, [close])

  const categoriesPanel = useMemo(
    () => <AllDemandsRight onCategoryClick={handleCategoryClick} onViewAllClick={handleViewAll} />,
    [handleCategoryClick, handleViewAll],
  )

  const sentinelRef = useRef(null)
  const searchInputRef = useRef(null)

  useEffect(() => {
    let active = true
    categoryService.list().then((res) => {
      if (!active) return
      setCategories(Array.isArray(res) ? res : res?.results ?? [])
    }).catch((err) => {
      if (active) setCategoryError(err instanceof Error ? err.message : 'Could not load categories.')
    })
    return () => { active = false }
  }, [])

  useEffect(() => {
    if (!urlCategory || /^\d+$/.test(urlCategory)) {
      setFilters((prev) => prev.category === urlCategory ? prev : { ...prev, category: urlCategory })
      return
    }
    const category = categories.find((item) => item.slug === urlCategory || item.name === urlCategory)
    if (category) setFilters((prev) => ({ ...prev, category: String(category.id) }))
  }, [categories, urlCategory])

  const fetchDemands = useCallback(async (pageNum = 1, append = false) => {
    if (pageNum === 1) setLoading(true)
    else setLoadingMore(true)
    setError(null)

    const params = { page: pageNum, page_size: 50 }
    if (searchQuery) params.search = searchQuery
    if (/^\d+$/.test(filters.category)) params.category = filters.category
    else if (filters.category && categories.length > 0) {
      const selectedCategory = categories.find((category) => (
        category.slug === filters.category || category.name === filters.category
      ))
      if (selectedCategory) params.category = String(selectedCategory.id)
    }
    if (filters.location) params.location = filters.location

    try {
      const res = await buyerRequestService.list(params)
      const items = Array.isArray(res) ? res : (res.results ?? [])
      const count = Array.isArray(res) ? items.length : (res.count ?? items.length)
      setDemands((prev) => (append ? [...prev, ...items] : items))
      setHasMore(pageNum * 50 < count)
    } catch (err) {
      console.error('BrowseDemands API error:', err.message)
      if (!append) setError(err.message || 'Failed to load demands')
    } finally {
      setLoading(false)
      setLoadingMore(false)
    }
  }, [searchQuery, filters.category, filters.location, categories])

  useEffect(() => {
    setPage(1)
    fetchDemands(1, false)
    matchingService.getMyTrustScore().then(data => {
      const ts = parseFloat(data?.trust_score ?? data?.score)
      setSellerTrustScore(isNaN(ts) ? null : ts)
    }).catch(() => {})
  }, [fetchDemands])

  const loadMore = useCallback(() => {
    if (loadingMore || !hasMore) return
    const next = page + 1
    setPage(next)
    fetchDemands(next, true)
  }, [page, loadingMore, hasMore, fetchDemands])

  useEffect(() => {
    if (!sentinelRef.current) return
    const obs = new IntersectionObserver(
      ([entry]) => { if (entry.isIntersecting) loadMore() },
      { rootMargin: '200px' },
    )
    obs.observe(sentinelRef.current)
    return () => obs.disconnect()
  }, [loadMore])

  const handleSearchChange = useMemo(
    () => debounce((value) => { setSearchQuery(value); setPage(1) }, 300),
    [],
  )

  const handleSave = useCallback((id) => {
    setSavedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }, [])

  // Sellers only get contact access after the ₦500 / 3-day fee is settled.
  // Checking here keeps the charge explicit instead of letting the
  // conversation-create endpoint deduct it silently.
  const handleMessage = useCallback((demand) => {
    ensureContactAccess(() => {
      nav('/messages', {
        state: {
          buyerRequestId: demand.id,
          demandTitle: demand.title,
          demandImage: demand.images?.[0]?.image ?? '',
        },
      })
    }, { buyer_request_id: demand.id })
  }, [ensureContactAccess, nav])

  const matchScores = useMemo(
    () => demands.reduce((acc, d) => ({ ...acc, [d.id]: computeMatchScore(d, sellerTrustScore) }), {}),
    [demands, sellerTrustScore],
  )

  const scoresEstimated = sellerTrustScore === null
  const selectedIsSaved = selectedDemand ? savedIds.has(selectedDemand.id) : false

  // Publish the panel content: detail for the selected card, otherwise the
  // default Categories panel. Using the shared right panel keeps a single
  // right-hand column instead of nesting a preview beside the demand list.
  useEffect(() => {
    if (selectedDemand) {
      setPanelContent(
        <DemandDetailPreview
          demand={selectedDemand}
          matchScore={matchScores[selectedDemand.id] ?? 50}
          estimated={scoresEstimated}
          onClose={handleCloseDetail}
          onSave={handleSave}
          onMessage={handleMessage}
          isSaved={selectedIsSaved}
        />,
        'page-right--detail',
        'Demand details',
      )
    } else {
      setPanelContent(categoriesPanel, 'page-right--panels', 'Categories')
    }
  }, [
    selectedDemand,
    matchScores,
    scoresEstimated,
    selectedIsSaved,
    handleCloseDetail,
    handleSave,
    handleMessage,
    categoriesPanel,
    setPanelContent,
  ])

  // Clear the page's panel content when leaving the route.
  useEffect(() => () => setPanelContent(null), [setPanelContent])

  // The mobile drawer closes through RightPanel's overlay/close button, which
  // does not know about `selectedDemand`. When that happens, drop the selection
  // so the Categories panel is restored for the next open.
  const detailOpenedRef = useRef(false)
  useEffect(() => {
    if (isOpen) {
      if (selectedDemand) detailOpenedRef.current = true
      return
    }
    if (detailOpenedRef.current && selectedDemand) {
      detailOpenedRef.current = false
      setSelectedDemand(null)
    }
  }, [isOpen, selectedDemand])

  // Escape closes the detail on desktop too (RightPanel only handles it on
  // mobile). The event also reaches RightPanel's mobile handler, which is fine.
  useEffect(() => {
    if (!selectedDemand) return undefined
    const onKeyDown = (event) => {
      if (event.key === 'Escape') handleCloseDetail()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [selectedDemand, handleCloseDetail])

  const filteredDemands = useMemo(() => {
    return demands.filter((d) => {
      if (filters.budgetMin && Number(d.budget) < Number(filters.budgetMin)) return false
      if (filters.budgetMax && Number(d.budget) > Number(filters.budgetMax)) return false
      if (filters.urgency && d.urgency !== filters.urgency) return false
      if (filters.postedTime === 'today') {
        const today = new Date(); today.setHours(0, 0, 0, 0)
        if (new Date(d.created_at) < today) return false
      }
      if (filters.postedTime === 'week') {
        const weekAgo = new Date(Date.now() - 7 * 86400000)
        if (new Date(d.created_at) < weekAgo) return false
      }
      if (filters.postedTime === 'month') {
        const monthAgo = new Date(Date.now() - 30 * 86400000)
        if (new Date(d.created_at) < monthAgo) return false
      }
      return true
    })
  }, [demands, filters])

  const hasActiveFilters = Object.values(filters).some(Boolean)

  const groupedDemands = useMemo(() => {
    const map = {}
    filteredDemands.forEach((d) => {
      const cat = d.category_name || 'Other'
      if (!map[cat]) map[cat] = []
      map[cat].push(d)
    })
    return Object.entries(map)
      .map(([category, demands]) => ({ category, demands: demands.slice(0, 10) }))
      .sort((a, b) => b.demands.length - a.demands.length)
  }, [filteredDemands])

  return (
    <div className="bd-page">
      <ContactFeeModal gate={contactFee} />
      <div className="page-left">
        <div className="bd-content">
          <div className="bd-header">
            <div>
              <h2 className="bd-title">Browse Buyer Demands</h2>
              <p className="bd-subtitle">Discover buyers actively looking for products and services you provide.</p>
            </div>
          </div>

          <div className="bd-search-bar">
            <Search size={16} strokeWidth={2} className="bd-search-icon" />
            <input
              ref={searchInputRef}
              className="bd-search-input"
              type="text"
              placeholder="Search demands — product name, category, keyword, location…"
              defaultValue={searchQuery}
              onChange={(e) => handleSearchChange(e.target.value)}
            />
            {searchQuery && (
              <button className="bd-search-clear" onClick={() => { setSearchQuery(''); setPage(1) }}>
                <X size={14} />
              </button>
            )}
            <button
              className="bd-view-btn"
              onClick={() => setViewMode((v) => (v === 'list' ? 'grid' : 'list'))}
              title={viewMode === 'list' ? 'Grid view' : 'List view'}
            >
              {viewMode === 'list' ? <LayoutGrid size={15} strokeWidth={2} /> : <List size={15} strokeWidth={2} />}
            </button>
            <button
              className={`bd-filter-toggle${showFilters ? ' bd-filter-toggle--active' : ''}`}
              onClick={() => setShowFilters((v) => !v)}
            >
              <SlidersHorizontal size={15} strokeWidth={2} />
              Filters
            </button>
          </div>

          <AnimatePresence>
            {showFilters && (
              <motion.div
                className="bd-filters"
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: 'auto', opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
              >
                <div className="bd-filters-inner">
                  <div className="bd-filter-group">
                    <label htmlFor="bd-category-filter">Category</label>
                    <select
                      id="bd-category-filter"
                      value={filters.category}
                      onChange={(e) => setFilters((f) => ({ ...f, category: e.target.value }))}
                    >
                      <option value="">All categories</option>
                      {categories.map((category) => (
                        <option key={category.id} value={String(category.id)}>
                          {getCategoryPath(category, categories)}
                        </option>
                      ))}
                    </select>
                    {categoryError && <p role="alert">{categoryError}</p>}
                  </div>
                  <div className="bd-filter-group">
                    <label>Min Budget</label>
                    <input type="number" min="0" step="1000" placeholder="₦0"
                           value={filters.budgetMin}
                           onChange={(e) => setFilters((f) => ({ ...f, budgetMin: e.target.value }))} />
                  </div>
                  <div className="bd-filter-group">
                    <label>Max Budget</label>
                    <input type="number" min="0" step="1000" placeholder="₦ any"
                           value={filters.budgetMax}
                           onChange={(e) => setFilters((f) => ({ ...f, budgetMax: e.target.value }))} />
                  </div>
                  <div className="bd-filter-group">
                    <label>Location</label>
                    <input type="text" placeholder="City, State"
                           value={filters.location}
                           onChange={(e) => setFilters((f) => ({ ...f, location: e.target.value }))} />
                  </div>
                  <div className="bd-filter-group">
                    <label>Urgency</label>
                    <select value={filters.urgency}
                            onChange={(e) => setFilters((f) => ({ ...f, urgency: e.target.value }))}>
                      <option value="">All</option>
                      <option value="urgent">Urgent</option>
                      <option value="high">High</option>
                      <option value="medium">Medium</option>
                      <option value="low">Low</option>
                    </select>
                  </div>
                  <div className="bd-filter-group">
                    <label>Posted</label>
                    <select value={filters.postedTime}
                            onChange={(e) => setFilters((f) => ({ ...f, postedTime: e.target.value }))}>
                      <option value="">Any time</option>
                      <option value="today">Today</option>
                      <option value="week">Last 7 days</option>
                      <option value="month">Last 30 days</option>
                    </select>
                  </div>
                  {hasActiveFilters && (
                    <button className="bd-filter-clear"
                            onClick={() => setFilters({ category: '', budgetMin: '', budgetMax: '', location: '', urgency: '', postedTime: '' })}>
                      Clear Filters
                    </button>
                  )}
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          <div className="bd-result-count">
            {!loading && <span>{filteredDemands.length} demand{filteredDemands.length !== 1 ? 's' : ''} found</span>}
          </div>

          <section className="bd-section">
            <h3 className="bd-section-title">All Open Demands</h3>

            {loading && (
              <div className="bd-skeleton-categories" aria-busy="true">
                {[1, 2, 3].map((n) => <CategoryRowSkeleton key={n} isSeller={isSeller} />)}
              </div>
            )}

            {error && (
              <div className="bd-empty">
                <div className="bd-empty-icon"><RefreshCw size={32} strokeWidth={1.5} /></div>
                <h3>Something went wrong</h3>
                <p>{error}</p>
                <button className="bd-retry-btn" onClick={() => fetchDemands(1)}>
                  <RefreshCw size={14} /> Retry
                </button>
              </div>
            )}

            {!loading && !error && filteredDemands.length === 0 && (
              <div className="bd-empty">
                <div className="bd-empty-icon"><Inbox size={32} strokeWidth={1.5} /></div>
                <h3>{hasActiveFilters ? 'No matching demands found' : 'No demands yet'}</h3>
                <p>
                  {hasActiveFilters
                    ? 'Try adjusting your filters to see more results.'
                    : 'There are no open buyer requests right now. Check back later.'}
                </p>
                {hasActiveFilters && (
                  <button className="bd-retry-btn" onClick={() => setFilters({ category: '', budgetMin: '', budgetMax: '', location: '', urgency: '', postedTime: '' })}>
                    <Filter size={14} /> Adjust Filters
                  </button>
                )}
              </div>
            )}

            {!loading && !error && filteredDemands.length > 0 && (
              <>
                <div className="bd-category-groups">
                  {groupedDemands.map((group) => (
                    <CategoryRow
                      key={group.category}
                      category={group.category}
                      demands={group.demands}
                      matchScores={matchScores}
                      scoresEstimated={scoresEstimated}
                      savedIds={savedIds}
                      onSave={handleSave}
                      onSelect={handleSelectDemand}
                      onMessage={handleMessage}
                    />
                  ))}
                </div>

                {loadingMore && (
                  <div className="bd-skeleton-categories" aria-busy="true">
                    <CategoryRowSkeleton count={2} isSeller={isSeller} />
                  </div>
                )}

                <div ref={sentinelRef} style={{ height: 1 }} />
              </>
            )}
          </section>
        </div>
      </div>
    </div>
  )
}
