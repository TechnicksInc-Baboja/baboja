import { Feather } from '@expo/vector-icons'
import { router, useFocusEffect } from 'expo-router'
import { useCallback, useState } from 'react'
import { ActivityIndicator, FlatList, Image, Pressable, StyleSheet, Text, View } from 'react-native'
import { LinearGradient } from 'expo-linear-gradient'

import DemoNotice from '../../components/common/DemoNotice'
import EmptyState from '../../components/feedback/EmptyState'
import ErrorView from '../../components/feedback/ErrorView'
import ScreenContainer from '../../components/layout/ScreenContainer'
import StatusBadge from '../../components/common/StatusBadge'
import StatusBreakdown from '../../components/common/StatusBreakdown'
import SummaryStatCard from '../../components/common/SummaryStatCard'
import { useSession } from '../../context/SessionContext'
import { fetchDashboardSummary, fetchMyRequests, fetchRequests } from '../../services/api/handlers'
import { absoluteMediaUrl } from '../../services/api/uploads'
import { formatCurrency, timeAgo } from '../../utils/format'
import { colors, radii, shadows, spacing, typography } from '../../theme'

const { fontFamily, sizes, weights } = typography

const REQUEST_STATUS_PRESENTATION = {
  draft: { label: 'Draft', bg: '#F1F3F5', color: '#495057' },
  open: { label: 'Open', bg: '#FFF0EB', color: '#FF6B35' },
  matching: { label: 'Matching', bg: '#EEF2FF', color: '#6366f1' },
  matched: { label: 'Matched', bg: '#ECFDF5', color: '#10b981' },
  in_negotiation: { label: 'Negotiating', bg: '#FFFBEB', color: '#F59E0B' },
  fulfilled: { label: 'Fulfilled', bg: '#F0FDF4', color: '#16A34A' },
  cancelled: { label: 'Cancelled', bg: '#FEF2F2', color: '#DC2626' },
}

function firstNameOf(user) {
  return user?.first_name || user?.name?.split(' ')[0] || 'there'
}

function toStatusItems(counts, map) {
  return Object.entries(counts ?? {}).map(([key, count]) => {
    const style = map[key] ?? {}
    return { label: style.label ?? key, count, bg: style.bg, color: style.color }
  })
}

