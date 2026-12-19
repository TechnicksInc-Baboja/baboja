import { Feather } from '@expo/vector-icons'
import { Pressable, StyleSheet, Text, View } from 'react-native'

import { colors, radii, spacing, typography } from '../../theme'
import { formatRelativeShort } from '../../utils/format'

const { fontFamily, sizes, weights } = typography

const TYPE_MAP = {
  offer_received: { icon: 'zap', color: colors.primary },
  offer_accepted: { icon: 'check-circle', color: colors.success },
  offer_rejected: { icon: 'x-circle', color: colors.danger },
  new_message: { icon: 'message-square', color: colors.primary },
  incoming_call: { icon: 'phone', color: colors.primary },
  call_missed: { icon: 'phone-missed', color: colors.danger },
  call_declined: { icon: 'phone-off', color: colors.warning },
  call_busy: { icon: 'phone-off', color: colors.warning },
  call_ended: { icon: 'phone', color: colors.info },
  call_failed: { icon: 'phone-missed', color: colors.danger },
  escrow_funded: { icon: 'lock', color: colors.success },
  escrow_released: { icon: 'unlock', color: colors.success },
  order_shipped: { icon: 'package', color: colors.info },
  order_delivered: { icon: 'check-circle', color: colors.success },
  order_completed: { icon: 'check-circle', color: colors.success },
  dispute_opened: { icon: 'alert-triangle', color: colors.warning },
  dispute_resolved: { icon: 'check-circle', color: colors.success },
  match_found: { icon: 'zap', color: colors.primary },
  wallet_deposit: { icon: 'credit-card', color: colors.success },
  wallet_withdrawal: { icon: 'credit-card', color: colors.warning },
  wallet_transfer: { icon: 'credit-card', color: colors.info },
  wallet_refund: { icon: 'rotate-ccw', color: colors.info },
  contact_fee_paid: { icon: 'dollar-sign', color: colors.success },
  contact_fee_expiring: { icon: 'clock', color: colors.warning },
  contact_fee_expired: { icon: 'clock', color: colors.danger },
  signup_welcome: { icon: 'user-plus', color: colors.primary },
  account_verified: { icon: 'shield', color: colors.success },
  account_suspended: { icon: 'alert-triangle', color: colors.danger },
  account_banned: { icon: 'alert-triangle', color: colors.danger },
  demand_approved: { icon: 'check-circle', color: colors.success },
  demand_rejected: { icon: 'x-circle', color: colors.danger },
}

export default function NotificationListItem({ notification, onPress, onMarkRead }) {
  if (!notification) return null
  const unread = !notification.is_read
  const map = TYPE_MAP[notification.type] || { icon: 'bell', color: colors.gray[500] }

  return (
    <Pressable
      style={[styles.item, unread && styles.itemUnread]}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`Notification ${unread ? 'unread' : 'read'}: ${notification.title}`}
    >
      <View style={[styles.iconWrap, { backgroundColor: map.color + '20' }]}>
        <Feather name={map.icon} size={18} color={map.color} />
      </View>
      <View style={styles.content}>
        <View style={styles.topRow}>
          <Text style={[styles.title, unread && styles.titleUnread]} numberOfLines={1}>
            {notification.title}
          </Text>
          <Text style={styles.time}>{formatRelativeShort(notification.created_at)}</Text>
        </View>
        <Text style={styles.message} numberOfLines={2}>
          {notification.message}
        </Text>
      </View>
      <View style={styles.right}>
        {unread ? (
          <>
            <View style={styles.dot} />
            {onMarkRead && (
              <Pressable
                onPress={(e) => {
                  e.stopPropagation()
                  onMarkRead()
                }}
                style={styles.markBtn}
                accessibilityRole="button"
                accessibilityLabel="Mark notification as read"
              >
                <Feather name="check" size={14} color={colors.primary} />
              </Pressable>
            )}
          </>
        ) : null}
      </View>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[2],
    padding: spacing[2],
    backgroundColor: colors.white,
    borderRadius: radii.lg,
    borderLeftWidth: 0,
    borderWidth: 1,
    borderColor: colors.border,
    ...require('../../theme/shadows').shadows.sm,
  },
  itemUnread: {
    backgroundColor: colors.primaryLight,
    borderLeftWidth: 3,
    borderLeftColor: colors.primary,
    borderColor: colors.primary,
  },
  iconWrap: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  content: {
    flex: 1,
    gap: 2,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing[1],
  },
  title: {
    fontFamily,
    fontSize: sizes.sm,
    fontWeight: weights.semibold,
    color: colors.secondary,
    flexShrink: 1,
  },
  titleUnread: {
    fontWeight: weights.bold,
  },
  time: {
    fontFamily,
    fontSize: sizes.xs - 2,
    color: colors.gray[500],
  },
  message: {
    fontFamily,
    fontSize: sizes.xs,
    color: colors.gray[600],
  },
  right: {
    alignItems: 'center',
    gap: 6,
    minWidth: 24,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.primary,
  },
  markBtn: {
    padding: 4,
    borderRadius: radii.full,
  },
})
