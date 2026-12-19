import { Feather } from '@expo/vector-icons'
import { Pressable, StyleSheet, Text, View } from 'react-native'

import Avatar from '../common/Avatar'
import ChatStatusPill from './ChatStatusPill'
import PresenceDot from './PresenceDot'
import { colors, spacing, typography } from '../../theme'
import { formatChatRelative, formatLastSeen, messagePreview } from '../../utils/chat'

const { fontFamily, sizes, weights } = typography

/**
 * ChatConversationRow — the chat-app list row: avatar with presence dot,
 * name/time, preview or "typing…", unread badge and the linked demand title.
 * Mirrors the website's `.chat-row` treatment.
 */
export default function ChatConversationRow({ conversation, onPress }) {
  if (!conversation) return null
  const other = conversation.other || {}
  const name = other.name || 'User'
  const viewerId = conversation.viewer_role === 'seller' ? conversation.seller_id : conversation.buyer_id
  const last = conversation.last_message
  const preview = last
    ? `${last.sender_id === viewerId ? 'You: ' : ''}${messagePreview(last)}`
    : 'No messages yet'
  const unread = (conversation.unread_count || 0) > 0
  const presenceText = other.online ? 'Online now' : formatLastSeen(other.last_seen_at)

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`Conversation with ${name}, ${other.online ? 'online' : 'offline'}, ${conversation.unread_count || 0} unread`}
      style={({ pressed }) => [styles.row, unread && styles.rowUnread, pressed && styles.rowPressed]}
    >
      <View style={styles.avatarWrap}>
        <Avatar name={name} size={46} />
        <PresenceDot online={other.online} size={12} style={styles.avatarDot} />
      </View>

      <View style={styles.main}>
        <View style={styles.topRow}>
          <Text style={[styles.name, unread && styles.nameUnread]} numberOfLines={1}>
            {name}
          </Text>
          <Text style={styles.time}>{last ? formatChatRelative(last.created_at) : ''}</Text>
        </View>

        <View style={styles.previewRow}>
          <Text style={[styles.preview, unread && styles.previewUnread]} numberOfLines={1}>
            {other.typing ? 'typing…' : preview}
          </Text>
          {unread ? (
            <View style={styles.badge}>
              <Text style={styles.badgeText}>{conversation.unread_count > 99 ? '99+' : conversation.unread_count}</Text>
            </View>
          ) : null}
        </View>

        <View style={styles.metaRow}>
          <View style={styles.presenceWrap}>
            <Feather
              name={other.online ? 'wifi' : 'clock'}
              size={10}
              color={other.online ? colors.successDark : colors.gray[400]}
            />
            <Text style={[styles.metaText, other.online && styles.metaOnline]} numberOfLines={1}>
              {presenceText}
            </Text>
          </View>
          {conversation.buyer_request_title ? (
            <Text style={styles.requestTitle} numberOfLines={1}>
              {conversation.buyer_request_title}
            </Text>
          ) : null}
          <ChatStatusPill status={conversation.status} />
        </View>
      </View>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[2] - 4,
    paddingVertical: 11,
    paddingHorizontal: spacing[2],
    backgroundColor: colors.white,
    borderBottomWidth: 1,
    borderBottomColor: colors.gray[100],
  },
  rowUnread: {
    backgroundColor: '#FFFAF7',
  },
  rowPressed: {
    backgroundColor: colors.gray[50],
  },
  avatarWrap: {
    position: 'relative',
    flexShrink: 0,
  },
  avatarDot: {
    position: 'absolute',
    right: 0,
    bottom: 1,
  },
  main: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: spacing[1],
  },
  name: {
    flexShrink: 1,
    fontFamily,
    fontSize: sizes.sm,
    fontWeight: weights.bold,
    color: colors.secondary,
  },
  nameUnread: {
    fontWeight: weights.extrabold,
  },
  time: {
    flexShrink: 0,
    fontFamily,
    fontSize: sizes.xs - 1,
    color: colors.gray[400],
  },
  previewRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[1],
  },
  preview: {
    flex: 1,
    minWidth: 0,
    fontFamily,
    fontSize: sizes.xs + 0.5,
    color: colors.gray[600],
  },
  previewUnread: {
    color: colors.secondary,
    fontWeight: weights.semibold,
  },
  badge: {
    minWidth: 19,
    height: 19,
    paddingHorizontal: 5,
    borderRadius: 10,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: {
    fontFamily,
    fontSize: sizes.xs - 2,
    fontWeight: weights.bold,
    color: colors.white,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minWidth: 0,
  },
  presenceWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    flexShrink: 1,
  },
  metaText: {
    fontFamily,
    fontSize: sizes.xs - 2,
    color: colors.gray[400],
    flexShrink: 1,
  },
  metaOnline: {
    color: colors.successDark,
    fontWeight: weights.bold,
  },
  requestTitle: {
    flexShrink: 1,
    paddingLeft: 6,
    borderLeftWidth: 1,
    borderLeftColor: colors.gray[200],
    fontFamily,
    fontSize: sizes.xs - 2,
    color: colors.gray[400],
  },
})
