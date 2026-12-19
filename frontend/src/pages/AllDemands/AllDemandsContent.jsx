import { useState, useEffect, useRef, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import { ChevronDown, List, LayoutGrid, RefreshCw, Inbox, SlidersHorizontal, X, Sparkles, Users, MapPin, Clock } from 'lucide-react'
import { useApp } from '../../context/AppContext'
import { buyerRequestService, categoryService, discoveryService, followService, walletService } from '../../services'
import { PAGE_SIZE } from '../../utils/constants'
import { getCategoryPath } from '../../utils/categoryLabels'
import { getFreshDemands, addKnownDemands } from '../../utils/newDemands'
import { DemandFeed, ComingSoonModal } from '../../components/DemandFeed'
import { StoryTray } from '../../components/Stories'
import FilterSheet from '../../components/FilterSheet'

const TABS = [
  { key: 'for-you', label: 'For You', icon: Sparkles },
  // Demand authors are buyers, and only sellers may follow buyers (after a
  // completed order), so "Following" is a seller-facing activity tab.
  { key: 'following', label: 'Following', icon: Users, authenticatedOnly: true, sellerOnly: true },
  { key: 'nearby', label: 'Nearby', icon: MapPin },
  { key: 'latest', label: 'Latest', icon: Clock },
]

function buildParams(page, filters) {
  const params = { page, page_size: PAGE_SIZE, tab: filters.tab || 'for-you' }
  if (filters.search) params.search = filters.search
  if (filters.category) params.category = filters.category
  if (filters.location) params.location = filters.location
  if (filters.budget) params.budget = filters.budget
  // Ranked tabs choose their own order; the explicit sort only applies to
  // the chronological "Latest" tab so a sort can never fight the ranking.
  if (filters.tab === 'latest') {
    if (filters.sortBy === 'oldest') params.ordering = 'created_at'
    else if (filters.sortBy === 'bids') params.ordering = '-offer_count'
    else if (filters.sortBy === 'budget_low') params.ordering = 'budget'
    else if (filters.sortBy === 'budget_high') params.ordering = '-budget'
  }
  return params
}

function excludeOwnDemands(items, userId, isBuyer) {
  if (!isBuyer || userId == null) return items
  const viewerId = String(userId)
  return items.filter((demand) => (
    String(demand?.buyer_id) !== viewerId
    || demand?.moderation_status === 'approved'
  ))
}

function createGuestSeed() {
  return globalThis.crypto?.randomUUID?.()
    ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
}

export default function AllDemands() {
  const nav = useNavigate()
  const { isBuyer, isSeller, refreshUser, isAuthenticated, user, discoveryFlags } = useApp()
  const [viewMode, setViewMode] = useState('list')

  const [demands, setDemands] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [feedEnabled, setFeedEnabled] = useState(true)
  const [categories, setCategories] = useState([])
  const [categoryError, setCategoryError] = useState(null)
  const [locations, setLocations] = useState([])

  const [tab, setTab] = useState('for-you')
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState('')
  const [location, setLocation] = useState('')
  const [budget, setBudget] = useState('')
  const [sortBy, setSortBy] = useState('newest')
  const [filterSheetOpen, setFilterSheetOpen] = useState(false)

  const [page, setPage] = useState(1)
  const [hasMore, setHasMore] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [newCount, setNewCount] = useState(0)

  const [showComingSoon, setShowComingSoon] = useState(false)
  const [sellerAccess, setSellerAccess] = useState(null)
  const [showContactFeeModal, setShowContactFeeModal] = useState(false)
  const [showFundWalletModal, setShowFundWalletModal] = useState(false)
  const [showNoWalletModal, setShowNoWalletModal] = useState(false)
  const [showErrorModal, setShowErrorModal] = useState(false)
  const [errorMessage, setErrorMessage] = useState('')
  const [payingFee, setPayingFee] = useState(false)
  const [messageTarget, setMessageTarget] = useState(null)

  const knownIdsRef = useRef(new Set())
  const guestShuffleSeedRef = useRef('')
  const freshDemandsRef = useRef([])
  const newestUpdatedRef = useRef(null)
  const pollInFlightRef = useRef(false)
  const sentinelRef = useRef(null)
  const filtersRef = useRef({ tab, search, category, location, budget, sortBy })
  filtersRef.current = { tab, search, category, location, budget, sortBy }

  // Remember every demand the feed has rendered so the poll can tell a truly
  // new demand from one that is simply on a later page. Also track the newest
  // `updated_at` we have seen, so an old page-2 demand that was edited long
  // ago is not mistaken for a new one.
  const recordKnown = useCallback((items) => {
    if (!Array.isArray(items)) return
    knownIdsRef.current = addKnownDemands(knownIdsRef.current, items)
    for (const item of items) {
      if (!item?.updated_at) continue
      const updated = Date.parse(item.updated_at)
      if (Number.isNaN(updated)) continue
      if (newestUpdatedRef.current == null || updated > newestUpdatedRef.current) {
        newestUpdatedRef.current = updated
      }
    }
  }, [])

  const resetNewState = useCallback(() => {
    knownIdsRef.current = new Set()
    freshDemandsRef.current = []
    newestUpdatedRef.current = null
    setNewCount(0)
  }, [])

  // ── Fetch page (replace or append) ──
  const fetchPage = useCallback(async (pageNum, append) => {
    if (pageNum === 1 && !append) {
      setLoading(true)
      resetNewState()
    } else {
      setLoadingMore(true)
    }
    setError(null)

    const { tab: t, search: s, category: c, location: l, budget: b, sortBy: o } = filtersRef.current

    try {
      const params = buildParams(pageNum, { tab: t, search: s, category: c, location: l, budget: b, sortBy: o })
      if (!isAuthenticated && t !== 'latest' && t !== 'following') {
        if (!guestShuffleSeedRef.current) guestShuffleSeedRef.current = createGuestSeed()
        params.shuffle = guestShuffleSeedRef.current
      }
      const res = await discoveryService.feed(params)
      const results = Array.isArray(res) ? res : (res.results ?? [])
      const items = excludeOwnDemands(results, user?.id, isBuyer)
      // Section 20: an administrator can pause the feed without breaking the
      // page. The API reports the switch on every response.
      if (!Array.isArray(res)) setFeedEnabled(res.feed_enabled !== false)

      if (append) {
        setDemands((prev) => [...prev, ...items])
      } else {
        setDemands(items)
      }
      recordKnown(items)

      const pageFull = results.length >= PAGE_SIZE
      if (!append) setHasMore(pageFull)
      else if (!pageFull) setHasMore(false)
    } catch (err) {
      // Never replace an API failure with fabricated demands: the feed is
      // personalised and sample rows would pollute impressions and ranking.
      if (!append) setDemands([])
      setError(err?.message || 'Could not load demands. Please try again.')
      setHasMore(false)
    } finally {
      setLoading(false)
      setLoadingMore(false)
    }
  }, [recordKnown, resetNewState, isAuthenticated, isBuyer, user?.id])

  // ── Initial fetch + reset on tab/filter change ──
  useEffect(() => {
    setPage(1)
    setHasMore(true)
    fetchPage(1, false)
  }, [tab, search, category, location, budget, sortBy, fetchPage])

  // ── Real filter options from the discovery API ──
  useEffect(() => {
    let active = true
    categoryService.list()
      .then((response) => {
        if (!active) return
        setCategories(Array.isArray(response) ? response : response?.results ?? [])
      })
      .catch((err) => {
        if (active) setCategoryError(err instanceof Error ? err.message : 'Could not load categories.')
      })
    const locationRequest = discoveryService.locations?.()
    locationRequest
      ?.then((rows) => {
        if (!active || !Array.isArray(rows)) return
        setLocations(rows)
      })
      .catch(() => {})
    return () => { active = false }
  }, [])

  // ── Load more (infinite scroll) ──
  const loadMore = useCallback(() => {
    if (loadingMore || !hasMore) return
    const nextPage = page + 1
    setPage(nextPage)
    fetchPage(nextPage, true)
  }, [page, loadingMore, hasMore, fetchPage])

  const handleOffer = useCallback((id) => {
    const offerPath = `/offers/create?buyer_request=${id}`
    if (!isAuthenticated) {
      nav('/login', { state: { from: offerPath } })
      return
    }
    nav(offerPath)
  }, [isAuthenticated, nav])

  // ── Message / Contact fee handlers ──
  const handleMessageClick = useCallback(async (demand) => {
    setMessageTarget({ id: demand.id, title: demand.title, image: demand.images?.[0]?.image ?? '' })
    try {
      const access = await walletService.getContactAccess()
      if (access.has_access) {
        nav('/messages', {
          state: {
            buyerRequestId: demand.id,
            demandTitle: demand.title,
            demandImage: demand.images?.[0]?.image ?? '',
          },
        })
      } else {
        if (access.fee == null || access.duration_days == null) {
          throw new Error('Current contact-access pricing is unavailable.')
        }
        setSellerAccess(access)
        setShowContactFeeModal(true)
      }
    } catch (err) {
      setErrorMessage(err?.message ?? 'Could not load the current contact-access fee.')
      setShowErrorModal(true)
    }
  }, [nav])

  const handleConfirmPayFee = async () => {
    setPayingFee(true)
    try {
      const result = await walletService.payContactFee()
      if (result.has_access) {
        setShowContactFeeModal(false)
        refreshUser()
        if (messageTarget) {
          nav('/messages', {
            state: {
              buyerRequestId: messageTarget.id,
              demandTitle: messageTarget.title,
              demandImage: messageTarget.image,
            },
          })
        }
      }
    } catch (err) {
      const data = err?.data ?? {}
      setShowContactFeeModal(false)
      if (!data.has_access && data.error?.includes('No wallet')) {
        setShowNoWalletModal(true)
      } else if (!data.has_access && data.balance !== undefined && Number(data.balance) < Number(data.fee)) {
        setShowFundWalletModal(true)
      } else {
        setErrorMessage(data?.error ?? 'Failed to process payment. Please try again.')
        setShowErrorModal(true)
      }
    } finally {
      setPayingFee(false)
    }
  }

  // ── Follow the demand's buyer ──
  const handleFollow = useCallback(async (demand) => {
    if (!isAuthenticated) {
      nav('/login')
      return
    }
    if (!demand?.buyer_id || demand.buyer_id === user?.id) return
    try {
      const res = await followService.toggle(demand.buyer_id)
      const following = Boolean(res?.following)
      setDemands((prev) => prev.map((d) => (
        d.buyer_id === demand.buyer_id ? { ...d, buyer_is_following: following } : d
      )))
    } catch {
      /* unauthorized/blocked: leave state unchanged */
    }
  }, [isAuthenticated, user, nav])

  // ── IntersectionObserver for sentinel ──
  useEffect(() => {
    if (!hasMore || loadingMore) return
    const el = sentinelRef.current
    if (!el) return
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          loadMore()
        }
      },
      { rootMargin: '400px' },
    )
    observer.observe(el)
    return () => observer.disconnect()
  }, [hasMore, loadingMore, loadMore])

  // ── Poll for newly published demands ──
  //
  // Approval bumps `updated_at` (not `created_at`), so ordering by
  // `-updated_at` surfaces a demand that just became public even when it was
  // created days ago. The known-ID set plus the newest-seen `updated_at`
  // prevent the same demand being counted twice.
  useEffect(() => {
    if (error || !feedEnabled) return

    const interval = setInterval(async () => {
      if (document.visibilityState !== 'visible') return
      if (pollInFlightRef.current) return
      pollInFlightRef.current = true
      try {
        const { search: s, category: c, location: l, budget: b } = filtersRef.current
        const params = buildParams(1, { search: s, category: c, location: l, budget: b, sortBy: 'newest' })
        params.ordering = '-updated_at'
        const res = await buyerRequestService.list(params)
        const results = Array.isArray(res) ? res : (res.results ?? [])
        const items = excludeOwnDemands(results, user?.id, isBuyer)
        const fresh = getFreshDemands(items, knownIdsRef.current, newestUpdatedRef.current)
        const ownApproved = items.filter((demand) => (
          isBuyer
          && user?.id != null
          && String(demand?.buyer_id) === String(user.id)
          && demand?.moderation_status === 'approved'
          && !knownIdsRef.current.has(demand.id)
        ))
        const ownApprovedIds = new Set(ownApproved.map((demand) => demand.id))
        const otherFresh = fresh.filter((demand) => !ownApprovedIds.has(demand.id))
        if (ownApproved.length > 0) {
          recordKnown(ownApproved)
          setDemands((prev) => [...ownApproved, ...prev])
        }
        freshDemandsRef.current = otherFresh
        setNewCount(otherFresh.length)
      } catch {
        /* ignore poll errors */
      } finally {
        pollInFlightRef.current = false
      }
    }, 15000)

    return () => clearInterval(interval)
  }, [error, feedEnabled, isBuyer, user?.id, recordKnown])

  const mergeFreshDemands = useCallback((fresh) => {
    if (!Array.isArray(fresh) || fresh.length === 0) return
    const visibleFresh = excludeOwnDemands(fresh, user?.id, isBuyer)
    const toAdd = visibleFresh.filter((d) => d && !knownIdsRef.current.has(d.id))
    if (toAdd.length === 0) return
    recordKnown(toAdd)
    setDemands((prev) => [...toAdd, ...prev])
  }, [recordKnown, isBuyer, user?.id])

  // ── Load new posts (banner click) ──
  const handleLoadNew = useCallback(async () => {
    const pending = freshDemandsRef.current
    freshDemandsRef.current = []
    setNewCount(0)

    if (pending.length > 0) {
      mergeFreshDemands(pending)
      return
    }

    // Defensive fallback: no stored poll result, fetch the newest page.
    const { search: s, category: c, location: l, budget: b, sortBy: o } = filtersRef.current
    try {
      const params = buildParams(1, { search: s, category: c, location: l, budget: b, sortBy: o })
      params.ordering = '-updated_at'
      const res = await buyerRequestService.list(params)
      const items = Array.isArray(res) ? res : (res.results ?? [])
      mergeFreshDemands(items.filter((d) => !knownIdsRef.current.has(d.id)))
    } catch {
      /* keep the current feed; the banner simply stays empty */
    }
  }, [mergeFreshDemands])

  const applySheetFilters = useCallback((filters) => {
    setSearch(filters.search)
    setCategory(filters.category)
    setLocation(filters.location)
    setSortBy(filters.sortBy)
  }, [])

  return (
    <div className="ad-page">
      <ComingSoonModal isOpen={showComingSoon} onClose={() => setShowComingSoon(false)} />
      {filterSheetOpen && (
        <FilterSheet
          categories={categories}
          locations={locations}
          categoryError={categoryError}
          filters={{ search, category, location, sortBy }}
          onApply={applySheetFilters}
          onClose={() => setFilterSheetOpen(false)}
        />
      )}

      {showContactFeeModal && (
        <div className="modal-overlay" onClick={() => setShowContactFeeModal(false)}>
          <div className="confirm-modal" onClick={(e) => e.stopPropagation()}>
            <div className="report-modal-header">
              <h3>Unlock Contact Access</h3>
              <button className="report-modal-close" onClick={() => setShowContactFeeModal(false)}><X size={18} /></button>
            </div>
            <p className="confirm-modal-text" style={{ marginTop: 8 }}>
              <strong>₦{sellerAccess?.fee}</strong> will be deducted from your wallet for <strong>{sellerAccess?.duration_days} days</strong> of unlimited contact access to buyers.
            </p>
            <div className="report-modal-actions">
              <button className="auth-btn" onClick={handleConfirmPayFee} disabled={payingFee}>
                {payingFee ? 'Processing…' : `Pay ₦${sellerAccess?.fee}`}
              </button>
              <button className="br-cancel-btn" onClick={() => setShowContactFeeModal(false)} disabled={payingFee}>Cancel</button>
            </div>
          </div>
        </div>
      )}

      {showFundWalletModal && (
        <div className="modal-overlay" onClick={() => setShowFundWalletModal(false)}>
          <div className="confirm-modal" onClick={(e) => e.stopPropagation()}>
            <div className="report-modal-header">
              <h3>Wallet Balance Too Low</h3>
              <button className="report-modal-close" onClick={() => setShowFundWalletModal(false)}><X size={18} /></button>
            </div>
            <p className="confirm-modal-text">
              You need at least <strong>₦{sellerAccess?.fee}</strong> in your wallet to unlock buyer contact. Please fund your wallet and try again.
            </p>
            <div className="report-modal-actions">
              <button className="auth-btn" onClick={() => { setShowFundWalletModal(false); nav('/wallet') }}>
                Fund Wallet
              </button>
              <button className="br-cancel-btn" onClick={() => setShowFundWalletModal(false)}>Cancel</button>
            </div>
          </div>
        </div>
      )}

      {showNoWalletModal && (
        <div className="modal-overlay" onClick={() => setShowNoWalletModal(false)}>
          <div className="confirm-modal" onClick={(e) => e.stopPropagation()}>
            <div className="report-modal-header">
              <h3>No Wallet Connected</h3>
              <button className="report-modal-close" onClick={() => setShowNoWalletModal(false)}><X size={18} /></button>
            </div>
            <p className="confirm-modal-text">
              You need to set up a wallet to unlock buyer contact. Please create your wallet first and try again.
            </p>
            <div className="report-modal-actions">
              <button className="auth-btn" onClick={() => { setShowNoWalletModal(false); nav('/wallet') }}>
                Create Wallet
              </button>
              <button className="br-cancel-btn" onClick={() => setShowNoWalletModal(false)}>Cancel</button>
            </div>
          </div>
        </div>
      )}

      {showErrorModal && (
        <div className="modal-overlay" onClick={() => setShowErrorModal(false)}>
          <div className="confirm-modal" onClick={(e) => e.stopPropagation()}>
            <div className="report-modal-header">
              <h3>Payment Failed</h3>
              <button className="report-modal-close" onClick={() => setShowErrorModal(false)}><X size={18} /></button>
            </div>
            <p className="confirm-modal-text">{errorMessage}</p>
            <div className="report-modal-actions">
              <button className="auth-btn" onClick={() => setShowErrorModal(false)}>OK</button>
            </div>
          </div>
        </div>
      )}

      {/* ── Page heading ── */}
      <div className="ad-page-header">
        <h2 className="ad-page-title">{isSeller ? 'Buyer Opportunities' : 'Demand Feed'}</h2>
        <p className="ad-page-subtitle">
          {isSeller
            ? 'Ranked by your categories, service areas, delivery coverage, budget fit and current capacity.'
            : isAuthenticated
              ? 'Personalised to your interests, the buyers you follow and what is happening near you.'
              : 'A random mix of public, active buyer demands from across the platform.'}
        </p>
      </div>

      {/* ── Role-aware feed tabs ── */}
      <div className="ad-tabs" role="tablist" aria-label="Feed views">
        {TABS.filter((item) => (
          (!item.authenticatedOnly || isAuthenticated)
          && (!item.sellerOnly || isSeller)
        )).map(({ key, label, icon: Icon }) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            className={`ad-tab${tab === key ? ' ad-tab--active' : ''}`}
            onClick={() => setTab(key)}
          >
            <Icon size={14} /> {label}
          </button>
        ))}
      </div>

      <p className="ad-feed-hint">
        {tab === 'for-you' && (isSeller
          ? 'Ordered by business fit. Eligibility checks and the existing offer workflow are unchanged.'
          : isAuthenticated
            ? 'Ordered for you from public, active buyer demands.'
            : 'Randomly ordered across all public, active buyer demands.')}
        {tab === 'following' && 'Demands from buyers you follow.'}
        {tab === 'nearby' && (location
          ? `Demands near ${location}.`
          : 'Demands in your saved area. Pick a location above to change it.')}
        {tab === 'latest' && 'Every active demand, newest first.'}
      </p>

      {/* ── Buyer demand Stories ── */}
      {discoveryFlags?.stories_enabled !== false && <StoryTray />}

      {/* ── Mobile filter button ── */}
      <div className="ad-filters-mobile">
        <button className="ad-filter-btn" onClick={() => setFilterSheetOpen(true)}>
          <SlidersHorizontal size={15} />
          Filters
        </button>
      </div>

      {/* ── Filters row ── */}
      <div className="ad-filters-row">
        <div className="ad-filter-group">
          <div className="ad-filter-select-wrap">
            <select className="ad-filter-select" value={category} onChange={(e) => setCategory(e.target.value)}>
              <option value="">All Categories</option>
              {categories.map((item) => (
                <option key={item.id} value={String(item.id)}>{getCategoryPath(item, categories)}</option>
              ))}
            </select>
            <ChevronDown size={13} className="ad-filter-chevron" />
          </div>
          {categoryError && <p role="alert">{categoryError}</p>}
          <div className="ad-filter-select-wrap">
            <select className="ad-filter-select" value={location} onChange={(e) => setLocation(e.target.value)}>
              <option value="">All Locations</option>
              {locations.map((item) => (
                <option key={item.name} value={item.name}>{item.name}</option>
              ))}
            </select>
            <ChevronDown size={13} className="ad-filter-chevron" />
          </div>
          <div className="ad-filter-select-wrap">
            <select className="ad-filter-select" value={budget} onChange={(e) => setBudget(e.target.value)}>
              <option value="">Budget</option>
              <option value="low">{'< ₦500'}</option>
              <option value="mid">₦500–₦2,000</option>
              <option value="high">{'> ₦2,000'}</option>
            </select>
            <ChevronDown size={13} className="ad-filter-chevron" />
          </div>
          {tab === 'latest' && (
            <div className="ad-filter-select-wrap">
              <select className="ad-filter-select" value={sortBy} onChange={(e) => setSortBy(e.target.value)}>
                <option value="newest">Sort: Newest First</option>
                <option value="oldest">Sort: Oldest</option>
                <option value="bids">Sort: Most Offers</option>
              </select>
              <ChevronDown size={13} className="ad-filter-chevron" />
            </div>
          )}
        </div>

        <div className="ad-view-toggle">
          <button
            className={`ad-view-btn${viewMode === 'list' ? ' ad-view-btn--active' : ''}`}
            onClick={() => setViewMode('list')}
            title="List view"
          >
            <List size={17} />
          </button>
          <button
            className={`ad-view-btn${viewMode === 'grid' ? ' ad-view-btn--active' : ''}`}
            onClick={() => setViewMode('grid')}
            title="Grid view"
          >
            <LayoutGrid size={17} />
          </button>
        </div>
      </div>

      {/* ── Error ── */}
      {error && (
        <div className="br-error" style={{ padding: 60 }}>
          <p>{error}</p>
          <button className="br-retry-btn" onClick={() => fetchPage(1, false)}>
            <RefreshCw size={14} /> Retry
          </button>
        </div>
      )}

      {/* ── Empty (after loading) ── */}
      {!loading && !error && demands.length === 0 && (
        <div className="br-empty" style={{ padding: 60 }}>
          <div className="br-empty-icon"><Inbox size={32} strokeWidth={1.5} /></div>
          {feedEnabled ? (
            <>
              <h3>No demands found</h3>
              <p>Try adjusting your filters or search terms.</p>
            </>
          ) : (
            <>
              <h3>Discovery is paused</h3>
              <p>The demand feed is temporarily unavailable. Please check back soon.</p>
              <button className="br-retry-btn" onClick={() => fetchPage(1, false)}>
                <RefreshCw size={14} /> Check again
              </button>
            </>
          )}
        </div>
      )}

      {/* ── Demand feed ── */}
      {(loading || demands.length > 0) && (
        <DemandFeed
          demands={demands}
          loading={loading}
          viewMode={viewMode}
          hasMore={hasMore}
          loadingMore={loadingMore}
          newCount={newCount}
          onLoadNew={handleLoadNew}
          onViewDetails={(id) => nav(`/buyer-requests/${id}`)}
          onOffer={isSeller || !isAuthenticated ? handleOffer : undefined}
          offerLabel={isAuthenticated ? 'Offer' : 'Sign in to Offer'}
          onSocialAction={() => setShowComingSoon(true)}
          onFollow={handleFollow}
          onMessage={handleMessageClick}
   onViewBuyerReviews={(buyerId) => nav(`/buyers/${buyerId}/profile`)}
          isSeller={isSeller}
          surface="feed"
          sentinelRef={sentinelRef}
        />
      )}
    </div>
  )
}
