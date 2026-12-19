import { Feather } from '@expo/vector-icons'
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import AppButton from '../forms/AppButton'
import { colors, radii, spacing, typography } from '../../theme'
import { formatFullDateTime } from '../../utils/format'

const { fontFamily, sizes, weights } = typography

const TYPE_MAP = {
  offer_received: { icon: 'zap', color: colors.primary },
  offer_accepted: { icon: 'check-circle', color: colors.success },
  offer_rejected: { icon: 'x-circle', color: colors.danger },
  new_message: { icon: 'message-square', color: colors.primary },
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

export default function NotificationDetailModal({
  notification,
  visible,
  onClose,
  onMarkRead,
  onDelete,
  route,
  onNavigate,
}) {
  const insets = useSafeAreaInsets()
  if (!notification) return null
  const unread = !notification.is_read
  const map = TYPE_MAP[notification.type] || { icon: 'bell', color: colors.gray[500] }

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.scrim}>
        <Pressable style={styles.scrimPress} onPress={onClose} />
        <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, spacing[3]) }]}>
          <View style={styles.header}>
            <View style={[styles.iconWrap, { backgroundColor: map.color + '20' }]}>
              <Feather name={map.icon} size={20} color={map.color} />
            </View>
            <View style={styles.headerText}>
              <Text style={styles.title}>{notification.title}</Text>
              <Text style={styles.time}>{formatFullDateTime(notification.created_at)}</Text>
            </View>
            <Pressable onPress={onClose} style={styles.closeBtn} accessibilityRole="button" accessibilityLabel="Close">
              <Feather name="x" size={18} color={colors.gray[600]} />
            </Pressable>
          </View>
          <View style={styles.body}>
            <Text style={styles.message}>{notification.message}</Text>
            {route && (
              <Pressable onPress={() => onNavigate?.(route)} style={styles.viewLink} accessibilityRole="button">
                <Text style={styles.viewLinkText}>View details</Text>
                <Feather name="arrow-right" size={14} color={colors.primary} />
              </Pressable>
            )}
          </View>
          <View style={styles.actions}>
            {unread && (
              <AppButton
                title="Mark as read"
                variant="outline"
                onPress={onMarkRead}
                style={styles.actionBtn}
              />
            )}
            {onDelete && (
              <AppButton
                title="Delete"
                variant="outline"
                onPress={onDelete}
                style={[styles.actionBtn, styles.dangerBtn]}
                textStyle={{ color: colors.danger }}
              />
            )}
            <AppButton title="Close" variant="ghost" onPress={onClose} style={styles.actionBtn} />
          </View>
        </View>
      </View>
    </Modal>
  )
}

const styles = StyleSheet.create({
  scrim: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'flex-end',
  },
  scrimPress: {
    flex: 1,
  },
  sheet: {
    backgroundColor: colors.white,
    borderTopLeftRadius: radii.xl,
    borderTopRightRadius: radii.xl,
    padding: spacing[3],
    gap: spacing[3],
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[2],
  },
  iconWrap: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerText: {
    flex: 1,
    gap: 2,
  },
  title: {
    fontFamily,
    fontSize: sizes.md,
    fontWeight: weights.bold,
    color: colors.secondary,
  },
  time: {
    fontFamily,
    fontSize: sizes.xs,
    color: colors.gray[500],
  },
  closeBtn: {
    padding: 6,
    borderRadius: radii.full,
  },
  body: {
    gap: spacing[2],
  },
  message: {
    fontFamily,
    fontSize: sizes.sm,
    color: colors.gray[700],
    lineHeight: 20,
  },
  viewLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    alignSelf: 'flex-start',
  },
  viewLinkText: {
    fontFamily,
    fontSize: sizes.sm,
    color: colors.primary,
    fontWeight: weights.semibold,
  },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing[1],
  },
  actionBtn: {
    flexGrow: 1,
    minWidth: '30%',
  },
  dangerBtn: {
    borderColor: colors.danger,
  },
})
