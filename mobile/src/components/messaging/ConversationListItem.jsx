import { Feather } from '@expo/vector-icons'
import { Pressable, StyleSheet, Text, View } from 'react-native'

import Avatar from '../common/Avatar'
import { colors, radii, spacing, typography } from '../../theme'
import { formatRelativeShort, truncateText } from '../../utils/format'

const { fontFamily, sizes, weights } = typography

export default function ConversationListItem({ conversation, active = false, onPress }) {
  if (!conversation) return null
  const other = conversation.other_party || {}
  const name = other.name || 'User'
  const lastMsg = conversation.last_message
  const preview = lastMsg ? lastMsg.content : 'No messages yet'
  const unread = (conversation.unread_count || 0) > 0

  return (
    <Pressable
      style={[styles.row, active && styles.rowActive]}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`Conversation with ${name}, ${conversation.unread_count || 0} unread`}
    >
      <Avatar name={name} size={42} />
      <View style={styles.center}>
        <View style={styles.topRow}>
          <Text style={[styles.name, unread && styles.nameUnread]} numberOfLines={1}>
            {name}
          </Text>
          <Text style={styles.time}>{lastMsg ? formatRelativeShort(lastMsg.created_at) : ''}</Text>
        </View>
        <Text style={[styles.preview, unread && styles.previewUnread]} numberOfLines={1}>
          {truncateText(preview, 60)}
        </Text>
        {conversation.buyer_request_title && (
          <Text style={styles.meta} numberOfLines={1}>
            {conversation.buyer_request_title}
          </Text>
        )}
      </View>
      <View style={styles.right}>
        {unread && (
          <>
            <View style={styles.dot} />
            <View style={styles.badge}>
              <Text style={styles.badgeText}>{conversation.unread_count}</Text>
            </View>
          </>
        )}
      </View>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[2],
    padding: spacing[2],
    backgroundColor: colors.white,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    ...require('../../theme/shadows').shadows.sm,
  },
  rowActive: {
    backgroundColor: colors.primaryLight,
    borderColor: colors.primary,
  },
  center: {
    flex: 1,
    gap: 2,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing[1],
  },
  name: {
    fontFamily,
    fontSize: sizes.sm,
    fontWeight: weights.semibold,
    color: colors.secondary,
    flexShrink: 1,
  },
  nameUnread: {
    fontWeight: weights.bold,
  },
  time: {
    fontFamily,
    fontSize: sizes.xs - 2,
    color: colors.gray[500],
  },
  preview: {
    fontFamily,
    fontSize: sizes.xs,
    color: colors.gray[600],
  },
  previewUnread: {
    fontWeight: weights.semibold,
    color: colors.secondary,
  },
  meta: {
    fontFamily,
    fontSize: sizes.xs - 2,
    color: colors.primary,
  },
  right: {
    alignItems: 'center',
    gap: 4,
    minWidth: 24,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.primary,
  },
  badge: {
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  badgeText: {
    fontFamily,
    fontSize: sizes.xs - 2,
    color: colors.white,
    fontWeight: weights.bold,
  },
})
