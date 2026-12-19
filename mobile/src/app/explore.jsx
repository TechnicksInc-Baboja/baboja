import { Feather } from '@expo/vector-icons'
import { useLocalSearchParams, useRouter } from 'expo-router'
import Clock from 'lucide-react-native/icons/clock'
import Compass from 'lucide-react-native/icons/compass'
import Flame from 'lucide-react-native/icons/flame'
import MapPin from 'lucide-react-native/icons/map-pin'
import RefreshCw from 'lucide-react-native/icons/refresh-cw'
import Shuffle from 'lucide-react-native/icons/shuffle'
import Sparkles from 'lucide-react-native/icons/sparkles'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { FlatList, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'

import EmptyState from '../components/feedback/EmptyState'
import ErrorView from '../components/feedback/ErrorView'
import RequestCard from '../components/marketplace/RequestCard'
import RequestCardSkeleton from '../components/feedback/RequestCardSkeleton'
import ScreenContainer from '../components/layout/ScreenContainer'
import StoryTray from '../components/stories/StoryTray'
import { useDiscoveryFlags } from '../context/DiscoveryContext'
import { useSession } from '../context/SessionContext'
import { fetchExploreOverview, fetchExploreSection } from '../services/api/discovery'
import useDemandCardActions, { updateDemandFollowing } from '../hooks/useDemandCardActions'
import { colors, radii, spacing, typography } from '../theme'

const { fontFamily, sizes, weights } = typography
const PAGE_SIZE = 20

const SECTIONS = [
  { key: 'trending', api: 'trending', label: 'Trending Demands', hint: 'Gaining interest right now', Icon: Flame },
  { key: 'near_you', api: 'near-you', label: 'Demands Near You', hint: 'Buyers posting around your area', Icon: MapPin },
  { key: 'recommended', api: 'recommended', label: 'Recommended Demands', hint: 'Based on your interests and activity', Icon: Sparkles },
  { key: 'diverse', api: 'diverse', label: 'Diverse Discovery', hint: 'Categories you have not explored lately', Icon: Shuffle },
  { key: 'recent', api: 'recent', label: 'Recently Published', hint: 'Newest buyer demands', Icon: Clock },
]

const SELLER_RECOMMENDED = {
  key: 'recommended',
  api: 'recommended',
  label: 'Recommended Opportunities',
  hint: 'Ranked by your categories, service areas, delivery coverage and budget fit',
  Icon: Sparkles,
}

function sectionsFor(isSeller, trendingEnabled) {
  const sections = isSeller
    ? [SELLER_RECOMMENDED, ...SECTIONS.filter((section) => section.key !== 'recommended')]
    : SECTIONS
  return sections.filter((section) => section.key !== 'trending' || trendingEnabled)
}

export default function ExploreScreen() {
  const router = useRouter()
  const params = useLocalSearchParams()
  const { isAuthenticated, isBuyer, isSeller, setAuthReturnTo, user } = useSession()
  const { discoveryFlags } = useDiscoveryFlags()

  const locationParam = params.location ? String(params.location) : ''
  const categoryParam = params.category ? String(params.category) : ''
  const sectionParam = params.section ? String(params.section) : ''
  const activeSection = sectionParam || (categoryParam ? 'recent' : '')

  const [overview, setOverview] = useState(null)
  const [overviewLoading, setOverviewLoading] = useState(true)
  const [overviewError, setOverviewError] = useState(null)
  const [overviewReload, setOverviewReload] = useState(0)
  const [page, setPage] = useState(1)
  const [sectionReload, setSectionReload] = useState(0)
  const [sectionResult, setSectionResult] = useState({
    key: '',
    items: [],
    count: 0,
    next: null,
    previous: null,
    error: null,
  })

  const applyFollowResult = useCallback((buyerId, following) => {
    setOverview((current) => {
      if (!current) return current
      const next = { ...current }
      for (const { key } of [...SECTIONS, SELLER_RECOMMENDED]) {
        if (Array.isArray(next[key])) {
          next[key] = updateDemandFollowing(next[key], buyerId, following)
        }
      }
      return next
    })
    setSectionResult((current) => ({
      ...current,
      items: updateDemandFollowing(current.items, buyerId, following),
    }))
  }, [])
  const {
    followBuyer,
    messageBuyer,
    viewBuyerReviews,
    showSocialComingSoon,
  } = useDemandCardActions({ router, onFollowResult: applyFollowResult })

  const sectionKey = `${activeSection}|${categoryParam}|${locationParam}|${page}|${sectionReload}`
  const sectionLoading = Boolean(activeSection) && sectionResult.key !== sectionKey
  const disabled = discoveryFlags.explore_enabled === false || overview?.enabled === false
  const trendingEnabled = overview?.trending_enabled !== false
  const sections = useMemo(
    () => sectionsFor(isSeller, trendingEnabled),
    [isSeller, trendingEnabled]
  )
  const categories = useMemo(
    () => (overview?.categories ?? [])
      .filter((category) => category.count > 0)
      .slice(0, 12)
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })),
    [overview]
  )
  const locations = overview?.locations ?? []
  const activeCategory = categories.find((category) => String(category.id) === categoryParam)
  const activeMeta = sections.find((section) => section.api === activeSection)
  const listTitle = activeSection === 'recent' && categoryParam && !sectionParam
    ? activeCategory?.name || 'Category Demands'
    : activeMeta?.label || 'Explore'
  const listHint = activeSection === 'recent' && categoryParam && !sectionParam
    ? 'Open buyer demands in this category'
    : activeMeta?.hint || ''
  const totalPages = Math.ceil(sectionResult.count / PAGE_SIZE)

  useEffect(() => {
    let active = true
    fetchExploreOverview({ location: locationParam })
      .then((data) => {
        if (active) setOverview(data)
      })
      .catch((error) => {
        if (active) setOverviewError(error?.message || 'Could not load Explore. Please try again.')
      })
      .finally(() => {
        if (active) setOverviewLoading(false)
      })
    return () => { active = false }
  }, [locationParam, overviewReload])

  useEffect(() => {
    if (!activeSection) return undefined
    let active = true
    fetchExploreSection(activeSection, {
      page,
      pageSize: PAGE_SIZE,
      category: categoryParam || undefined,
      location: locationParam || undefined,
    })
      .then((result) => {
        if (active) setSectionResult({ key: sectionKey, ...result, error: null })
      })
      .catch((error) => {
        if (active) {
          setSectionResult({
            key: sectionKey,
            items: [],
            count: 0,
            next: null,
            previous: null,
            error: error?.message || 'Could not load this section.',
          })
        }
      })
    return () => { active = false }
  }, [activeSection, categoryParam, locationParam, page, sectionKey, sectionReload])

  const refreshOverview = useCallback(() => {
    setOverviewLoading(true)
    setOverviewError(null)
    setOverview(null)
    setOverviewReload((value) => value + 1)
  }, [])

  const openDemand = useCallback((id) => {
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

  const renderDemand = useCallback((demand) => (
    <RequestCard
      request={demand}
      onPress={() => openDemand(demand.id)}
      onAction={isSeller || !isAuthenticated ? () => makeOffer(demand.id) : undefined}
      actionLabel={!isAuthenticated ? 'Sign in to Offer' : 'Offer'}
      onFollow={isSeller ? followBuyer : undefined}
      onMessage={isSeller ? messageBuyer : undefined}
      onViewBuyerReviews={isSeller ? viewBuyerReviews : undefined}
      onSocialAction={showSocialComingSoon}
      isSeller={isSeller}
    />
  ), [
    followBuyer,
    isAuthenticated,
    isSeller,
    makeOffer,
    messageBuyer,
    openDemand,
    showSocialComingSoon,
    viewBuyerReviews,
  ])

  const openSection = (api) => {
    setPage(1)
    router.setParams({ section: api, category: categoryParam || '' })
  }

  const selectCategory = (category) => {
    const nextCategory = String(categoryParam) === String(category.id) ? '' : String(category.id)
    setPage(1)
    router.setParams({ category: nextCategory, section: '' })
  }

  const selectLocation = (location) => {
    setOverviewLoading(true)
    setOverviewError(null)
    setOverview(null)
    setPage(1)
    router.setParams({ location })
  }

  const clearFilters = () => {
    setPage(1)
    router.setParams({ category: '', section: '' })
  }

  const retrySection = () => setSectionReload((value) => value + 1)
  const changePage = (nextPage) => setPage(nextPage)

  const controls = (
    <View style={styles.controls}>
      {categories.length > 0 ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.chipRow}
          keyboardShouldPersistTaps="handled"
        >
          {categories.map((category) => {
            const active = String(category.id) === categoryParam
            return (
              <Pressable
                key={category.id}
                onPress={() => selectCategory(category)}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                style={({ pressed }) => [styles.chip, active && styles.chipActive, pressed && styles.pressed]}
              >
                <Text style={[styles.chipText, active && styles.chipTextActive]} numberOfLines={1}>
                  {category.name}
                </Text>
                <Text style={[styles.chipCount, active && styles.chipCountActive]}>{category.count}</Text>
              </Pressable>
            )
          })}
        </ScrollView>
      ) : null}

      {locations.length > 0 ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.chipRow}
          keyboardShouldPersistTaps="handled"
        >
          <Pressable
            onPress={() => selectLocation('')}
            accessibilityRole="button"
            accessibilityState={{ selected: !locationParam }}
            style={({ pressed }) => [styles.locationChip, !locationParam && styles.chipActive, pressed && styles.pressed]}
          >
            <MapPin size={13} color={!locationParam ? colors.primary : colors.gray[500]} />
            <Text style={[styles.locationText, !locationParam && styles.chipTextActive]}>All locations</Text>
          </Pressable>
          {locations.map((location) => {
            const active = location.name === locationParam
            return (
              <Pressable
                key={location.name}
                onPress={() => selectLocation(location.name)}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                style={({ pressed }) => [styles.locationChip, active && styles.chipActive, pressed && styles.pressed]}
              >
                <MapPin size={13} color={active ? colors.primary : colors.gray[500]} />
                <Text style={[styles.locationText, active && styles.chipTextActive]} numberOfLines={1}>
                  {location.name} ({location.count})
                </Text>
              </Pressable>
            )
          })}
        </ScrollView>
      ) : null}
    </View>
  )

  const header = (
    <View style={styles.header}>
      <View style={styles.titleRow}>
        <Compass size={22} color={colors.primary} />
        <Text style={styles.title}>Explore</Text>
        <Pressable
          onPress={refreshOverview}
          disabled={overviewLoading}
          accessibilityRole="button"
          accessibilityLabel="Refresh Explore"
          style={({ pressed }) => [styles.refresh, pressed && styles.pressed]}
        >
          <RefreshCw size={16} color={overviewLoading ? colors.gray[400] : colors.gray[600]} />
        </Pressable>
      </View>
      <Text style={styles.subtitle}>
        {isSeller
          ? 'Find buyer opportunities ranked to your business — matching categories, service areas, delivery coverage and fresh demands.'
          : 'Discover buyer demands beyond your feed — trending requests, buyers near you, categories you have not visited and fresh demands.'}
      </Text>
      {isBuyer ? <StoryTray isBuyer user={user} /> : null}
      {controls}
    </View>
  )

  if (activeSection) {
    return (
      <ScreenContainer edges={['left', 'right']}>
        <FlatList
          data={sectionLoading ? [] : sectionResult.items}
          keyExtractor={(item) => String(item.id)}
          renderItem={({ item }) => renderDemand(item)}
          ListHeaderComponent={(
            <View>
              {header}
              <View style={styles.sectionHead}>
                <View style={styles.sectionCopy}>
                  <Text style={styles.sectionTitle}>{listTitle}</Text>
                  <Text style={styles.sectionHint}>{listHint}</Text>
                </View>
                <Pressable
                  onPress={clearFilters}
                  accessibilityRole="button"
                  style={({ pressed }) => [styles.back, pressed && styles.pressed]}
                >
                  <Feather name="arrow-left" size={14} color={colors.primary} />
                  <Text style={styles.backText}>Explore</Text>
                </Pressable>
              </View>
            </View>
          )}
          ListEmptyComponent={
            disabled ? (
              <EmptyState
                icon="compass"
                title="Explore is unavailable"
                description="An administrator has paused Explore. Your Feed and buyer demands are unaffected."
              />
            ) : sectionLoading ? (
              <RequestCardSkeleton count={4} showOfferAction={isSeller || !isAuthenticated} />
            ) : sectionResult.error ? (
              <ErrorView message={sectionResult.error} onRetry={retrySection} />
            ) : (
              <EmptyState
                icon="inbox"
                title="Nothing here yet"
                description="No active buyer demands match this section right now."
              />
            )
          }
          ListFooterComponent={
            !disabled && !sectionLoading && !sectionResult.error && totalPages > 1 ? (
              <View style={styles.pagination}>
                <Pressable
                  disabled={page <= 1}
                  onPress={() => changePage(page - 1)}
                  accessibilityRole="button"
                  accessibilityLabel="Previous Explore page"
                  style={({ pressed }) => [styles.pageButton, page <= 1 && styles.pageButtonDisabled, pressed && styles.pressed]}
                >
                  <Feather name="chevron-left" size={16} color={page <= 1 ? colors.gray[400] : colors.gray[700]} />
                  <Text style={[styles.pageText, page <= 1 && styles.pageTextDisabled]}>Previous</Text>
                </Pressable>
                <View style={styles.pageInfo}>
                  <Text style={styles.pageNumber}>Page {page} of {totalPages}</Text>
                  <Text style={styles.pageCount}>{sectionResult.count} demands</Text>
                </View>
                <Pressable
                  disabled={page >= totalPages}
                  onPress={() => changePage(page + 1)}
                  accessibilityRole="button"
                  accessibilityLabel="Next Explore page"
                  style={({ pressed }) => [styles.pageButton, page >= totalPages && styles.pageButtonDisabled, pressed && styles.pressed]}
                >
                  <Text style={[styles.pageText, page >= totalPages && styles.pageTextDisabled]}>Next</Text>
                  <Feather name="chevron-right" size={16} color={page >= totalPages ? colors.gray[400] : colors.gray[700]} />
                </Pressable>
              </View>
            ) : null
          }
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
        />
      </ScreenContainer>
    )
  }

  const hasOverviewItems = sections.some((section) => (overview?.[section.key] ?? []).length > 0)

  return (
    <ScreenContainer edges={['left', 'right']}>
      <ScrollView contentContainerStyle={styles.listContent} showsVerticalScrollIndicator={false}>
        {header}
        {disabled ? (
          <EmptyState
            icon="compass"
            title="Explore is unavailable"
            description="An administrator has paused Explore. Your Feed and buyer demands are unaffected."
          />
        ) : overviewLoading ? (
          <RequestCardSkeleton count={3} showOfferAction={isSeller || !isAuthenticated} />
        ) : overviewError ? (
          <ErrorView message={overviewError} onRetry={refreshOverview} />
        ) : sections.map((section) => {
          const items = overview?.[section.key] ?? []
          if (items.length === 0) return null
          const Icon = section.Icon
          return (
            <View key={section.api} style={styles.section}>
              <View style={styles.sectionHead}>
                <View style={styles.sectionCopy}>
                  <View style={styles.sectionTitleRow}>
                    <Icon size={17} color={colors.primary} />
                    <Text style={styles.sectionTitle}>{section.label}</Text>
                  </View>
                  <Text style={styles.sectionHint}>{section.hint}</Text>
                </View>
                <Pressable
                  onPress={() => openSection(section.api)}
                  accessibilityRole="button"
                  style={({ pressed }) => [styles.seeAll, pressed && styles.pressed]}
                >
                  <Text style={styles.seeAllText}>See all</Text>
                  <Feather name="chevron-right" size={14} color={colors.primary} />
                </Pressable>
              </View>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.horizontalList}
              >
                {items.map((demand) => (
                  <View key={demand.id} style={styles.demandCard}>
                    {renderDemand(demand)}
                  </View>
                ))}
              </ScrollView>
            </View>
          )
        })}
        {!disabled && !overviewLoading && !overviewError && overview && !hasOverviewItems ? (
          <EmptyState
            icon="compass"
            title="Explore is quiet right now"
            description="When buyers publish demands, trending and nearby requests will appear here."
          />
        ) : null}
      </ScrollView>
    </ScreenContainer>
  )
}

