import { Feather } from '@expo/vector-icons'
import { LinearGradient } from 'expo-linear-gradient'
import { useFocusEffect, useIsFocused, useRouter } from 'expo-router'
import { useCallback, useEffect, useRef, useState } from 'react'
import {
  ActivityIndicator,
  AppState,
  FlatList,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native'
import { StatusBar } from 'expo-status-bar'

import EmptyState from '../components/feedback/EmptyState'
import ErrorView from '../components/feedback/ErrorView'
import AppButton from '../components/forms/AppButton'
import ReelCard from '../components/reels/ReelCard'
import ReelComposer from '../components/reels/ReelComposer'
import ScreenContainer from '../components/layout/ScreenContainer'
import { useSession } from '../context/SessionContext'
import { fetchMyReels, fetchReelsFeed } from '../services/api/reels'
import { colors, radii, spacing, typography } from '../theme'

const { fontFamily, sizes, weights } = typography
const PAGE_SIZE = 20
const VIEWABILITY_CONFIG = { itemVisiblePercentThreshold: 65 }

export default function ReelsScreen() {
  const router = useRouter()
  const isFocused = useIsFocused()
  const { isBuyer, isSeller } = useSession()
  const sellerOnly = isSeller && !isBuyer
  const { height: windowHeight } = useWindowDimensions()
  const [tab, setTab] = useState('feed')
  const activeTab = sellerOnly ? 'feed' : tab
  const [items, setItems] = useState([])
  const [count, setCount] = useState(0)
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState(null)
  const [activeIndex, setActiveIndex] = useState(0)
  const [fullScreen, setFullScreen] = useState(false)
  const [fullScreenIndex, setFullScreenIndex] = useState(0)
  const [fullScreenHeight, setFullScreenHeight] = useState(windowHeight)
  const [appIsActive, setAppIsActive] = useState(
    AppState.currentState !== 'background' && AppState.currentState !== 'inactive',
  )
  const [feedHeight, setFeedHeight] = useState(480)
  const [muted, setMuted] = useState(Platform.OS === 'web')
  const [composerOpen, setComposerOpen] = useState(false)
  const [pricing, setPricing] = useState({
    sellerPostFee: null,
    sellerReelDurationHours: null,
    commentAccessFee: null,
    commentAccessHours: null,
  })
  const feedRef = useRef(null)
  const [limits, setLimits] = useState({
    enabled: true,
    maxDurationMs: 60000,
    maxVideoBytes: 50 * 1024 * 1024,
    allowedFormats: ['mp4', 'webm', 'mov'],
  })
  const canPlayVideos = isFocused && appIsActive

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      setAppIsActive(state === 'active')
      if (state !== 'active') setFullScreen(false)
    })
    return () => subscription.remove()
  }, [])

  const loadCurrent = useCallback(async ({ showSpinner = true, isCurrent = () => true } = {}) => {
    if (showSpinner) setLoading(true)
    setError(null)
    setActiveIndex(0)
    setFullScreen(false)
    try {
      const response = activeTab === 'mine'
        ? await fetchMyReels()
        : await fetchReelsFeed({ page: 1, pageSize: PAGE_SIZE })
      if (!isCurrent()) return
      setItems(response?.results ?? [])
      setCount(response?.count ?? 0)
      setPage(1)
      if (activeTab === 'feed') {
        setLimits((current) => ({
          enabled: response?.enabled !== false,
          maxDurationMs: response?.max_duration_ms ?? current.maxDurationMs,
          maxVideoBytes: response?.max_video_bytes ?? current.maxVideoBytes,
          allowedFormats: Array.isArray(response?.allowed_video_formats)
            ? response.allowed_video_formats
            : current.allowedFormats,
        }))
        setPricing((current) => ({
          ...current,
          sellerPostFee: response?.seller_post_fee ?? current.sellerPostFee,
          sellerReelDurationHours: response?.seller_reel_duration_hours
            ?? current.sellerReelDurationHours,
          commentAccessFee: response?.comment_access_fee ?? current.commentAccessFee,
          commentAccessHours: response?.comment_access_hours ?? current.commentAccessHours,
        }))
      }
    } catch (loadError) {
      if (isCurrent()) setError(loadError?.message || 'Could not load Reels.')
    } finally {
      if (isCurrent()) {
        setLoading(false)
        setRefreshing(false)
      }
    }
  }, [activeTab])

  useFocusEffect(
    useCallback(() => {
      let active = true
      loadCurrent({ isCurrent: () => active })
      return () => {
        active = false
      }
    }, [loadCurrent])
  )

  const onViewableItemsChanged = useCallback(({ viewableItems }) => {
    const visible = viewableItems.find((item) => item.isViewable && item.index != null)
    if (visible) setActiveIndex(visible.index)
  }, [])

  const onFullScreenViewableItemsChanged = useCallback(({ viewableItems }) => {
    const visible = viewableItems.find((item) => item.isViewable && item.index != null)
    if (visible) setFullScreenIndex(visible.index)
  }, [])

  const openFullScreen = useCallback((index) => {
    setFullScreenIndex(index)
    setFullScreen(true)
  }, [])

  const closeFullScreen = useCallback(() => {
    const index = Math.min(fullScreenIndex, items.length - 1)
    if (index >= 0) {
      setActiveIndex(index)
      requestAnimationFrame(() => feedRef.current?.scrollToIndex({ index, animated: false }))
    }
    setFullScreen(false)
  }, [fullScreenIndex, items.length])

  const updateReel = useCallback((id, updates) => {
    setItems((current) => current.map((item) =>
      String(item.id) === String(id) ? { ...item, ...updates } : item
    ))
  }, [])

  const refresh = () => {
    setRefreshing(true)
    loadCurrent({ showSpinner: false })
  }

  const loadMore = useCallback(async () => {
    if (activeTab !== 'feed' || loadingMore || items.length >= count) return
    setLoadingMore(true)
    try {
      const nextPage = page + 1
      const response = await fetchReelsFeed({ page: nextPage, pageSize: PAGE_SIZE })
      setItems((current) => {
        const knownIds = new Set(current.map((item) => String(item.id)))
        return [
          ...current,
          ...(response?.results ?? []).filter((item) => !knownIds.has(String(item.id))),
        ]
      })
      setCount(response?.count ?? count)
      setPage(nextPage)
    } catch (loadError) {
      setError(loadError?.message || 'Could not load more Reels.')
    } finally {
      setLoadingMore(false)
    }
  }, [activeTab, loadingMore, items.length, count, page])

  const openDemand = useCallback((id) => {
    router.push(`/buyer-requests/${id}`)
  }, [router])

  const onCreated = () => {
    setComposerOpen(false)
    setItems([])
    setTab('mine')
  }

  const changeTab = (nextTab) => {
    if (nextTab === activeTab) return
    setItems([])
    setError(null)
    setActiveIndex(0)
    setFullScreen(false)
    setTab(nextTab)
  }

  const commentAccessDurationLabel = pricing.commentAccessHours == null
    ? 'configured-duration'
    : `${pricing.commentAccessHours}-hour`

  const renderEmpty = () => {
    if (loading) {
      return (
        <View style={styles.loading}>
          <ActivityIndicator size="large" color={colors.primary} />
          <Text style={styles.loadingText}>Loading Reels…</Text>
        </View>
      )
    }
    if (error) {
      return <ErrorView message={error} onRetry={refresh} style={styles.emptyPanel} />
    }
    if (!limits.enabled) {
      return (
        <EmptyState
          icon="film"
          title="Reels are unavailable"
          description="The platform has paused Reels for now. Check back later."
          style={styles.emptyPanel}
        />
      )
    }
    if (activeTab === 'mine' && !isBuyer && !isSeller) {
      return (
        <EmptyState
          icon="film"
          title="Reels are for buyers and sellers"
          description="Buyer Reels explain open demands; sellers can share short showcases."
          style={styles.emptyPanel}
        />
      )
    }
    return (
      <EmptyState
        icon="film"
        title={activeTab === 'mine' ? 'No Reels yet' : 'No eligible Reels right now'}
        description={activeTab === 'mine'
          ? isBuyer
            ? 'Turn one of your approved demands into a short video sellers can watch.'
            : 'Buyer and seller Reels appear here for their intended audience.'
          : sellerOnly
            ? `Buyer Reels appear while their linked demands are open. Commenting requires a paid ${commentAccessDurationLabel} access pass.`
            : `Buyer Reels appear while their linked demands are open. Seller showcases are visible to buyers for ${pricing.sellerReelDurationHours ?? 'the configured period'} hours.`}
        actionLabel={activeTab === 'mine' && isBuyer ? 'Create a Reel' : undefined}
        onAction={activeTab === 'mine' && isBuyer ? () => setComposerOpen(true) : undefined}
        style={styles.emptyPanel}
      />
    )
  }

  return (
    <>
    <ScreenContainer edges={['left', 'right', 'bottom']} contentContainerStyle={styles.container}>
      <LinearGradient
        colors={['#FFF4EE', colors.white]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={styles.hero}
      >
        <View style={styles.heroCopy}>
          <View style={styles.titleRow}>
            <View style={styles.titleIcon}>
              <Feather name="film" size={17} color={colors.primary} />
            </View>
            <Text style={styles.title}>Reels</Text>
          </View>
          <Text style={styles.subtitle}>
            {sellerOnly
              ? 'Browse buyer Reels linked to open demands. Commenting requires a 24-hour access pass.'
              : 'Buyer Reels show open demands; seller showcases give buyers a quick look at what sellers offer. Swipe up or down to browse; double-tap to like and triple-tap for full screen.'}
          </Text>
        </View>
        <View style={styles.tools}>
          {isBuyer ? (
            <Pressable
              onPress={() => setComposerOpen(true)}
              disabled={!limits.enabled}
              accessibilityRole="button"
              accessibilityLabel="Create a Reel"
              style={({ pressed }) => [
                styles.createButton,
                !limits.enabled && styles.disabled,
                pressed && limits.enabled && styles.pressed,
              ]}
            >
              <Feather name="plus" size={16} color={colors.white} />
              <Text style={styles.createButtonText}>New Reel</Text>
            </Pressable>
          ) : null}
          <Pressable
            onPress={() => setMuted((value) => !value)}
            accessibilityRole="button"
            accessibilityLabel={muted ? 'Unmute Reels' : 'Mute Reels'}
            style={({ pressed }) => [styles.toolButton, pressed && styles.pressed]}
          >
            <Feather name={muted ? 'volume-x' : 'volume-2'} size={17} color={colors.gray[700]} />
          </Pressable>
          <Pressable
            onPress={refresh}
            accessibilityRole="button"
            accessibilityLabel="Refresh Reels"
            style={({ pressed }) => [styles.toolButton, pressed && styles.pressed]}
          >
            <Feather name="refresh-cw" size={16} color={colors.gray[700]} />
          </Pressable>
        </View>
      </LinearGradient>

      <View style={styles.tabs} accessibilityRole="tablist">
        {(sellerOnly
          ? [{ key: 'feed', label: 'For you' }]
          : [
            { key: 'feed', label: 'For you' },
            { key: 'mine', label: 'My Reels' },
          ]).map((item) => {
          const selected = activeTab === item.key
          return (
            <Pressable
              key={item.key}
              onPress={() => changeTab(item.key)}
              accessibilityRole="tab"
              accessibilityState={{ selected }}
              style={[styles.tab, selected && styles.tabSelected]}
            >
              <Text style={[styles.tabText, selected && styles.tabTextSelected]}>{item.label}</Text>
            </Pressable>
          )
        })}
      </View>

      {error && items.length > 0 ? (
        <View style={styles.inlineNotice} accessibilityRole="alert">
          <Text style={styles.inlineNoticeText}>{error}</Text>
          <Pressable onPress={refresh} accessibilityRole="button" accessibilityLabel="Retry loading Reels">
            <Feather name="refresh-cw" size={15} color={colors.danger} />
          </Pressable>
        </View>
      ) : null}

      <View style={styles.feedFrame} onLayout={(event) => {
        const contentHeight = Math.round(event.nativeEvent.layout.height - spacing[1] * 2)
        if (contentHeight > 0 && contentHeight !== feedHeight) setFeedHeight(contentHeight)
      }}>
        {canPlayVideos && items.length > 0 && !loading ? (
          <FlatList
            ref={feedRef}
            key={activeTab}
            data={items}
            keyExtractor={(item) => String(item.id)}
            initialScrollIndex={Math.min(activeIndex, Math.max(items.length - 1, 0))}
            renderItem={({ item, index }) => (
              <ReelCard
                reel={item}
                active={index === activeIndex && !fullScreen}
                shouldMount={Math.abs(index - activeIndex) <= 1}
                onToggleFullScreen={() => openFullScreen(index)}
                muted={muted}
                onToggleMute={() => setMuted((value) => !value)}
                height={feedHeight}
                onOpenDemand={openDemand}
                onUpdate={updateReel}
                commentAccessFee={pricing.commentAccessFee}
                commentAccessHours={pricing.commentAccessHours}
                sellerReelDurationHours={pricing.sellerReelDurationHours}
              />
            )}
            style={styles.feed}
            contentContainerStyle={styles.feedContent}
            showsVerticalScrollIndicator={false}
            pagingEnabled
            snapToInterval={feedHeight}
            decelerationRate="fast"
            initialNumToRender={2}
            maxToRenderPerBatch={3}
            windowSize={3}
            getItemLayout={(_, index) => ({
              length: feedHeight,
              offset: feedHeight * index,
              index,
            })}
            onViewableItemsChanged={onViewableItemsChanged}
            viewabilityConfig={VIEWABILITY_CONFIG}
            onEndReached={loadMore}
            onEndReachedThreshold={0.6}
            refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.primary} />}
            ListFooterComponent={activeTab === 'feed' && items.length < count ? (
              <AppButton
                title={loadingMore ? 'Loading…' : 'Load more Reels'}
                onPress={loadMore}
                loading={loadingMore}
                variant="outline"
                size="sm"
                style={styles.loadMore}
              />
            ) : null}
          />
        ) : canPlayVideos ? (
          renderEmpty()
        ) : null}
      </View>

      {composerOpen ? (
        <ReelComposer
          limits={limits}
          isBuyer={isBuyer}
          isSeller={isSeller}
          sellerPostFee={pricing.sellerPostFee}
          sellerReelDurationHours={pricing.sellerReelDurationHours}
          onClose={() => setComposerOpen(false)}
          onCreated={onCreated}
        />
      ) : null}
    </ScreenContainer>
    <Modal
      visible={canPlayVideos && fullScreen && items.length > 0}
      animationType="fade"
      onRequestClose={closeFullScreen}
      statusBarTranslucent
      navigationBarTranslucent
    >
      <View
        style={styles.fullScreenViewer}
        onLayout={(event) => {
          const height = Math.round(event.nativeEvent.layout.height)
          if (height > 0 && height !== fullScreenHeight) setFullScreenHeight(height)
        }}
      >
        <StatusBar hidden style="light" />
        {canPlayVideos && fullScreen && fullScreenHeight > 0 ? <FlatList
          data={items}
          keyExtractor={(item) => String(item.id)}
          initialScrollIndex={Math.min(fullScreenIndex, Math.max(items.length - 1, 0))}
          renderItem={({ item, index }) => (
            <ReelCard
              reel={item}
              active={index === fullScreenIndex}
              shouldMount={Math.abs(index - fullScreenIndex) <= 1}
              fullScreen
              onToggleFullScreen={closeFullScreen}
              muted={muted}
              onToggleMute={() => setMuted((value) => !value)}
              height={fullScreenHeight}
              onOpenDemand={openDemand}
              onUpdate={updateReel}
              commentAccessFee={pricing.commentAccessFee}
              commentAccessHours={pricing.commentAccessHours}
              sellerReelDurationHours={pricing.sellerReelDurationHours}
            />
          )}
          pagingEnabled
          decelerationRate="fast"
          showsVerticalScrollIndicator={false}
          initialNumToRender={2}
          maxToRenderPerBatch={2}
          windowSize={3}
          removeClippedSubviews={false}
          getItemLayout={(_, index) => ({
            length: fullScreenHeight,
            offset: fullScreenHeight * index,
            index,
          })}
          onViewableItemsChanged={onFullScreenViewableItemsChanged}
          viewabilityConfig={VIEWABILITY_CONFIG}
          onEndReached={loadMore}
          onEndReachedThreshold={0.6}
        /> : null}
      </View>
    </Modal>
    </>
  )
}

