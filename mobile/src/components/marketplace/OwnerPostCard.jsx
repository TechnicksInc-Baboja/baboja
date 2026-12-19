import { Feather } from '@expo/vector-icons'
import { useState } from 'react'
import { Image, Pressable, StyleSheet, Text, View } from 'react-native'
import { LinearGradient } from 'expo-linear-gradient'

import { colors, radii, spacing, typography } from '../../theme'
import { timeAgo } from '../../utils/format'
import PriceText from '../common/PriceText'
import StatusBadge from '../common/StatusBadge'

const { fontFamily, sizes, weights } = typography

// Placeholder gradient treatments (website's PLACEHOLDER_GRADIENTS).
const GRADIENTS = [
  ['#667EEA', '#764BA2'],
  ['#F093FB', '#F5576C'],
  ['#4FACFE', '#00F2FE'],
  ['#43E97B', '#38F9D7'],
  ['#FA709A', '#FEE140'],
]

/**
 * Owner-listing status for a request, mirroring the website's
 * `calcListingStatus` in OwnerPostCard.jsx. Explicit `cancelled` is kept as
 * its own badge so the data is represented accurately.
 */
export function calcListingStatus(post = {}) {
  if (post.status === 'cancelled') return 'cancelled'
  if (!post.is_public && post.status === 'open') return 'hidden'
  if (post.negotiation_status === 'in_negotiation' && post.status === 'open') return 'in_negotiation'
  if (post.status === 'completed' || post.status === 'accepted') return 'completed'
  if (post.status === 'open') return 'active'
  return 'active'
}

/**
 * OwnerPostCard — a request as shown on the website's "My Posts" page:
 * listing photo/placeholder, title, listing-status badge, "New Offers" pill,
 * budget, category/location/age, a five-stat strip (Views · Offers · Active ·
 * Pending · Accepted) and the owner actions (Edit · Pause · Offers · Delete).
 */
export default function OwnerPostCard({
  post,
  index = 0,
  onPress,
  onEdit,
  onDelete,
  onTogglePause,
  onOffers,
  toggling = false,
  deleteDisabled = false,
}) {
  const listingStatus = calcListingStatus(post)
  const statusStyle = colors.ownerStatus[listingStatus] ?? colors.ownerStatus.active
  const catStyle = colors.category[post.category_name]
  const offerCount = post.offer_count ?? post.offers_count ?? 0
  const stats = [
    { key: 'views', icon: 'eye', label: 'Views', value: post.total_views ?? 0 },
    { key: 'offers', icon: 'message-square', label: 'Offers', value: offerCount },
    { key: 'active', icon: 'trending-up', label: 'Active', value: post.active_offers ?? 0 },
    { key: 'pending', icon: 'clock', label: 'Pending', value: post.pending_offers ?? 0 },
    { key: 'accepted', icon: 'check-circle', label: 'Accepted', value: post.converted_offers ?? 0 },
  ]

  return (
    <View style={styles.card}>
      <View style={styles.top}>
        <Pressable
          onPress={() => onPress?.(post.id)}
          accessibilityRole="button"
          accessibilityLabel={`Open request: ${post.title}`}
          style={({ pressed }) => [styles.imageWrap, pressed && styles.pressedTint]}
        >
          <LeadImage uri={post.images?.[0]?.image} title={post.title} index={index} />
        </Pressable>

        <View style={styles.topInfo}>
          <View style={styles.titleRow}>
            <Text style={styles.title} numberOfLines={2}>
              {post.title}
            </Text>
            {post.has_new_offers === true ? (
              <StatusBadge label="New Offers" bg={colors.dangerBg} color={colors.danger} size="sm" />
            ) : null}
          </View>

          <PriceText amount={post.budget} size={16} />

          <View style={styles.metaRow}>
            {catStyle ? (
              <StatusBadge label={post.category_name} bg={catStyle.bg} color={catStyle.color} size="sm" />
            ) : null}
            <View style={styles.metaItem}>
              <Feather name="map-pin" size={11} color={colors.gray[400]} />
              <Text style={styles.metaLabel} numberOfLines={1}>{post.location || '—'}</Text>
            </View>
            <View style={styles.metaItem}>
              <Feather name="clock" size={11} color={colors.gray[400]} />
              <Text style={styles.metaLabel}>{timeAgo(post.created_at)}</Text>
            </View>
          </View>

          <View style={styles.statusRow}>
            <StatusBadge label={statusStyle.label} bg={statusStyle.bg} color={statusStyle.color} size="md" />
          </View>
        </View>
      </View>

      <View style={styles.statsStrip}>
        {stats.map((s) => (
          <View key={s.key} style={styles.stat}>
            <Text style={styles.statValue}>{s.value}</Text>
            <Feather name={s.icon} size={13} color={colors.gray[400]} />
            <Text style={styles.statLabel}>{s.label}</Text>
          </View>
        ))}
      </View>

      <View style={styles.actions}>
        <ActionBtn icon="edit-2" label="Edit" onPress={() => onEdit?.(post.id)} />
        <ActionBtn
          icon={post.is_public ? 'eye-off' : 'eye'}
          label={post.is_public ? 'Pause' : 'Unpause'}
          disabled={post.status !== 'open' || toggling}
          onPress={() => onTogglePause?.(post)}
        />
        <ActionBtn icon="bar-chart-2" label="Offers" onPress={() => onOffers?.(post.id)} count={offerCount} />
        <ActionBtn icon="trash-2" label="Delete" danger disabled={deleteDisabled} onPress={() => onDelete?.(post.id)} />
      </View>
    </View>
  )
}

