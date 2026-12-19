import { Feather } from '@expo/vector-icons'
import { StyleSheet, Text, View } from 'react-native'

import { colors, radii, spacing, typography } from '../../theme'
import { timeAgo } from '../../utils/format'
import Avatar from '../common/Avatar'
import Card from '../common/Card'
import PriceText from '../common/PriceText'
import StatusBadge from '../common/StatusBadge'

const { fontFamily, sizes, weights } = typography

/**
 * OrderCard — presentation-only order list card. Shows demand title, buyer→seller,
 * order status and escrow status, total amount and created time. Tapping navigates
 * to order detail; the card is read-only (no actions).
 */
export default function OrderCard({ order, onPress }) {
  const status = order.status ? colors.orderStatus?.[order.status] : null
  const escrow = order.escrow_status ? colors.escrowStatus?.[order.escrow_status] : null

  const demandName = order.buyer_request_title || order.title || 'Buyer demand'

  return (
    <Card
      onPress={onPress}
      accessibilityLabel={`${demandName}. ${status?.label ?? ''}. ${escrow?.label ?? ''}`}
    >
      <View style={styles.header}>
        <Avatar name={order.buyer?.name || 'Buyer'} size={36} />
        <View style={styles.headerInfo}>
          <Text style={styles.title} numberOfLines={1}>
            {demandName}
          </Text>
          <Text style={styles.meta}>
            {order.buyer?.name} → {order.seller?.name}
          </Text>
        </View>
      </View>

      <View style={styles.badges}>
        {status ? <StatusBadge label={status.label} bg={status.bg} color={status.color} size="md" /> : null}
        {escrow ? <StatusBadge label={escrow.label} bg={escrow.bg} color={escrow.color} size="md" /> : null}
      </View>

      <View style={styles.amountRow}>
        <PriceText amount={order.total_amount} decimals={2} size={16} />
        <Text style={styles.meta}>{timeAgo(order.created_at)}</Text>
      </View>

      <View style={styles.footer}>
        <Text style={styles.footerText}>View details</Text>
        <Feather name="chevron-right" size={16} color={colors.gray[500]} />
      </View>
    </Card>
  )
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[1],
  },
  headerInfo: {
    flex: 1,
    minWidth: 0,
  },
  title: {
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
  badges: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing[1],
    marginTop: spacing[1],
  },
  amountRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: spacing[1],
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 4,
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: colors.gray[100],
  },
  footerText: {
    fontFamily,
    fontSize: 12,
    fontWeight: weights.medium,
    color: colors.gray[500],
  },
})
