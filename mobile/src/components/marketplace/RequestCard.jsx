import { Feather } from '@expo/vector-icons'
import { Pressable, StyleSheet, Text, View } from 'react-native'

import { colors, radii, spacing, typography } from '../../theme'
import { timeAgo } from '../../utils/format'
import Avatar from '../common/Avatar'
import Card from '../common/Card'
import PriceText from '../common/PriceText'
import StatusBadge from '../common/StatusBadge'
import AppButton from '../forms/AppButton'
import DemandImages from './DemandImages'

const { fontFamily, sizes, weights } = typography

/**
 * RequestCard — a published buyer request in the demands feed
 * (website's .bd-card / .df-card). Action callbacks come from the caller;
 * budgets and statuses are formatted and styled from the theme maps.
 */
export default function RequestCard({
  request,
  onPress,
  onAction,
  actionLabel = 'Offer',
  onSave,
  saved = false,
  onFollow,
  onMessage,
  onViewBuyerReviews,
  onSocialAction,
  isSeller = false,
}) {
  const status = request.status ? colors.requestStatus[request.status] : null
  const urgency = request.urgency ? colors.urgency[request.urgency] : null
  const cat = request.category_name ? colors.category[request.category_name] : null
  const offerCount = request.offers_count ?? request.offer_count ?? 0
  const viewCount = request.total_views ?? 0
  const canFollow = isSeller && Boolean(request.buyer_can_follow) && onFollow

  return (
    <Card padded={false}>
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={`${request.title}. Budget ${request.budget}. ${request.location ?? ''}`.trim()}
        style={({ pressed }) => [styles.cardContent, pressed && styles.cardPressed]}
      >
        <View style={styles.header}>
          <Avatar name={request.buyer_name} size={40} />
          <View style={styles.headerInfo}>
            <Text style={styles.buyerName} numberOfLines={1}>
              {request.buyer_name}
            </Text>
            <Text style={styles.meta}>{timeAgo(request.created_at)}</Text>
          </View>
          {status ? (
            <StatusBadge label={status.label} bg={status.bg} color={status.color} size="md" />
          ) : null}
        </View>

        <DemandImages images={request.images} />

        <View style={styles.titleRow}>
          <Text style={styles.title} numberOfLines={2}>
            {request.title}
          </Text>
          {urgency ? (
            <StatusBadge
              label={urgency.label}
              bg={urgency.bg}
              color={urgency.color}
              size="sm"
              uppercase
            />
          ) : null}
        </View>

        <View style={styles.priceRow}>
          <PriceText amount={request.budget} size={16} />
          {cat ? (
            <StatusBadge label={request.category_name} bg={cat.bg} color={cat.color} size="sm" />
          ) : null}
        </View>

        {request.description ? (
          <Text style={styles.description} numberOfLines={2}>
            {request.description}
          </Text>
        ) : null}

        <View style={styles.metaRow}>
          <View style={styles.metaItem}>
            <Feather name="map-pin" size={12} color={colors.gray[400]} />
            <Text style={styles.metaLabel} numberOfLines={1}>
              {request.location || '—'}
            </Text>
          </View>
          {request.quantity ? (
            <View style={styles.metaItem}>
              <Feather name="package" size={12} color={colors.gray[400]} />
              <Text style={styles.metaLabel}>{request.quantity} pcs</Text>
            </View>
          ) : null}
          <View style={styles.metaItem}>
            <Feather name="eye" size={12} color={colors.gray[400]} />
            <Text style={styles.metaLabel}>
              {viewCount} {Number(viewCount) === 1 ? 'View' : 'Views'}
            </Text>
          </View>
          {isSeller && onMessage ? (
            <Pressable
              onPress={(event) => {
                event.stopPropagation()
                onMessage(request)
              }}
              accessibilityRole="button"
              accessibilityLabel="Message buyer"
              style={({ pressed }) => [styles.metaItem, pressed && styles.actionPressed]}
            >
              <Feather name="message-circle" size={12} color={colors.gray[500]} />
              <Text style={styles.metaLabel}>Message</Text>
            </Pressable>
          ) : null}
          {isSeller && onViewBuyerReviews ? (
            <Pressable
              onPress={(event) => {
                event.stopPropagation()
                onViewBuyerReviews(request.buyer_id)
              }}
              accessibilityRole="button"
              accessibilityLabel="View buyer reviews"
              style={({ pressed }) => [styles.metaItem, pressed && styles.actionPressed]}
            >
              <Feather name="star" size={12} color={colors.gray[500]} />
              <Text style={styles.metaLabel}>Reviews</Text>
            </Pressable>
          ) : null}
          <View style={styles.metaItem}>
            <Feather name="send" size={12} color={colors.gray[400]} />
            <Text style={styles.metaLabel}>
              {offerCount} {offerCount === 1 ? 'Offer' : 'Offers'}
            </Text>
          </View>
        </View>
      </Pressable>

      <View style={styles.actions}>
        {canFollow ? (
          <CardAction
            icon={request.buyer_is_following ? 'user-check' : 'user-plus'}
            label={request.buyer_is_following ? 'Following' : 'Follow'}
            selected={request.buyer_is_following}
            onPress={() => onFollow(request)}
          />
        ) : null}
        <CardAction icon="heart" label="Like" onPress={onSocialAction} />
        <CardAction icon="repeat" label="Repost" onPress={onSocialAction} />
        <CardAction icon="share-2" label="Share" onPress={onSocialAction} />
        {onSave ? (
          <Pressable
            onPress={(event) => {
              event.stopPropagation()
              onSave(event)
            }}
            accessibilityRole="button"
            accessibilityLabel={saved ? 'Remove saved demand' : 'Save demand'}
            accessibilityState={{ selected: saved }}
            style={({ pressed }) => [styles.saveBtn, pressed && styles.saveBtnActive]}
          >
            <Feather
              name="heart"
              size={16}
              color={saved ? colors.danger : colors.gray[400]}
              fill={saved ? colors.danger : 'none'}
            />
          </Pressable>
        ) : null}
        {onAction ? (
          <AppButton
            title={actionLabel}
            size="sm"
            icon="send"
            onPress={(event) => {
              event.stopPropagation()
              onAction(event)
            }}
            style={styles.actionBtn}
          />
        ) : null}
        <CardAction icon="eye" label="View" onPress={onPress} />
      </View>
    </Card>
  )
}

