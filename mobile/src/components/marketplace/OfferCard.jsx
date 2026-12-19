import { Feather } from '@expo/vector-icons'
import { StyleSheet, Text, View } from 'react-native'

import { colors, spacing, typography } from '../../theme'
import { timeAgo } from '../../utils/format'
import Avatar from '../common/Avatar'
import Card from '../common/Card'
import PriceText from '../common/PriceText'
import StatusBadge from '../common/StatusBadge'
import AppButton from '../forms/AppButton'

const { fontFamily, sizes, weights } = typography

/**
 * OfferCard — a seller's offer on a buyer request (website's
 * .of-comparison-card / .of-card). `selected` applies the accepted-style
 * border + tint (#16A34A / #F0FDF4). Pure presentation: accept/submit
 * callbacks come from the caller. Reads the backend-aligned offer shape
 * (offered_price / delivery_days / warranty_info / message / status).
 */
export default function OfferCard({
  offer,
  onPress,
  onAccept,
  showAccept = false,
  selected = false,
  acceptLabel = 'Accept Offer',
}) {
  const canAccept = Boolean(onAccept) || showAccept

  return (
    <Card
      onPress={onPress}
      style={selected && styles.cardSelected}
      accessibilityLabel={`${offer.seller_name}. Offer ${offer.offered_price}. ${offer.delivery_days ?? ''} days delivery`.trim()}
    >
      <View style={styles.header}>
        <Avatar name={offer.seller_name} size={40} />
        <View style={styles.headerInfo}>
          <Text style={styles.sellerName} numberOfLines={1}>
            {offer.seller_name}
          </Text>
          <Text style={styles.meta}>{timeAgo(offer.created_at)}</Text>
        </View>
        {selected ? (
          <View style={styles.selectedBadge}>
            <Feather name="check" size={14} color={colors.white} strokeWidth={3} />
          </View>
        ) : null}
        {offer.status ? renderStatus(offer.status) : null}
      </View>

      <View style={styles.priceRow}>
        <PriceText amount={offer.offered_price} size={18} decimals={2} />
      </View>

      {offer.delivery_days ? (
        <View style={styles.deliveryRow}>
          <Feather name="truck" size={14} color={colors.gray[500]} />
          <Text style={styles.deliveryText}>
            {offer.delivery_days} {offer.delivery_days === 1 ? 'day' : 'days'} delivery
          </Text>
        </View>
      ) : null}

      {offer.message ? (
        <Text style={styles.message} numberOfLines={3}>
          {offer.message}
        </Text>
      ) : null}

      {offer.warranty_info ? (
        <Text style={styles.validity}>Warranty: {offer.warranty_info}</Text>
      ) : null}

      {canAccept ? (
        <AppButton
          title={acceptLabel}
          variant="success"
          size="sm"
          fullWidth
          icon="check"
          onPress={onAccept}
          style={styles.acceptBtn}
        />
      ) : null}
    </Card>
  )
}

function renderStatus(status) {
  const style = colors.offerStatus?.[status] ?? colors.requestStatus[status]
  if (!style) return null
  return <StatusBadge label={style.label} bg={style.bg} color={style.color} size="md" />
}

const styles = StyleSheet.create({
  cardSelected: {
    borderWidth: 2,
    borderColor: colors.success,
    backgroundColor: colors.successBg,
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
  sellerName: {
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
  selectedBadge: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: colors.success,
    alignItems: 'center',
    justifyContent: 'center',
  },
  priceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: spacing[1],
  },
  deliveryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 6,
  },
  deliveryText: {
    fontFamily,
    fontSize: 13,
    fontWeight: weights.semibold,
    color: colors.gray[600],
  },
  message: {
    fontFamily,
    fontSize: 12.5,
    lineHeight: 19,
    color: colors.gray[600],
    marginTop: 8,
  },
  validity: {
    fontFamily,
    fontSize: 12,
    color: colors.gray[500],
    marginTop: 8,
  },
  acceptBtn: {
    marginTop: spacing[2],
  },
})