function LeadImage({ uri, title, index }) {
  const [broken, setBroken] = useState(false)
  const palette = GRADIENTS[(index ?? 0) % GRADIENTS.length]

  if (uri && !broken) {
    return (
      <Image
        source={{ uri }}
        style={styles.image}
        resizeMode="cover"
        onError={() => setBroken(true)}
        accessibilityLabel={title}
      />
    )
  }
  return (
    <LinearGradient
      colors={palette}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={styles.image}
      accessibilityLabel={title}
    >
      <Feather name="shopping-bag" size={26} color="rgba(255,255,255,0.9)" />
    </LinearGradient>
  )
}

function ActionBtn({ icon, label, onPress, count, danger = false, disabled = false }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={count != null ? `${label} (${count})` : label}
      accessibilityState={{ disabled }}
      style={({ pressed }) => [
        styles.actionBtn,
        disabled && styles.actionBtnDisabled,
        pressed && !disabled && styles.actionBtnPressed,
      ]}
    >
      <Feather name={icon} size={14} color={danger ? colors.danger : colors.secondary} />
      <Text style={[styles.actionLabel, danger && styles.actionLabelDanger]}>
        {label}
      </Text>
      {count != null && count > 0 ? (
        <View style={styles.countBadge}>
          <Text style={styles.countText}>{count}</Text>
        </View>
      ) : null}
    </Pressable>
  )
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.white,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: spacing[2],
  },
  top: {
    flexDirection: 'row',
    gap: spacing[2],
    padding: spacing[2],
  },
  imageWrap: {
    width: 76,
    height: 76,
    borderRadius: radii.md,
    overflow: 'hidden',
    backgroundColor: colors.gray[100],
  },
  image: {
    width: '100%',
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressedTint: {
    opacity: 0.9,
  },
  topInfo: {
    flex: 1,
    minWidth: 0,
    gap: 6,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  title: {
    flex: 1,
    fontFamily,
    fontSize: 15,
    fontWeight: weights.semibold,
    lineHeight: 20,
    color: colors.gray[900],
  },
  metaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 10,
  },
  metaItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    maxWidth: '52%',
  },
  metaLabel: {
    fontFamily,
    fontSize: 11.5,
    color: colors.gray[500],
  },
  statusRow: {
    flexDirection: 'row',
  },
  statsStrip: {
    flexDirection: 'row',
    borderTopWidth: 1,
    borderTopColor: colors.gray[100],
    paddingVertical: spacing[1],
    paddingHorizontal: spacing[2],
    justifyContent: 'space-between',
  },
  stat: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  statValue: {
    fontFamily,
    fontSize: 13,
    fontWeight: weights.bold,
    color: colors.secondary,
  },
  statLabel: {
    fontFamily,
    fontSize: 10.5,
    color: colors.gray[400],
  },
  actions: {
    flexDirection: 'row',
    borderTopWidth: 1,
    borderTopColor: colors.gray[100],
    paddingVertical: 10,
    paddingHorizontal: spacing[2],
    gap: spacing[1],
  },
  actionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    minHeight: 34,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.gray[200],
    backgroundColor: colors.white,
  },
  actionBtnPressed: {
    backgroundColor: colors.gray[50],
  },
  actionBtnDisabled: {
    opacity: 0.4,
  },
  actionLabel: {
    fontFamily,
    fontSize: 12,
    fontWeight: weights.semibold,
    color: colors.secondary,
  },
  actionLabelDanger: {
    color: colors.danger,
  },
  countBadge: {
    minWidth: 18,
    height: 18,
    borderRadius: radii.pill,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 5,
  },
  countText: {
    fontFamily,
    fontSize: 10.5,
    fontWeight: weights.bold,
    color: colors.white,
  },
})