function CardAction({ icon, label, onPress, selected = false }) {
  return (
    <Pressable
      onPress={(event) => {
        event.stopPropagation()
        onPress?.(event)
      }}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={selected ? { selected: true } : undefined}
      style={({ pressed }) => [
        styles.actionChip,
        selected && styles.actionChipSelected,
        pressed && styles.actionPressed,
      ]}
    >
      <Feather
        name={icon}
        size={14}
        color={selected ? colors.primary : colors.gray[600]}
      />
      <Text style={[styles.actionText, selected && styles.actionTextSelected]}>
        {label}
      </Text>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  cardContent: {
    padding: spacing[2],
  },
  cardPressed: {
    opacity: 0.9,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[1],
  },
  headerInfo: {
    flex: 1,
    minWidth: 0,
  },
  buyerName: {
    fontFamily,
    fontSize: 13,
    fontWeight: weights.semibold,
    color: colors.secondary,
  },
  meta: {
    fontFamily,
    fontSize: 12,
    color: colors.gray[500],
    marginTop: 1,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing[1],
    marginTop: spacing[1],
  },
  title: {
    flex: 1,
    fontFamily,
    fontSize: 15,
    fontWeight: weights.semibold,
    color: colors.gray[900],
    lineHeight: 20,
  },
  priceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing[1],
    marginTop: 6,
  },
  description: {
    fontFamily,
    fontSize: 13,
    lineHeight: 19,
    color: colors.gray[600],
    marginTop: 6,
  },
  metaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 14,
    marginTop: 8,
  },
  metaItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    maxWidth: '60%',
  },
  metaLabel: {
    fontFamily,
    fontSize: 12,
    color: colors.gray[500],
  },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
    borderTopWidth: 1,
    borderTopColor: colors.gray[100],
    marginTop: 14,
    paddingTop: 10,
    paddingHorizontal: spacing[2],
    paddingBottom: spacing[1],
  },
  actionChip: {
    minHeight: 34,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderWidth: 1,
    borderColor: colors.gray[200],
    borderRadius: radii.sm,
    paddingHorizontal: 9,
    paddingVertical: 6,
  },
  actionChipSelected: {
    backgroundColor: colors.primaryLight,
    borderColor: colors.primary,
  },
  actionText: {
    fontFamily,
    fontSize: 11,
    fontWeight: weights.medium,
    color: colors.gray[600],
  },
  actionTextSelected: {
    color: colors.primary,
  },
  actionPressed: {
    opacity: 0.7,
  },
  saveBtn: {
    width: 34,
    height: 34,
    borderRadius: radii.sm,
    borderWidth: 1,
    borderColor: colors.gray[200],
    backgroundColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveBtnActive: {
    opacity: 0.85,
  },
  actionBtn: {
    flexGrow: 1,
    minWidth: 84,
  },
})