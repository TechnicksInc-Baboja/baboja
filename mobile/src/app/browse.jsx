import { Feather } from '@expo/vector-icons'
import { AppState, FlatList, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { Redirect, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router'
import { useCallback, useEffect, useRef, useState } from 'react'

import CategoryChips from '../components/marketplace/CategoryChips'
import EmptyState from '../components/feedback/EmptyState'
import ErrorView from '../components/feedback/ErrorView'
import FilterSheet from '../components/marketplace/FilterSheet'
import RequestCard from '../components/marketplace/RequestCard'
import RequestCardSkeleton from '../components/feedback/RequestCardSkeleton'
import ScreenContainer from '../components/layout/ScreenContainer'
import SearchBar from '../components/common/SearchBar'
import StoryTray from '../components/stories/StoryTray'
import { useSession } from '../context/SessionContext'
import { fetchCategories, fetchDemandFeed, fetchMyRequests } from '../services/api/handlers'
import useDemandCardActions, { updateDemandFollowing } from '../hooks/useDemandCardActions'
import { colors, radii, spacing, typography } from '../theme'

const { fontFamily, sizes, weights } = typography

const SORT_OPTIONS = [
  { label: 'Newest', value: 'newest' },
  { label: 'Oldest', value: 'oldest' },
  { label: 'Most Offers', value: 'offers' },
]

const FEED_TABS = [
  { key: 'for-you', label: 'For You', icon: 'star' },
  { key: 'following', label: 'Following', icon: 'users', sellerOnly: true },
  { key: 'nearby', label: 'Nearby', icon: 'map-pin' },
  { key: 'latest', label: 'Latest', icon: 'clock' },
]

const DEFAULT_FILTERS = { category: '', location: '', budgetMin: '', budgetMax: '', urgency: '', postedTime: '' }

function visibleDemands(items, userId, isBuyer) {
  if (!isBuyer || userId == null) return items
  return items.filter((demand) => (
    String(demand?.buyer_id) !== String(userId)
    || demand?.moderation_status === 'approved'
  ))
}

function matchesFilters(request, search, filters, categories) {
  const normalizedSearch = String(search ?? '').trim().toLowerCase()
  if (normalizedSearch) {
    const text = [
      request.title,
      request.description,
      request.category_name,
      request.location,
    ].filter(Boolean).join(' ').toLowerCase()
    if (!normalizedSearch.split(/\s+/).every((term) => text.includes(term))) return false
  }

  if (filters.category) {
    const selected = categories.find((category) => (
      String(category.id) === String(filters.category)
      || category.slug === String(filters.category)
      || category.name === String(filters.category)
    ))
    const requestCategoryId = request.category?.id ?? request.category ?? request.category_id
    let current = categories.find((category) => (
      String(category.id) === String(requestCategoryId)
      || category.slug === String(requestCategoryId)
    ))
    if (!current) {
      current = categories.find((category) => category.name === request.category_name)
    }
    let matches = !selected && String(request.category_name ?? '') === String(filters.category)
    while (selected && current) {
      if (String(current.id) === String(selected.id)) {
        matches = true
        break
      }
      current = current.parent
        ? categories.find((category) => String(category.id) === String(current.parent))
        : null
    }
    if (!matches) return false
  }
  if (filters.location && !String(request.location ?? '').toLowerCase().includes(String(filters.location).toLowerCase())) {
    return false
  }
  const budget = Number(request.budget)
  if (filters.budgetMin && (!Number.isFinite(budget) || budget < Number(filters.budgetMin))) return false
  if (filters.budgetMax && (!Number.isFinite(budget) || budget > Number(filters.budgetMax))) return false
  if (filters.urgency && filters.urgency !== 'any' && request.urgency !== filters.urgency) return false

  if (filters.postedTime) {
    const createdAt = Date.parse(request.created_at)
    if (!Number.isFinite(createdAt)) return false
    const threshold = new Date()
    if (filters.postedTime === 'today') threshold.setHours(0, 0, 0, 0)
    else if (filters.postedTime === 'week') threshold.setDate(threshold.getDate() - 7)
    else if (filters.postedTime === 'month') threshold.setDate(threshold.getDate() - 30)
    if (createdAt < threshold.getTime()) return false
  }

  return true
}

function useDebouncedValue(value, delay = 300) {
  const [debounced, setDebounced] = useState(value)
  const timer = useRef(null)
  useEffect(() => {
    timer.current = setTimeout(() => setDebounced(value), delay)
    return () => clearTimeout(timer.current)
  }, [value, delay])
  return debounced
}

/**
 * Browse — "All Demands", available to sellers and guests. Buyers use Explore.
 * The website's BrowseDemands page as a native screen: local search, filter
 * sheet, sort, and the demands feed.
 */
export default function BrowseScreen() {
  const { isBuyer } = useSession()
  return isBuyer ? <Redirect href="/explore" /> : <BrowseDemandsScreen />
}

function BrowseDemandsScreen() {
  const router = useRouter()
  const { category: categoryParam } = useLocalSearchParams()
  const { isAuthenticated, isBuyer, isSeller, setAuthReturnTo, user } = useSession()
  const userId = user?.id

  const [search, setSearch] = useState('')
  const debouncedSearch = useDebouncedValue(search)
  const [filters, setFilters] = useState(DEFAULT_FILTERS)
  const [appliedCategoryParam, setAppliedCategoryParam] = useState(categoryParam)
  const [sortBy, setSortBy] = useState('newest')
  const [sheetOpen, setSheetOpen] = useState(false)

  const [categories, setCategories] = useState([])
  const [categoryError, setCategoryError] = useState(null)
  const [requests, setRequests] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [feedEnabled, setFeedEnabled] = useState(true)
  const [activeTab, setActiveTab] = useState('for-you')
  const [reloadKey, setReloadKey] = useState(0)
  const [savedIds, setSavedIds] = useState(() => new Set())

  const applyFollowResult = useCallback((buyerId, following) => {
    setRequests((current) => updateDemandFollowing(current, buyerId, following))
  }, [])
  const {
    followBuyer,
    messageBuyer,
    viewBuyerReviews,
    showSocialComingSoon,
  } = useDemandCardActions({ router, onFollowResult: applyFollowResult })

  // Category shortcut from the home chips links here with ?category=...
  if (categoryParam !== appliedCategoryParam) {
    setAppliedCategoryParam(categoryParam)
    if (categoryParam != null) {
      setFilters((prev) => ({ ...prev, category: String(categoryParam) }))
    }
  }

  useEffect(() => {
    fetchCategories().then(setCategories).catch((err) => {
      setCategories([])
      setCategoryError(err?.message || 'Could not load categories.')
    })
  }, [])

  useEffect(() => {
    let active = true
    fetchDemandFeed({
      search: debouncedSearch,
      ...filters,
      tab: activeTab,
      sortBy,
    })
      .then((feed) => {
        if (!active) return
        setFeedEnabled(feed.feedEnabled)
        const filtered = feed.items.filter((item) => matchesFilters(item, debouncedSearch, filters, categories))
        setRequests(visibleDemands(filtered, userId, isBuyer))
      })
      .catch(() => { if (active) setError(true) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [debouncedSearch, filters, activeTab, sortBy, reloadKey, isBuyer, userId, categories])

  useFocusEffect(
    useCallback(() => {
      if (!isBuyer || userId == null) return undefined
      let active = true
      let inFlight = false

      const pollApprovedDemands = async () => {
        if (!active || AppState.currentState !== 'active' || inFlight) return
        inFlight = true
        try {
          const ownRequests = await fetchMyRequests()
          if (!active) return
          const newlyApproved = ownRequests.filter((request) => (
            String(request.buyer_id) === String(userId)
            && request.moderation_status === 'approved'
            && matchesFilters(request, debouncedSearch, filters, categories)
          ))
          setRequests((current) => {
            const knownIds = new Set(current.map((request) => String(request.id)))
            const unseen = newlyApproved.filter((request) => !knownIds.has(String(request.id)))
            return unseen.length ? [...unseen, ...current] : current
          })
        } catch {
          // Keep the current feed; the next focused poll retries.
        } finally {
          inFlight = false
        }
      }

      const interval = setInterval(pollApprovedDemands, 15000)
      return () => {
        active = false
        clearInterval(interval)
      }
    }, [isBuyer, userId, debouncedSearch, filters, categories])
  )

  const toggleSave = useCallback((id) => {
    setSavedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }, [])

  const openRequest = useCallback((id) => {
    router.push(`/buyer-requests/${id}`)
  }, [router])

  const makeOffer = useCallback((id) => {
    const offerPath = `/offers/create?buyer_request=${id}`
    if (!isAuthenticated) {
      setAuthReturnTo(offerPath)
      router.push('/login')
      return
    }
    router.push(offerPath)
  }, [isAuthenticated, router, setAuthReturnTo])

  const prepareDemandReload = useCallback(() => {
    setLoading(true)
    setError(false)
  }, [])

  const changeSearch = useCallback((value) => {
    setSearch(value)
    prepareDemandReload()
  }, [prepareDemandReload])

  const openCategory = useCallback((categoryId) => {
    setFilters((prev) => ({ ...prev, category: String(categoryId) }))
    prepareDemandReload()
  }, [prepareDemandReload])

  const resetFilters = useCallback(() => {
    setFilters(DEFAULT_FILTERS)
    setSortBy('newest')
    prepareDemandReload()
  }, [prepareDemandReload])

  const activeFilterCount = [filters.category, filters.location, filters.budgetMin, filters.budgetMax, filters.urgency, filters.postedTime]
    .filter(Boolean).length
  const feedHint = activeTab === 'for-you'
    ? null
    : activeTab === 'following'
      ? 'Demands from buyers you follow.'
      : activeTab === 'nearby'
        ? filters.location
          ? `Demands near ${filters.location}.`
          : 'Demands near your saved area. Set a location in Filters to change it.'
        : 'Every active demand, newest first.'

  const header = (
    <View>
      <Text style={styles.title}>{isSeller ? 'Buyer Opportunities' : 'Demand Feed'}</Text>
      <Text style={styles.subtitle}>
        {isSeller
          ? 'Ranked by your categories, service areas, budget fit and current capacity.'
          : isAuthenticated
            ? 'Personalised to your interests, the buyers you follow and what is happening near you.'
            : 'A random mix of public, active buyer demands from across the platform.'}
      </Text>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.feedTabs}
        accessibilityRole="tablist"
        accessibilityLabel="Demand feed views"
      >
        {FEED_TABS.filter((tab) => !tab.sellerOnly || isSeller).map((tab) => {
          const selected = activeTab === tab.key
          return (
            <Pressable
              key={tab.key}
              onPress={() => {
                if (activeTab === tab.key) return
                setActiveTab(tab.key)
                prepareDemandReload()
              }}
              style={({ pressed }) => [
                styles.feedTab,
                selected && styles.feedTabActive,
                pressed && styles.pressed,
              ]}
              accessibilityRole="tab"
              accessibilityState={{ selected }}
              accessibilityLabel={tab.label}
            >
              <Feather
                name={tab.icon}
                size={14}
                color={selected ? colors.white : colors.gray[600]}
              />
              <Text style={[styles.feedTabText, selected && styles.feedTabTextActive]}>
                {tab.label}
              </Text>
            </Pressable>
          )
        })}
      </ScrollView>

      {feedHint ? <Text style={styles.feedHint}>{feedHint}</Text> : null}

      {isSeller ? <StoryTray isSeller={isSeller} user={user} /> : null}

      <View style={styles.toolbar}>
        <SearchBar value={search} onChangeText={changeSearch} onClear={() => changeSearch('')} />
        <Pressable
          style={({ pressed }) => [styles.filterBtn, pressed && styles.pressed]}
          onPress={() => setSheetOpen(true)}
          accessibilityRole="button"
          accessibilityLabel="Open filters"
        >
          <Feather name="sliders" size={15} color={colors.primary} />
          <Text style={styles.filterBtnText}>Filters</Text>
          {activeFilterCount > 0 ? (
            <View style={styles.filterBadge}>
              <Text style={styles.filterBadgeText}>{activeFilterCount}</Text>
            </View>
          ) : null}
        </Pressable>
      </View>

      {activeTab === 'latest' ? (
        <View style={styles.sortRow}>
          <Text style={styles.sortLabel}>Sort</Text>
          {SORT_OPTIONS.map((option) => {
            const active = sortBy === option.value
            return (
              <Pressable
                key={option.value}
                style={({ pressed }) => [styles.sortChip, active && styles.sortChipActive, pressed && styles.pressed]}
                onPress={() => {
                  if (sortBy === option.value) return
                  setSortBy(option.value)
                  prepareDemandReload()
                }}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                accessibilityLabel={`Sort: ${option.label}`}
              >
                <Text style={[styles.sortChipText, active && styles.sortChipTextActive]}>{option.label}</Text>
              </Pressable>
            )
          })}
        </View>
      ) : null}

      <View style={styles.countRow}>
        {!loading ? (
          <Text style={styles.countText}>
            {requests.length} demand{requests.length !== 1 ? 's' : ''} found
          </Text>
        ) : null}
      </View>

      {filters.category ? (
        <View style={styles.categoryRow}>
          <CategoryChips
            categories={categories.filter((category) => !category.parent)}
            selected={filters.category}
            onSelect={openCategory}
          />
        </View>
      ) : null}
    </View>
  )

  return (
    <ScreenContainer edges={['left', 'right']}>
      <FlatList
        data={requests}
        keyExtractor={(item) => String(item.id)}
        renderItem={({ item }) => (
          <RequestCard
            request={item}
            onPress={() => openRequest(item.id)}
            onSave={() => toggleSave(String(item.id))}
            saved={savedIds.has(String(item.id))}
            onAction={isSeller || !isAuthenticated ? () => makeOffer(item.id) : undefined}
            actionLabel={!isAuthenticated ? 'Sign in to Offer' : 'Offer'}
            onFollow={isSeller ? followBuyer : undefined}
            onMessage={isSeller ? messageBuyer : undefined}
            onViewBuyerReviews={isSeller ? viewBuyerReviews : undefined}
            onSocialAction={showSocialComingSoon}
            isSeller={isSeller}
          />
        )}
        ListHeaderComponent={header}
        ListEmptyComponent={
          loading ? (
            <RequestCardSkeleton count={5} showSaveAction showOfferAction={isSeller || !isAuthenticated} />
          ) : error ? (
            <ErrorView message="We couldn’t load the demands feed right now." onRetry={() => {
              prepareDemandReload()
              setReloadKey((key) => key + 1)
            }} />
          ) : (
            !feedEnabled ? (
              <EmptyState
                icon="sliders"
                title="Demand feed paused"
                description="An administrator has temporarily paused public demand discovery."
              />
            ) : (
              <EmptyState
                icon="inbox"
                title={activeFilterCount > 0 ? 'No matching demands found' : 'No demands yet'}
                description={
                  activeFilterCount > 0
                    ? 'Try adjusting your filters or search terms.'
                    : 'There are no open buyer requests right now. Check back later.'
                }
                actionLabel={activeFilterCount > 0 ? 'Adjust Filters' : undefined}
                onAction={resetFilters}
              />
            )
          )
        }
        contentContainerStyle={styles.listContent}
        style={styles.list}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      />

      <FilterSheet
        visible={sheetOpen}
        onClose={() => setSheetOpen(false)}
        filters={filters}
        onChange={(nextFilters) => {
          setFilters(nextFilters)
          prepareDemandReload()
        }}
        onClear={resetFilters}
        categories={categories}
        categoryError={categoryError}
      />
    </ScreenContainer>
  )
}

const styles = StyleSheet.create({
  title: {
    fontFamily,
    fontSize: sizes.lg,
    fontWeight: weights.bold,
    color: colors.secondary,
  },
  subtitle: {
    fontFamily,
    fontSize: sizes.sm,
    color: colors.gray[600],
    marginTop: 2,
    marginBottom: spacing[2],
    lineHeight: 20,
  },
  feedTabs: {
    flexDirection: 'row',
    gap: spacing[1],
    paddingVertical: spacing[2],
    paddingRight: spacing[2],
  },
  feedTab: {
    minHeight: 40,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: spacing[3],
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: colors.gray[200],
    backgroundColor: colors.white,
  },
  feedTabActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  feedTabText: {
    fontFamily,
    fontSize: 12,
    fontWeight: weights.semibold,
    color: colors.gray[700],
  },
  feedTabTextActive: {
    color: colors.white,
  },
  feedHint: {
    fontFamily,
    fontSize: 11,
    lineHeight: 16,
    color: colors.gray[500],
    marginBottom: spacing[2],
  },
  toolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[1],
  },
  filterBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 44,
    paddingHorizontal: 12,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.primary,
    backgroundColor: colors.white,
  },
  filterBtnText: {
    fontFamily,
    fontSize: 13,
    fontWeight: weights.semibold,
    color: colors.primary,
  },
  filterBadge: {
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  filterBadgeText: {
    fontFamily,
    fontSize: 11,
    fontWeight: weights.bold,
    color: colors.white,
  },
  sortRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[1],
    marginTop: spacing[2],
  },
  sortLabel: {
    fontFamily,
    fontSize: 13,
    fontWeight: weights.semibold,
    color: colors.gray[500],
    marginRight: 2,
  },
  sortChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radii.pill,
    backgroundColor: colors.gray[100],
    borderWidth: 1,
    borderColor: colors.gray[200],
  },
  sortChipActive: {
    backgroundColor: colors.secondary,
    borderColor: colors.secondary,
  },
  sortChipText: {
    fontFamily,
    fontSize: 12,
    fontWeight: weights.medium,
    color: colors.gray[700],
  },
  sortChipTextActive: {
    color: colors.white,
    fontWeight: weights.semibold,
  },
  countRow: {
    marginTop: spacing[2],
    marginBottom: spacing[1],
  },
  countText: {
    fontFamily,
    fontSize: 12.5,
    color: colors.gray[500],
  },
  categoryRow: {
    marginTop: spacing[1],
    marginBottom: spacing[2],
  },
  pressed: {
    opacity: 0.85,
  },
  list: {
    flex: 1,
  },
  listContent: {
    gap: spacing[2],
    paddingBottom: spacing[4],
  },
})