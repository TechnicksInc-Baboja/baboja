import { useCallback, useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { ChevronLeft, Clock, Compass, Flame, MapPin, RefreshCw, Shuffle, Sparkles } from 'lucide-react'
import { useApp } from '../../context/AppContext'
import { categoryService, discoveryService, followService } from '../../services'
import { PAGE_SIZE } from '../../utils/constants'
import { StoryTray } from '../../components/Stories'
import { DemandCard, DemandCardSkeleton, ComingSoonModal } from '../../components/DemandFeed'
import Pagination from '../../components/Pagination'
import CategoryExplorer from '../../components/CategoryExplorer/CategoryExplorer'

const SECTIONS = [
  { key: 'trending', api: 'trending', label: 'Trending Demands', hint: 'Gaining interest right now', icon: Flame },
  { key: 'near_you', api: 'near-you', label: 'Demands Near You', hint: 'Buyers posting around your area', icon: MapPin },
  { key: 'recommended', api: 'recommended', label: 'Recommended Demands', hint: 'Based on your interests and activity', icon: Sparkles },
  { key: 'diverse', api: 'diverse', label: 'Diverse Discovery', hint: 'Categories you have not explored lately', icon: Shuffle },
  { key: 'recent', api: 'recent', label: 'Recently Published', hint: 'Newest buyer demands', icon: Clock },
]

const RECOMMENDED = SECTIONS.find((section) => section.key === 'recommended')
const SELLER_RECOMMENDED = {
  ...RECOMMENDED,
  label: 'Recommended Opportunities',
  hint: 'Ranked by your categories, service areas, delivery coverage and budget fit',
}

// Sellers lead with business-fit recommendations; every other section is
// shared. Buyers keep the standard order.
function sectionsFor(isSeller) {
  return isSeller
    ? [SELLER_RECOMMENDED, ...SECTIONS.filter((section) => section.key !== 'recommended')]
    : SECTIONS
}

function updateDemands(list, buyerId, following) {
  return list.map((demand) => (
    demand.buyer_id === buyerId ? { ...demand, buyer_is_following: following } : demand
  ))
}

export default function ExplorePage() {
  const nav = useNavigate()
  const { isBuyer, isSeller, discoveryFlags } = useApp()
  const [searchParams, setSearchParams] = useSearchParams()

  const [overview, setOverview] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [location, setLocation] = useState(
    () => new URLSearchParams(window.location.search).get('location') || '',
  )
  const [socialOpen, setSocialOpen] = useState(false)
  const [actionNotice, setActionNotice] = useState(null)
  const [allCategories, setAllCategories] = useState([])
  const [categoriesLoading, setCategoriesLoading] = useState(true)
  const [categoriesError, setCategoriesError] = useState(null)

  const [listItems, setListItems] = useState([])
  const [listCount, setListCount] = useState(0)
  const [listPage, setListPage] = useState(1)
  const [listLoading, setListLoading] = useState(false)
  const [listError, setListError] = useState(null)
  const [listReload, setListReload] = useState(0)

  const categoryParam = searchParams.get('category')
  const sectionParam = searchParams.get('section')
  const listSection = sectionParam || (categoryParam ? 'recent' : null)

  const loadOverview = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const data = await discoveryService.explore(location ? { location } : undefined)
      setOverview(data)
    } catch (err) {
      setError(err.message || 'Could not load Explore. Please try again.')
    } finally {
      setLoading(false)
    }
  }, [location])

  useEffect(() => { loadOverview() }, [loadOverview])

  const loadCategories = useCallback(async () => {
    setCategoriesLoading(true)
    setCategoriesError(null)
    try {
      const response = await categoryService.list()
      setAllCategories(Array.isArray(response) ? response : response?.results ?? [])
    } catch (err) {
      setCategoriesError(err instanceof Error ? err.message : 'Could not load categories.')
    } finally {
      setCategoriesLoading(false)
    }
  }, [])

  useEffect(() => { loadCategories() }, [loadCategories])

  useEffect(() => { setListPage(1) }, [categoryParam, sectionParam])

  useEffect(() => {
    if (!listSection) return
    let active = true
    setListLoading(true)
    setListError(null)
    const params = { page: listPage, page_size: PAGE_SIZE }
    if (categoryParam) params.category = categoryParam
    if (listSection === 'near-you') params.location = location || undefined
    discoveryService.section(listSection, params)
      .then((res) => {
        if (!active) return
        setListItems(res?.results ?? [])
        setListCount(res?.count ?? 0)
      })
      .catch((err) => {
        if (!active) return
        setListError(err.message || 'Could not load this section.')
        setListItems([])
        setListCount(0)
      })
      .finally(() => { if (active) setListLoading(false) })
    return () => { active = false }
  }, [listSection, listPage, categoryParam, location, listReload])

  const activeCategory = allCategories.find((category) => String(category.id) === categoryParam)
    ?? overview?.categories?.find((category) => String(category.id) === categoryParam)
  const trendingEnabled = overview?.trending_enabled !== false
  const sections = sectionsFor(isSeller).filter(
    (section) => section.key !== 'trending' || trendingEnabled,
  )

  const applyFollow = useCallback((buyerId, following) => {
    setOverview((prev) => {
      if (!prev) return prev
      const next = { ...prev }
      for (const section of SECTIONS) {
        if (Array.isArray(next[section.key])) {
          next[section.key] = updateDemands(next[section.key], buyerId, following)
        }
      }
      return next
    })
    setListItems((prev) => updateDemands(prev, buyerId, following))
  }, [])

  const handleFollow = useCallback(async (demand) => {
    if (!demand?.buyer_id) return
    setActionNotice(null)
    try {
      const res = await followService.toggle(demand.buyer_id)
      applyFollow(demand.buyer_id, Boolean(res?.following))
    } catch {
      setActionNotice('Could not update follow. Please try again.')
    }
  }, [applyFollow])

  const viewDetails = (id) => nav(`/buyer-requests/${id}`)
  const openSocial = () => setSocialOpen(true)

  const selectCategory = (categoryId) => {
    setSearchParams({ category: String(categoryId) })
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const clearFilters = () => setSearchParams({})

  const openSection = (api) => {
    const next = { section: api }
    if (categoryParam) next.category = categoryParam
    setSearchParams(next)
  }

  const listMeta = sections.find((section) => section.api === listSection)
  const listTitle = listSection === 'recent' && categoryParam && !sectionParam
    ? activeCategory?.name || 'Category Demands'
    : listMeta?.label || 'Explore'
  const listHint = listSection === 'recent' && categoryParam && !sectionParam
    ? 'Open buyer demands in this category'
    : listMeta?.hint || ''

  const renderCard = (demand, index, surface = 'explore') => (
    <div className="ex-card" key={demand.id}>
      <DemandCard
        demand={demand}
        index={index}
        surface={surface}
        onViewDetails={viewDetails}
        onSocialAction={openSocial}
        onFollow={isSeller ? handleFollow : undefined}
        isSeller={isSeller}
      />
    </div>
  )

  return (
    <div className="page-left ex-page">
      <header className="ex-header">
        <div className="ex-header-copy">
          <h2 className="ex-title"><Compass size={22} /> Explore</h2>
          <p className="ex-sub">
            {isSeller
              ? 'Find buyer opportunities ranked to your business — matching categories, service areas, delivery coverage and fresh demands.'
              : 'Discover buyer demands beyond your feed — trending requests, buyers near you, categories you have not visited and fresh demands.'}
          </p>
        </div>
        <div className="ex-header-tools">
          {overview?.locations?.length > 0 && (
            <label className="ex-location">
              <MapPin size={15} />
              <select
                value={location || overview.location || ''}
                onChange={(event) => setLocation(event.target.value)}
                aria-label="Choose a location"
              >
                <option value="">All locations</option>
                {overview.location && !overview.locations.some((item) => item.name === overview.location) && (
                  <option value={overview.location}>{overview.location}</option>
                )}
                {overview.locations.map((item) => (
                  <option key={item.name} value={item.name}>{item.name} ({item.count})</option>
                ))}
              </select>
            </label>
          )}
          <button className="ex-refresh" onClick={loadOverview} disabled={loading} aria-label="Refresh Explore">
            <RefreshCw size={15} className={loading ? 'ex-spin' : ''} />
          </button>
        </div>
      </header>

      {actionNotice && <div className="br-notice" role="alert">{actionNotice}</div>}

      {isBuyer && discoveryFlags?.stories_enabled !== false && <StoryTray />}

      {overview?.enabled !== false && (
        <CategoryExplorer
          categories={allCategories}
          popularCategories={overview?.categories ?? []}
          selectedCategoryId={categoryParam}
          onSelectCategory={(id) => (
            String(id) === categoryParam ? clearFilters() : selectCategory(id)
          )}
          loading={categoriesLoading}
          error={categoriesError}
          onRetry={loadCategories}
        />
      )}

      {loading && !overview ? (
        <div className="df-feed">
          {Array.from({ length: 3 }).map((_, index) => (
            <DemandCardSkeleton key={index} showFollow={isSeller} />
          ))}
        </div>
      ) : error ? (
        <div className="br-error">
          <p>{error}</p>
          <button className="br-retry-btn" onClick={loadOverview}><RefreshCw size={14} /> Retry</button>
        </div>
      ) : overview?.enabled === false ? (
        <div className="br-empty">
          <div className="br-empty-icon"><Compass size={28} /></div>
          <h3>Explore is unavailable</h3>
          <p>An administrator has paused Explore. Your Feed and buyer demands are unaffected.</p>
        </div>
      ) : listSection === 'trending' && !trendingEnabled ? (
        <div className="br-empty">
          <div className="br-empty-icon"><Flame size={28} /></div>
          <h3>Trending is unavailable</h3>
          <p>Trending demands are paused. The Feed and the other Explore sections still work.</p>
          <button className="br-empty-btn" onClick={clearFilters}>Back to Explore</button>
        </div>
      ) : listSection ? (
        <section className="ex-list">
          <div className="ex-list-head">
            <div>
              <h3 className="ex-section-title">{listTitle}</h3>
              <p className="ex-section-hint">{listHint}</p>
            </div>
            <button className="ex-clear-btn" onClick={clearFilters}>
              <ChevronLeft size={15} /> Back to Explore
            </button>
          </div>

          {listError ? (
            <div className="br-error">
              <p>{listError}</p>
              <button className="br-retry-btn" onClick={() => setListReload((value) => value + 1)}>
                <RefreshCw size={14} /> Retry
              </button>
            </div>
          ) : listItems.length === 0 && !listLoading ? (
            <div className="br-empty">
              <div className="br-empty-icon"><Compass size={28} /></div>
              <h3>Nothing here yet</h3>
              <p>No active buyer demands match this section right now.</p>
            </div>
          ) : (
            <>
              <div className="df-feed">
                {listLoading
                  ? Array.from({ length: 4 }).map((_, index) => (
                    <DemandCardSkeleton key={index} showFollow={isSeller} />
                  ))
                  : listItems.map((demand, index) => renderCard(demand, index, listSection === 'diverse' ? 'diverse' : 'explore'))}
              </div>
              <Pagination
                currentPage={listPage}
                totalPages={Math.ceil(listCount / PAGE_SIZE)}
                totalCount={listCount}
                pageSize={PAGE_SIZE}
                loading={listLoading}
                onPageChange={(page) => {
                  setListPage(page)
                  window.scrollTo({ top: 0, behavior: 'smooth' })
                }}
              />
            </>
          )}
        </section>
      ) : (
        <>
          {sections.map(({ key, api, label, hint, icon: Icon }) => {
            const items = overview?.[key] ?? []
            if (items.length === 0) return null
            return (
              <section className="ex-section" key={api}>
                <div className="ex-section-head">
                  <div>
                    <h3 className="ex-section-title"><Icon size={17} /> {label}</h3>
                    <p className="ex-section-hint">{hint}</p>
                  </div>
                  <button className="ex-see-all" onClick={() => openSection(api)}>See all</button>
                </div>
                <div className="ex-row">
                  {items.map((demand, index) => renderCard(demand, index, api === 'diverse' ? 'diverse' : 'explore'))}
                </div>
              </section>
            )
          })}

          {overview && sections.every(({ key }) => (overview[key] ?? []).length === 0) && (
            <div className="br-empty">
              <div className="br-empty-icon"><Compass size={28} /></div>
              <h3>Explore is quiet right now</h3>
              <p>When buyers publish demands, trending and nearby requests will appear here.</p>
            </div>
          )}
        </>
      )}

      <ComingSoonModal isOpen={socialOpen} onClose={() => setSocialOpen(false)} />
    </div>
  )
}
