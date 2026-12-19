import { useState, useEffect, useCallback, useRef } from 'react'
import { useSearchParams, useNavigate } from 'react-router-dom'
import { Search, SlidersHorizontal, ChevronDown, List, LayoutGrid, RefreshCw, Inbox, X } from 'lucide-react'
import { searchService } from '../../services/searchService'
import { categoryService, followService } from '../../services'
import { useApp } from '../../context/AppContext'
import { DemandFeed, ComingSoonModal } from '../../components/DemandFeed'
import type { DemandItem } from '../../components/DemandFeed/types'
import { getCategoryPath } from '../../utils/categoryLabels'

const PAGE_SIZE = 20

interface Filters {
  category: string
  location: string
  budget_min: string
  budget_max: string
}

interface CategoryOption {
  id: number
  name: string
  slug: string
  parent: number | null
}

export default function SearchResults() {
  const nav = useNavigate()
  const { isAuthenticated, isSeller, user } = useApp()
  const [searchParams, setSearchParams] = useSearchParams()

  const query = searchParams.get('q') ?? ''
  const sort = searchParams.get('sort') ?? 'relevance'
  const viewMode = (searchParams.get('view') ?? 'list') as 'list' | 'grid'

  const [results, setResults] = useState<DemandItem[]>([])
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [totalCount, setTotalCount] = useState(0)
  const [page, setPage] = useState(1)
  const [hasMore, setHasMore] = useState(true)
  const [showComingSoon, setShowComingSoon] = useState(false)
  const [categories, setCategories] = useState<CategoryOption[]>([])
  const [categoryError, setCategoryError] = useState<string | null>(null)

  const [filters, setFilters] = useState<Filters>({
    category: searchParams.get('category') ?? '',
    location: searchParams.get('location') ?? '',
    budget_min: searchParams.get('budget_min') ?? '',
    budget_max: searchParams.get('budget_max') ?? '',
  })

  const [searchInput, setSearchInput] = useState(query)
  const [filtersOpen, setFiltersOpen] = useState(false)
  const sentinelRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    let active = true
    categoryService.list().then((res) => {
      if (!active) return
      setCategories(Array.isArray(res) ? res : res?.results ?? [])
    }).catch((err: unknown) => {
      if (active) {
        setCategoryError(err instanceof Error ? err.message : 'Could not load categories.')
      }
    })
    return () => { active = false }
  }, [])

  useEffect(() => {
    if (!filters.category || /^\d+$/.test(filters.category)) return
    const category = categories.find((item) => item.slug === filters.category || item.name === filters.category)
    if (category) setFilters((prev) => (
      prev.category === filters.category ? { ...prev, category: String(category.id) } : prev
    ))
  }, [categories, filters.category])

  const handleFollow = useCallback(async (demand: DemandItem) => {
    if (!isAuthenticated) {
      nav('/login')
      return
    }
    if (!demand?.buyer_id || demand.buyer_id === (user as any)?.id) return
    try {
      const res = await followService.toggle(demand.buyer_id)
      const following = Boolean((res as { following?: boolean })?.following)
      setResults((prev) => prev.map((d) => (
        d.buyer_id === demand.buyer_id ? { ...d, buyer_is_following: following } : d
      )))
    } catch {
      /* unauthorized/blocked: leave state unchanged */
    }
  }, [isAuthenticated, user, nav])

  const fetchResults = useCallback(async (p: number, append: boolean) => {
    if (append) setLoadingMore(true)
    else setLoading(true)
    setError(null)

    try {
      const params: Record<string, string | number> = { q: query, page: p, page_size: PAGE_SIZE }
      if (sort === 'newest') params.ordering = '-created_at'
      else if (sort === 'oldest') params.ordering = 'created_at'
      else if (sort === 'offers') params.ordering = '-offer_count'
      else if (sort === 'views') params.ordering = '-total_views'
      if (/^\d+$/.test(filters.category)) params.category = filters.category
      else if (filters.category) {
        const selectedCategory = categories.find((category) => (
          category.slug === filters.category || category.name === filters.category
        ))
        if (selectedCategory) params.category = selectedCategory.id
      }
      if (filters.location) params.location = filters.location
      if (filters.budget_min) params.budget_min = filters.budget_min
      if (filters.budget_max) params.budget_max = filters.budget_max
      const res: any = await searchService.search(params)
      const items = Array.isArray(res) ? (res as DemandItem[]) : ((res as any).results ?? [])
      const count = !Array.isArray(res) ? ((res as any).count ?? items.length) : items.length

      if (append) {
        setResults((prev) => [...prev, ...items])
      } else {
        setResults(items)
      }

      if (!append) setTotalCount(count)
      setHasMore(items.length >= PAGE_SIZE)
      if (!append) setPage(p)
    } catch (err: any) {
      setError(err?.message ?? 'Search failed')
      if (!append) setResults([])
    } finally {
      setLoading(false)
      setLoadingMore(false)
    }
  }, [query, sort, filters, categories])

  useEffect(() => {
    setPage(1)
    setHasMore(true)
    fetchResults(1, false)
  }, [fetchResults])

  const loadMore = useCallback(() => {
    if (loadingMore || !hasMore) return
    const next = page + 1
    setPage(next)
    fetchResults(next, true)
  }, [page, loadingMore, hasMore, fetchResults])

  useEffect(() => {
    if (!hasMore || loadingMore || loading) return
    const el = sentinelRef.current
    if (!el) return
    const observer = new IntersectionObserver(
      (entries: IntersectionObserverEntry[]) => { if (entries[0]?.isIntersecting) loadMore() },
      { rootMargin: '400px' },
    )
    observer.observe(el)
    return () => observer.disconnect()
  }, [hasMore, loadingMore, loading, loadMore])

  function updateFilters(updates: Partial<Filters>) {
    const next = { ...filters, ...updates }
    setFilters(next)
    const sp = new URLSearchParams(searchParams)
    Object.entries(next).forEach(([k, v]) => {
      if (v) sp.set(k, v)
      else sp.delete(k)
    })
    sp.set('q', query)
    setSearchParams(sp)
  }

  function updateSort(s: string) {
    const sp = new URLSearchParams(searchParams)
    sp.set('sort', s)
    setSearchParams(sp)
  }

  function toggleView() {
    const sp = new URLSearchParams(searchParams)
    sp.set('view', viewMode === 'list' ? 'grid' : 'list')
    setSearchParams(sp)
  }

  function handleSearch(term?: string) {
    const q = term !== undefined ? term : searchInput
    if (!q.trim()) return
    const sp = new URLSearchParams(searchParams)
    sp.set('q', q.trim())
    sp.delete('page')
    setSearchParams(sp)
  }

  const activeFilterCount = [filters.category, filters.location, filters.budget_min, filters.budget_max]
    .filter(Boolean).length

  return (
    <div className="sr-page">
      <ComingSoonModal isOpen={showComingSoon} onClose={() => setShowComingSoon(false)} />

      <div className="sr-header">
        <div className="sr-search-bar">
          <Search size={16} className="sr-search-icon" />
          <input
            type="search"
            className="sr-search-input"
            placeholder="Search demands, products, or categories..."
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') handleSearch() }}
          />
          {searchInput && (
            <button className="sr-search-clear" onClick={() => { setSearchInput(''); handleSearch('') }}>
              <X size={15} />
            </button>
          )}
        </div>
        <div className="sr-header-top">
          <h2 className="sr-title">
            {loading ? 'Searching\u2026' : `${totalCount} result${totalCount !== 1 ? 's' : ''} for "${query}"`}
          </h2>
          <div className="sr-header-actions">
            <button className="sr-filter-toggle" onClick={() => setFiltersOpen(!filtersOpen)}>
              <SlidersHorizontal size={15} />
              Filters{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}
            </button>
            <div className="sr-sort-wrap">
              <select className="sr-sort" value={sort} onChange={(e) => updateSort(e.target.value)}>
                <option value="relevance">Most Relevant</option>
                <option value="newest">Newest First</option>
                <option value="oldest">Oldest First</option>
                <option value="offers">Most Offers</option>
                <option value="views">Most Viewed</option>
              </select>
              <ChevronDown size={13} className="sr-sort-chevron" />
            </div>
            <button className="sr-view-toggle" onClick={toggleView} title="Toggle view">
              {viewMode === 'list' ? <LayoutGrid size={17} /> : <List size={17} />}
            </button>
          </div>
        </div>
      </div>

      <div className="sr-body">
        {filtersOpen && (
          <aside className="sr-filters">
            <div className="sr-filter-group">
              <label className="sr-filter-label" htmlFor="sr-category-filter">Category</label>
              <select
                id="sr-category-filter"
                className="sr-filter-select"
                value={filters.category}
                onChange={(e) => updateFilters({ category: e.target.value })}
              >
                <option value="">All Categories</option>
                {categories.map((category) => (
                  <option key={category.id} value={String(category.id)}>
                    {getCategoryPath(category, categories)}
                  </option>
                ))}
              </select>
              {categoryError && <p role="alert">{categoryError}</p>}
            </div>
            <div className="sr-filter-group">
              <label className="sr-filter-label">Location</label>
              <input
                className="sr-filter-input"
                type="text"
                placeholder="e.g. Lagos"
                value={filters.location}
                onChange={(e) => updateFilters({ location: e.target.value })}
              />
            </div>
            <div className="sr-filter-group">
              <label className="sr-filter-label">Budget Range</label>
              <div className="sr-filter-range">
                <input
                  className="sr-filter-input"
                  type="number"
                  placeholder="Min"
                  value={filters.budget_min}
                  onChange={(e) => updateFilters({ budget_min: e.target.value })}
                />
                <span>\u2013</span>
                <input
                  className="sr-filter-input"
                  type="number"
                  placeholder="Max"
                  value={filters.budget_max}
                  onChange={(e) => updateFilters({ budget_max: e.target.value })}
                />
              </div>
            </div>
            {activeFilterCount > 0 && (
              <button className="sr-filter-clear" onClick={() => {
                setFilters({ category: '', location: '', budget_min: '', budget_max: '' })
                const sp = new URLSearchParams()
                sp.set('q', query)
                setSearchParams(sp)
              }}>
                <X size={14} /> Clear all filters
              </button>
            )}
          </aside>
        )}

        <div className="sr-results">
          {loading && (
            <DemandFeed
              demands={[]}
              loading
              viewMode={viewMode}
              hasMore={false}
              loadingMore={false}
              newCount={0}
              onLoadNew={() => {}}
              onViewDetails={(id) => nav(`/buyer-requests/${id}`)}
              onSocialAction={() => setShowComingSoon(true)}
              onFollow={handleFollow}
              isSeller={isSeller}
              surface="search"
              sentinelRef={sentinelRef}
            />
          )}

          {error && (
            <div className="sr-error">
              <p>{error}</p>
              <button className="sr-retry-btn" onClick={() => fetchResults(1, false)}>
                <RefreshCw size={14} /> Retry
              </button>
            </div>
          )}

          {!loading && !error && results.length === 0 && (
            <div className="sr-empty">
              <Inbox size={40} strokeWidth={1.2} />
              <h3>No results for &ldquo;{query}&rdquo;</h3>
              <p>Try different keywords or check your filters.</p>
            </div>
          )}

          {!loading && results.length > 0 && (
            <DemandFeed
              demands={results}
              loading={false}
              viewMode={viewMode}
              hasMore={hasMore}
              loadingMore={loadingMore}
              newCount={0}
              onLoadNew={() => {}}
              onViewDetails={(id) => nav(`/buyer-requests/${id}`)}
              onSocialAction={() => setShowComingSoon(true)}
              onFollow={handleFollow}
              isSeller={isSeller}
              surface="search"
              sentinelRef={sentinelRef}
            />
          )}
        </div>
      </div>
    </div>
  )
}