const styles = StyleSheet.create({
  container: {
    gap: spacing[2],
  },
  hero: {
    flexDirection: 'column',
    alignItems: 'stretch',
    justifyContent: 'space-between',
    gap: 12,
    padding: spacing[2],
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: '#F3CCB9',
  },
  heroCopy: {
    flex: 1,
    minWidth: 0,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  titleIcon: {
    width: 30,
    height: 30,
    borderRadius: radii.sm,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primaryLight,
  },
  title: {
    fontFamily,
    fontSize: sizes.lg,
    fontWeight: weights.extrabold,
    color: colors.secondary,
  },
  subtitle: {
    marginTop: 6,
    fontFamily,
    fontSize: 11,
    lineHeight: 16,
    color: colors.gray[600],
  },
  tools: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 6,
    flexWrap: 'wrap',
  },
  createButton: {
    minHeight: 36,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    borderRadius: radii.sm,
    backgroundColor: colors.primary,
  },
  createButtonText: {
    fontFamily,
    fontSize: 11,
    fontWeight: weights.bold,
    color: colors.white,
  },
  toolButton: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.sm,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
  },
  disabled: {
    opacity: 0.5,
  },
  tabs: {
    flexDirection: 'row',
    alignSelf: 'flex-start',
    gap: 4,
    padding: 4,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
  },
  tab: {
    minHeight: 34,
    justifyContent: 'center',
    paddingHorizontal: 15,
    borderRadius: radii.sm,
  },
  tabSelected: {
    backgroundColor: colors.primaryLight,
  },
  tabText: {
    fontFamily,
    fontSize: 12,
    fontWeight: weights.semibold,
    color: colors.gray[600],
  },
  tabTextSelected: {
    color: colors.primaryDark,
  },
  inlineNotice: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: radii.sm,
    backgroundColor: colors.dangerBg,
  },
  inlineNoticeText: {
    flex: 1,
    fontFamily,
    fontSize: 11,
    color: colors.danger,
  },
  feedFrame: {
    flex: 1,
    minHeight: 360,
    padding: spacing[1],
    overflow: 'hidden',
    borderRadius: radii.lg,
    backgroundColor: '#F1F4F9',
  },
  feed: {
    flex: 1,
  },
  feedContent: {
    paddingBottom: 8,
  },
  fullScreenViewer: {
    flex: 1,
    backgroundColor: '#000',
  },
  loading: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  loadingText: {
    fontFamily,
    fontSize: 12,
    color: colors.gray[600],
  },
  emptyPanel: {
    flex: 1,
    alignSelf: 'stretch',
    paddingVertical: 24,
    borderRadius: radii.md,
    backgroundColor: colors.white,
  },
  loadMore: {
    marginTop: spacing[1],
  },
  pressed: {
    opacity: 0.82,
  },
})
