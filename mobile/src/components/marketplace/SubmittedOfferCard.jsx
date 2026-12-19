import { Feather } from '@expo/vector-icons'
import { useState } from 'react'
import { Image, Pressable, StyleSheet, Text, View } from 'react-native'
import { LinearGradient } from 'expo-linear-gradient'

import { colors, radii, spacing, typography } from '../../theme'
import { timeAgo } from '../../utils/format'
import Card from '../common/Card'
import PriceText from '../common/PriceText'
import StatusBadge from '../common/StatusBadge'

const { fontFamily, weights } = typography

// Placeholder gradient treatments (same palette as OwnerPostCard).
const GRADIENTS = [
  ['#667EEA', '#764BA2'],
  ['#F093FB', '#F5576C'],
  ['#4FACFE', '#00F2FE'],
  ['#43E97B', '#38F9D7'],
  ['#FA709A', '#FEE140'],
]

/**
 * SubmittedOfferCard — a seller's own offer on the "My Offers" page,
 * mirroring the website's OwnerOfferCard: listing thumbnail + title, offer
 * status pill, price, delivery days, message, and the View Listing /
 * Withdraw actions. Withdraw only ever shows for pending offers.
 */
export default function SubmittedOfferCard({
  offer,
  index = 0,
  onPress,
  onViewListing,
  onWithdraw,
  withdrawing = false,
}) {
  const statusStyle = colors.offerStatus[offer.status] ?? colors.offerStatus.pending
  const canWithdraw = offer.status === 'pending' && Boolean(onWithdraw)

  return (
    <Card
      onPress={onPress}
      accessibilityLabel={`Offer on ${offer.buyer_request_title ?? 'a buyer request'}`}
    >
      <View style={styles.top}>
        <Pressable
          onPress={() => onViewListing?.(offer.buyer_request)}
          accessibilityRole="button"
          accessibilityLabel={`View request: ${offer.buyer_request_title ?? 'Buyer request'}`}
          style={({ pressed }) => [styles.imageWrap, pressed && styles.pressedTint]}
        >
          <LeadImage uri={offer.buyer_request_image} title={offer.buyer_request_title} index={index} />
        </Pressable>

        <View style={styles.topInfo}>
          <View style={styles.titleRow}>
            <Text style={styles.title} numberOfLines={2}>
              {offer.buyer_request_title ?? 'Buyer request'}
            </Text>
            <StatusBadge label={statusStyle.label} bg={statusStyle.bg} color={statusStyle.color} size="md" />
          </View>

          <PriceText amount={offer.offered_price} size={16} decimals={2} />

          <View style={styles.metaRow}>
            <View style={styles.metaItem}>
              <Feather name="truck" size={11} color={colors.gray[400]} />
              <Text style={styles.metaLabel}>
                {offer.delivery_days} {offer.delivery_days === 1 ? 'day' : 'days'} delivery
              </Text>
            </View>
            <View style={styles.metaItem}>
              <Feather name="clock" size={11} color={colors.gray[400]} />
              <Text style={styles.metaLabel}>{timeAgo(offer.created_at)}</Text>
            </View>
          </View>
        </View>
      </View>

      {offer.message ? (
        <Text style={styles.message} numberOfLines={2}>
          {offer.message}
        </Text>
      ) : null}

      <View style={styles.actions}>
        <ActionBtn
          icon="external-link"
          label="View Listing"
          onPress={() => onViewListing?.(offer.buyer_request)}
        />
        {canWithdraw ? (
          <ActionBtn icon="x-circle" label="Withdraw" disabled={withdrawing} onPress={onWithdraw} />
        ) : null}
      </View>
    </Card>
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
      <Feather name="shopping-bag" size={22} color="rgba(255,255,255,0.9)" />
    </LinearGradient>
  )
}

function ActionBtn({ icon, label, onPress, disabled = false }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      style={({ pressed }) => [
        styles.actionBtn,
        disabled && styles.actionBtnDisabled,
        pressed && !disabled && styles.actionBtnPressed,
      ]}
    >
      <Feather name={icon} size={14} color={colors.secondary} />
      <Text style={styles.actionLabel}>{label}</Text>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  top: {
    flexDirection: 'row',
    gap: spacing[2],
    marginBottom: spacing[1],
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
    maxWidth: '65%',
  },
  metaLabel: {
    fontFamily,
    fontSize: 11.5,
    color: colors.gray[500],
  },
  message: {
    fontFamily,
    fontSize: 12.5,
    lineHeight: 19,
    color: colors.gray[600],
    paddingTop: spacing[1],
    borderTopWidth: 1,
    borderTopColor: colors.gray[100],
  },
  actions: {
    flexDirection: 'row',
    gap: spacing[1],
    borderTopWidth: 1,
    borderTopColor: colors.gray[100],
    marginTop: spacing[2],
    paddingTop: spacing[2],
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
})