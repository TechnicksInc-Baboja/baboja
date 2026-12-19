import { Feather } from '@expo/vector-icons'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useCallback, useEffect, useState } from 'react'
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native'

import EmptyState from '../components/feedback/EmptyState'
import ErrorView from '../components/feedback/ErrorView'
import FilterSheet from '../components/marketplace/FilterSheet'
import RequestCard from '../components/marketplace/RequestCard'
import RequestCardSkeleton from '../components/feedback/RequestCardSkeleton'
import ScreenContainer from '../components/layout/ScreenContainer'
import SearchBar from '../components/common/SearchBar'
import { useSession } from '../context/SessionContext'
import { fetchCategories, searchRequests } from '../services/api/handlers'
import useDemandCardActions, { updateDemandFollowing } from '../hooks/useDemandCardActions'
import { colors, radii, spacing, typography } from '../theme'

const { fontFamily, sizes, weights } = typography

const SORT_OPTIONS = [
  { label: 'Newest', value: 'newest' },
  { label: 'Oldest', value: 'oldest' },
  { label: 'Most Offers', value: 'offers' },
]

const DEFAULT_FILTERS = { category: '', location: '', budgetMin: '', budgetMax: '', urgency: '', postedTime: '' }

/**
 * Search — website's /search results screen. The query lives in the URL
 * (?q=), so results refetch from mockHandlers.searchRequests whenever the
 * query or a filter/sort changes. "Newest" is the demo's relevance order.
 */
export default function SearchScreen() {
  const router = useRouter()
  const params = useLocalSearchParams()
  const query = params.q ? String(params.q) : ''
  const { isSeller } = useSession()

  const [input, setInput] = useState(query)
  const [filters, setFilters] = useState(DEFAULT_FILTERS)
  const [sortBy, setSortBy] = useState('newest')
  const [sheetOpen, setSheetOpen] = useState(false)

  const [categories, setCategories] = useState([])
  const [categoryError, setCategoryError] = useState(null)
  const [results, setResults] = useState([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)
  const [savedIds, setSavedIds] = useState(() => new Set())

  const applyFollowResult = useCallback((buyerId, following) => {
    setResults((current) => updateDemandFollowing(current, buyerId, following))
  }, [])
  const {
    followBuyer,
    messageBuyer,
    viewBuyerReviews,
    showSocialComingSoon,
  } = useDemandCardActions({ router, onFollowResult: applyFollowResult })

  useEffect(() => { setInput(query) }, [query])

  useEffect(() => {
    fetchCategories().then(setCategories).catch((err) => {
      setCategories([])
      setCategoryError(err?.message || 'Could not load categories.')
    })
  }, [])

  useEffect(() => {
    if (!query) {
      setResults([])
      setLoading(false)
      setError(false)
      return
    }
    let active = true
    setLoading(true)
    setError(false)
    searchRequests(query, { ...filters, sortBy })
      .then((items) => { if (active) setResults(items) })
      .catch(() => { if (active) setError(true) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, filters, sortBy, reloadKey])

  const submitSearch = useCallback(() => {
    const q = input.trim()
    if (!q) return
    router.setParams({ q })
  }, [input, router])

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
    router.push(`/offers/create?buyer_request=${id}`)
  }, [router])

  const resetFilters = useCallback(() => {
    setFilters(DEFAULT_FILTERS)
    setSortBy('newest')
  }, [])

  const activeFilterCount = [filters.category, filters.location, filters.budgetMin, filters.budgetMax, filters.urgency, filters.postedTime]
    .filter(Boolean).length

  const header = (
    <View>
      <SearchBar
        value={input}
        onChangeText={setInput}
        onClear={() => { setInput(''); router.setParams({ q: '' }) }}
        onSubmit={submitSearch}
        placeholder="Search demands, products, or categories…"
      />

      {query ? (
        <>
          <View style={styles.toolbar}>
            <Text style={styles.countText}>
              {loading ? 'Searching…' : `${results.length} result${results.length !== 1 ? 's' : ''} for "${query}"`}
            </Text>
            <Pressable
              style={({ pressed }) => [styles.filterBtn, pressed && styles.pressed]}
              onPress={() => setSheetOpen(true)}
              accessibilityRole="button"
              accessibilityLabel="Open filters"
            >
              <Feather name="sliders" size={14} color={colors.primary} />
              <Text style={styles.filterBtnText}>Filters</Text>
              {activeFilterCount > 0 ? (
                <View style={styles.filterBadge}>
                  <Text style={styles.filterBadgeText}>{activeFilterCount}</Text>
                </View>
              ) : null}
            </Pressable>
          </View>

          <View style={styles.sortRow}>
            <Text style={styles.sortLabel}>Sort</Text>
            {SORT_OPTIONS.map((option) => {
              const active = sortBy === option.value
              return (
                <Pressable
                  key={option.value}
                  style={({ pressed }) => [styles.sortChip, active && styles.sortChipActive, pressed && styles.pressed]}
                  onPress={() => setSortBy(option.value)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  accessibilityLabel={`Sort: ${option.label}`}
                >
                  <Text style={[styles.sortChipText, active && styles.sortChipTextActive]}>{option.label}</Text>
                </Pressable>
              )
            })}
          </View>
        </>
      ) : null}
    </View>
  )

  return (
    <ScreenContainer edges={['left', 'right', 'bottom']}>
      <FlatList
        data={results}
        keyExtractor={(item) => String(item.id)}
        renderItem={({ item }) => (
          <RequestCard
            request={item}
            onPress={() => openRequest(item.id)}
            onSave={() => toggleSave(String(item.id))}
            saved={savedIds.has(String(item.id))}
            onAction={isSeller ? () => makeOffer(item.id) : undefined}
            onFollow={isSeller ? followBuyer : undefined}
            onMessage={isSeller ? messageBuyer : undefined}
            onViewBuyerReviews={isSeller ? viewBuyerReviews : undefined}
            onSocialAction={showSocialComingSoon}
            isSeller={isSeller}
          />
        )}
        ListHeaderComponent={header}
        ListEmptyComponent={
          !query ? (
            <EmptyState icon="search" title="Search the marketplace" description="Search for a product, category, or location to find buyer demands." />
          ) : loading ? (
            <RequestCardSkeleton count={4} showSaveAction showOfferAction={isSeller} />
          ) : error ? (
            <ErrorView message="We couldn’t complete your search right now." onRetry={() => setReloadKey((k) => k + 1)} />
          ) : (
            <EmptyState icon="search" title={`No results for "${query}"`} description="Try different keywords or check your filters." />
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
        onChange={setFilters}
        onClear={resetFilters}
        categories={categories}
        categoryError={categoryError}
      />
    </ScreenContainer>
  )
}

const styles = StyleSheet.create({
  toolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing[1],
    marginTop: spacing[2],
  },
  countText: {
    flex: 1,
    fontFamily,
    fontSize: 14,
    fontWeight: weights.semibold,
    color: colors.secondary,
  },
  filterBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 36,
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
    marginTop: spacing[1],
    marginBottom: spacing[1],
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