function DemandStatusRow({ request, onPress }) {
  const status = REQUEST_STATUS_PRESENTATION[request.status] ?? {
    label: request.status || 'Unknown',
    bg: colors.gray[100],
    color: colors.gray[700],
  }
  const offerCount = request.offers_count ?? 0

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${request.title}, ${status.label}, ${offerCount} offers`}
      style={({ pressed }) => [styles.demandRow, pressed && styles.pressed]}
    >
      <View style={styles.demandIcon}>
        <Feather name="file-text" size={16} color="#6366F1" />
      </View>
      <View style={styles.demandBody}>
        <Text style={styles.demandTitle} numberOfLines={1}>{request.title}</Text>
        <View style={styles.demandMeta}>
          <StatusBadge label={status.label} bg={status.bg} color={status.color} size="sm" />
          {offerCount > 0 ? (
            <Text style={styles.demandMetaText}>{offerCount} offer{offerCount !== 1 ? 's' : ''}</Text>
          ) : null}
          <Text style={styles.demandTime}>{timeAgo(request.created_at)}</Text>
        </View>
      </View>
      <Feather name="chevron-right" size={16} color={colors.gray[400]} />
    </Pressable>
  )
}

function OpportunityRow({ request, onPress, onAction }) {
  const categoryName = typeof request.category_name === 'string'
    ? request.category_name
    : typeof request.category === 'object'
      ? request.category?.name
      : ''
  const budget = request.budget_max ?? request.budget

  return (
    <View style={styles.opportunityRow}>
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={`View demand: ${request.title}`}
        style={({ pressed }) => pressed && styles.pressed}
      >
        <Text style={styles.opportunityTitle} numberOfLines={2}>{request.title}</Text>
        {request.description ? (
          <Text style={styles.opportunityDescription} numberOfLines={2}>{request.description}</Text>
        ) : null}
        <View style={styles.opportunityMeta}>
          {categoryName ? (
            <View style={styles.opportunityMetaItem}>
              <Feather name="briefcase" size={12} color={colors.gray[500]} />
              <Text style={styles.opportunityMetaText}>{categoryName}</Text>
            </View>
          ) : null}
          {budget !== undefined && budget !== null && budget !== '' ? (
            <View style={styles.opportunityMetaItem}>
              <Feather name="dollar-sign" size={12} color={colors.gray[500]} />
              <Text style={styles.opportunityMetaText}>
                {request.budget_max != null ? 'Up to ' : ''}{formatCurrency(budget, { decimals: 0 })}
              </Text>
            </View>
          ) : null}
          <View style={styles.opportunityMetaItem}>
            <Feather name="clock" size={12} color={colors.gray[500]} />
            <Text style={styles.opportunityMetaText}>{timeAgo(request.created_at)}</Text>
          </View>
        </View>
      </Pressable>
      <Pressable
        onPress={onAction}
        accessibilityRole="button"
        accessibilityLabel={`Submit offer for ${request.title}`}
        style={({ pressed }) => [styles.submitOffer, pressed && styles.pressed]}
      >
        <Feather name="send" size={13} color={colors.primary} />
        <Text style={styles.submitOfferText}>Submit Offer</Text>
      </Pressable>
    </View>
  )
}

/**
 * Dashboard — the website's role-aware `/dashboard` as a mobile home for the
 * active role. Shows the welcome banner, OVERVIEW counts and status summaries
 * that are DERIVED from the local demo records (never invented metrics), quick
 * actions, and the role's primary list in the same compact row layout as the
 * website (buyer: Your Demands; seller: Matching Opportunities). Wallet and
 * order summaries remain on their dedicated screens.
 */
export default function DashboardScreen() {
  const { isSeller, user } = useSession()

  const [summary, setSummary] = useState(null)
  const [demands, setDemands] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)

  const load = useCallback(() => {
    setLoading(true)
    setError(false)
    const listPromise = isSeller
      ? fetchRequests({ sortBy: 'newest' })
      : fetchMyRequests()
    Promise.all([fetchDashboardSummary(), listPromise])
      .then(([sum, items]) => {
        setSummary(sum)
        setDemands(items)
      })
      .catch(() => setError(true))
      .finally(() => setLoading(false))
  }, [isSeller])

  useFocusEffect(
    useCallback(() => {
      load()
    }, [load])
  )

  const openRequest = useCallback((id) => {
    router.push(`/buyer-requests/${id}`)
  }, [])

  const makeOffer = useCallback((id) => {
    router.push(`/offers/create?buyer_request=${id}`)
  }, [])

  const summaryCards = isSeller
    ? [
        { key: 'total', icon: 'send', label: 'Total Offers', value: summary?.seller.total_offers ?? 0, color: colors.primary, bg: colors.primaryLight },
        { key: 'pending', icon: 'clock', label: 'Pending', value: summary?.seller.pending_offers ?? 0, color: colors.warning, bg: colors.warningBg },
        { key: 'accepted', icon: 'check-circle', label: 'Accepted', value: summary?.seller.accepted_offers ?? 0, color: colors.success, bg: colors.successAltBg },
      ]
    : [
        { key: 'active', icon: 'briefcase', label: 'Active Demands', value: summary?.buyer.active_requests ?? 0, color: colors.primary, bg: colors.primaryLight },
        { key: 'received', icon: 'inbox', label: 'Offers Received', value: summary?.buyer.offers_received ?? 0, color: colors.info, bg: colors.infoBg },
        { key: 'pending', icon: 'clock', label: 'Pending Offers', value: summary?.buyer.pending_offers ?? 0, color: colors.warning, bg: colors.warningBg },
      ]

  const statusItems = isSeller
    ? toStatusItems(summary?.seller.offer_statuses, colors.offerStatus)
    : toStatusItems(summary?.buyer.request_statuses, colors.requestStatus)

  const quickActions = isSeller
    ? [
        { key: 'browse', icon: 'compass', label: 'Explore Demands', to: '/explore' },
        { key: 'offers', icon: 'zap', label: 'My Offers', to: '/offers' },
        { key: 'chat', icon: 'message-circle', label: 'Chat', to: '/chat' },
        { key: 'account', icon: 'user', label: 'Account', to: '/profile' },
      ]
    : [
        { key: 'create', icon: 'plus-circle', label: 'Create Demand', to: '/buyer-requests/create' },
        { key: 'posts', icon: 'file-text', label: 'My Demands', to: '/my-posts' },
        { key: 'chat', icon: 'message-circle', label: 'Chat', to: '/chat' },
      ]

  const primaryTitle = isSeller ? 'Matching Opportunities' : 'Your Demands'
  const footerLink = isSeller ? { label: 'Browse all demands', to: '/browse' } : { label: 'Manage all demands', to: '/my-posts' }

  const header = (
    <View style={styles.header}>
      <WelcomeBanner
        name={firstNameOf(user)}
        role={isSeller ? 'seller' : 'buyer'}
        avatar={user?.avatar}
      />

      <DemoNotice
        style={styles.demoNotice}
        text="These counts come from your live account. Wallet and escrow actions run from the Wallet and Orders screens."
      />

      <Text style={styles.sectionTitle}>Overview</Text>
      <View style={styles.cardRow}>
        {summaryCards.map((card) => (
          <SummaryStatCard key={card.key} icon={card.icon} label={card.label} value={String(card.value)} color={card.color} bg={card.bg} />
        ))}
      </View>

      {statusItems.length > 0 ? (
        <>
          <Text style={styles.sectionTitle}>{isSeller ? 'Offer Status' : 'Request Status'}</Text>
          <StatusBreakdown items={statusItems} />
        </>
      ) : null}

      <Text style={styles.sectionTitle}>Quick Actions</Text>
      <View style={styles.actionsRow}>
        {quickActions.map((action) => (
          <QuickAction key={action.key} icon={action.icon} label={action.label} onPress={() => router.push(action.to)} />
        ))}
      </View>

      <View style={styles.listHead}>
        <Text style={styles.sectionTitle}>{primaryTitle}</Text>
        {!loading && demands.length > 0 ? <Text style={styles.countText}>{demands.length}</Text> : null}
      </View>
    </View>
  )

  const listFooter =
    !loading && demands.length > 0 ? (
      <Pressable
        style={({ pressed }) => [styles.footerBtn, pressed && styles.pressed]}
        onPress={() => router.push(footerLink.to)}
        accessibilityRole="button"
        accessibilityLabel={footerLink.label}
      >
        <Text style={styles.footerBtnText}>{footerLink.label}</Text>
        <Feather name="arrow-right" size={15} color={colors.primary} />
      </Pressable>
    ) : null

  return (
    <ScreenContainer edges={['left', 'right']}>
      <FlatList
        data={demands}
        keyExtractor={(item) => String(item.id)}
        renderItem={({ item }) => (
          isSeller ? (
            <OpportunityRow
              request={item}
              onPress={() => openRequest(item.id)}
              onAction={() => makeOffer(item.id)}
            />
          ) : (
            <DemandStatusRow request={item} onPress={() => openRequest(item.id)} />
          )
        )}
        ListHeaderComponent={header}
        ListFooterComponent={listFooter}
        ListEmptyComponent={
          loading ? (
            <View style={styles.loadingState}>
              <ActivityIndicator size="small" color={colors.primary} />
              <Text style={styles.loadingText}>{isSeller ? 'Loading opportunities…' : 'Loading demands…'}</Text>
            </View>
          ) : error ? (
            <ErrorView message="We couldn’t load your dashboard right now." onRetry={load} />
          ) : isSeller ? (
            <EmptyState
              icon="search"
              title="No open demands"
              description="There are no open buyer requests right now. Check back later to submit offers."
            />
          ) : (
            <EmptyState
              icon="file-text"
              title="No demands yet"
              description="Create your first buyer request to start receiving offers from sellers."
              actionLabel="Create Demand"
              onAction={() => router.push('/buyer-requests/create')}
            />
          )
        }
        contentContainerStyle={styles.listContent}
        style={styles.list}
        showsVerticalScrollIndicator={false}
      />
    </ScreenContainer>
  )
}

function WelcomeBanner({ name, role, avatar }) {
  const avatarUri = avatar ? absoluteMediaUrl(avatar) : ''
  const hour = new Date().getHours()
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening'
  const roleLabel = role === 'seller' ? 'Seller Dashboard' : 'Buyer Dashboard'
  const roleHint =
    role === 'seller'
      ? 'Find matching demands, submit offers, and track your sales.'
      : 'Post demands, compare offers, and manage your purchases.'

  return (
    <LinearGradient
      colors={colors.warmCard}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={styles.banner}
    >
      <View style={styles.bannerLeft}>
        <Text style={styles.eyebrow}>Welcome back</Text>
        <Text style={styles.greeting}>{greeting}, {name}.</Text>
        <Text style={styles.roleLabel}>{roleLabel}</Text>
        <Text style={styles.hint}>{roleHint}</Text>
      </View>
      <View style={styles.bannerIconWrap}>
        {avatarUri ? (
          <Image
            source={{ uri: avatarUri }}
            style={styles.bannerAvatar}
            resizeMode="cover"
            accessibilityIgnoresInvertColors
            accessibilityLabel={`${name} avatar`}
          />
        ) : (
          <Feather name="zap" size={22} color={colors.primary} style={styles.bannerIcon} />
        )}
      </View>
    </LinearGradient>
  )
}

function QuickAction({ icon, label, onPress }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [styles.quickAction, pressed && styles.pressed]}
    >
      <View style={styles.quickIcon}>
        <Feather name={icon} size={18} color={colors.primary} />
      </View>
      <Text style={styles.quickLabel} numberOfLines={2}>
        {label}
      </Text>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  header: {
    marginBottom: spacing[2],
  },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1,
    borderColor: 'rgba(242,89,43,0.16)',
    borderRadius: radii.lg,
    padding: spacing[3],
    ...shadows.md,
  },
  bannerLeft: {
    flex: 1,
    gap: 4,
  },
  eyebrow: {
    fontFamily,
    fontSize: 10,
    fontWeight: weights.bold,
    letterSpacing: 1,
    textTransform: 'uppercase',
    color: colors.gray[500],
  },
  bannerIconWrap: {
    width: 46,
    height: 46,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: 'rgba(242,89,43,0.16)',
    backgroundColor: 'rgba(255,255,255,0.82)',
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: spacing[2],
    overflow: 'hidden',
  },
  bannerAvatar: {
    width: '100%',
    height: '100%',
  },
  bannerIcon: {
    marginTop: 0,
  },
  greeting: {
    fontFamily,
    fontSize: sizes.lg,
    fontWeight: weights.bold,
    color: colors.gray[900],
  },
  roleLabel: {
    fontFamily,
    fontSize: 13,
    fontWeight: weights.semibold,
    color: colors.primaryDark,
    alignSelf: 'flex-start',
    backgroundColor: 'rgba(242,89,43,0.08)',
    borderWidth: 1,
    borderColor: 'rgba(242,89,43,0.14)',
    borderRadius: radii.pill,
    paddingHorizontal: 10,
    paddingVertical: 5,
    marginTop: 2,
  },
  hint: {
    fontFamily,
    fontSize: 12.5,
    lineHeight: 18,
    color: colors.gray[600],
    marginTop: 2,
  },
  demoNotice: {
    marginTop: spacing[2],
  },
  sectionTitle: {
    fontFamily,
    fontSize: 17,
    fontWeight: weights.bold,
    color: colors.secondary,
    marginTop: spacing[3],
    marginBottom: spacing[1],
  },
  cardRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing[1],
  },
  actionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing[1],
  },
  quickAction: {
    flexGrow: 1,
    flexBasis: '45%',
    minWidth: 140,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[1],
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.lg,
    paddingVertical: spacing[1] + 2,
    paddingHorizontal: spacing[2],
    ...shadows.sm,
  },
  quickIcon: {
    width: 34,
    height: 34,
    borderRadius: radii.md,
    backgroundColor: colors.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  quickLabel: {
    flex: 1,
    fontFamily,
    fontSize: 13,
    fontWeight: weights.semibold,
    color: colors.secondary,
  },
  listHead: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
  },
  countText: {
    fontFamily,
    fontSize: 12.5,
    color: colors.gray[500],
  },
  demandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[1],
    paddingHorizontal: spacing[2],
    paddingVertical: 12,
    borderTopWidth: 1,
    borderTopColor: colors.gray[100],
  },
  demandIcon: {
    width: 36,
    height: 36,
    borderRadius: radii.md,
    backgroundColor: '#EEF2FF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  demandBody: {
    flex: 1,
    minWidth: 0,
  },
  demandTitle: {
    fontFamily,
    fontSize: 13,
    fontWeight: weights.medium,
    color: colors.gray[900],
    marginBottom: 4,
  },
  demandMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  demandMetaText: {
    fontFamily,
    fontSize: 11,
    color: colors.gray[500],
  },
  demandTime: {
    fontFamily,
    fontSize: 11,
    color: colors.gray[400],
  },
  opportunityRow: {
    paddingHorizontal: spacing[2],
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: colors.gray[100],
  },
  opportunityTitle: {
    fontFamily,
    fontSize: 13,
    fontWeight: weights.semibold,
    color: colors.gray[900],
    marginBottom: 6,
  },
  opportunityDescription: {
    fontFamily,
    fontSize: 12,
    lineHeight: 18,
    color: colors.gray[600],
    marginBottom: 8,
  },
  opportunityMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 14,
    marginBottom: 10,
  },
  opportunityMetaItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  opportunityMetaText: {
    fontFamily,
    fontSize: 11,
    color: colors.gray[500],
  },
  submitOffer: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: '#FFF0EB',
  },
  submitOfferText: {
    fontFamily,
    fontSize: 12,
    fontWeight: weights.semibold,
    color: colors.primary,
  },
  loadingState: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing[1],
    paddingVertical: spacing[4],
  },
  loadingText: {
    fontFamily,
    fontSize: 13,
    color: colors.gray[500],
  },
  list: {
    flex: 1,
  },
  listContent: {
    paddingBottom: spacing[4],
  },
  footerBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    paddingVertical: 12,
    marginTop: spacing[1],
    backgroundColor: colors.white,
  },
  footerBtnText: {
    fontFamily,
    fontSize: 14,
    fontWeight: weights.semibold,
    color: colors.primary,
  },
  pressed: {
    opacity: 0.9,
  },
})