const styles = StyleSheet.create({
  listContent: {
    padding: spacing.page,
    paddingBottom: spacing[4],
    gap: spacing[3],
  },
  header: {
    gap: spacing[1],
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[1],
  },
  title: {
    flex: 1,
    fontFamily,
    fontSize: sizes.lg,
    fontWeight: weights.bold,
    color: colors.secondary,
  },
  subtitle: {
    fontFamily,
    fontSize: sizes.sm,
    lineHeight: 20,
    color: colors.gray[600],
  },
  refresh: {
    width: 38,
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
  },
  controls: {
    gap: spacing[1],
    marginTop: spacing[1],
  },
  chipRow: {
    flexDirection: 'row',
    gap: spacing[1],
    paddingVertical: 2,
    paddingRight: spacing[2],
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 38,
    paddingHorizontal: 12,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
  },
  chipActive: {
    borderColor: colors.primary,
    backgroundColor: colors.primaryLight,
  },
  chipText: {
    fontFamily,
    fontSize: 12.5,
    fontWeight: weights.semibold,
    color: colors.gray[700],
  },
  chipTextActive: {
    color: colors.primaryDark,
  },
  chipCount: {
    fontFamily,
    fontSize: 11,
    fontWeight: weights.bold,
    color: colors.gray[500],
  },
  chipCountActive: {
    color: colors.primary,
  },
  locationChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    minHeight: 38,
    paddingHorizontal: 12,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
  },
  locationText: {
    fontFamily,
    fontSize: 12,
    fontWeight: weights.medium,
    color: colors.gray[600],
  },
  section: {
    gap: spacing[1],
  },
  sectionHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing[2],
  },
  sectionCopy: {
    flex: 1,
    minWidth: 0,
  },
  sectionTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  sectionTitle: {
    fontFamily,
    fontSize: 16,
    fontWeight: weights.bold,
    color: colors.secondary,
  },
  sectionHint: {
    marginTop: 3,
    fontFamily,
    fontSize: 12.5,
    lineHeight: 18,
    color: colors.gray[500],
  },
  seeAll: {
    minHeight: 40,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  seeAllText: {
    fontFamily,
    fontSize: 12.5,
    fontWeight: weights.semibold,
    color: colors.primary,
  },
  back: {
    minHeight: 40,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  backText: {
    fontFamily,
    fontSize: 12.5,
    fontWeight: weights.semibold,
    color: colors.primary,
  },
  horizontalList: {
    flexDirection: 'row',
    gap: spacing[2],
    paddingRight: spacing[2],
    paddingVertical: 2,
  },
  demandCard: {
    width: 300,
  },
  pagination: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[1],
    marginTop: spacing[2],
    paddingTop: spacing[2],
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  pageButton: {
    flex: 1,
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    borderRadius: radii.sm,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
  },
  pageButtonDisabled: {
    backgroundColor: colors.gray[50],
    borderColor: colors.gray[200],
  },
  pageText: {
    fontFamily,
    fontSize: 11.5,
    fontWeight: weights.semibold,
    color: colors.gray[700],
  },
  pageTextDisabled: {
    color: colors.gray[400],
  },
  pageInfo: {
    flex: 1.4,
    alignItems: 'center',
    paddingHorizontal: 4,
  },
  pageNumber: {
    fontFamily,
    fontSize: 11.5,
    fontWeight: weights.bold,
    color: colors.gray[800],
  },
  pageCount: {
    marginTop: 2,
    fontFamily,
    fontSize: 10.5,
    color: colors.gray[500],
    textAlign: 'center',
  },
  pressed: {
    opacity: 0.75,
  },
})
