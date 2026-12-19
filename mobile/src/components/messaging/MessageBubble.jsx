import { StyleSheet, Text, View } from 'react-native'

import AttachmentPreview from './AttachmentPreview'
import { colors, radii, spacing, typography } from '../../theme'
import { formatMessageTime } from '../../utils/format'

const { fontFamily, sizes, weights } = typography

export default function MessageBubble({ message, isOwn }) {
  if (!message) return null
  const hasAttachment = !!message.attachment
  const content = message.content || ''

  return (
    <View style={[styles.row, isOwn ? styles.rowOwn : styles.rowOther]}>
      <View style={[styles.bubble, isOwn ? styles.bubbleOwn : styles.bubbleOther]}>
        {hasAttachment && <AttachmentPreview attachment={message.attachment} />}
        {content.trim().length > 0 && (
          <Text style={[styles.text, isOwn ? styles.textOwn : styles.textOther]}>
            {content}
          </Text>
        )}
        <Text style={[styles.time, isOwn ? styles.timeOwn : styles.timeOther]}>
          {formatMessageTime(message.created_at)}
        </Text>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    marginBottom: spacing[2],
    maxWidth: '100%',
  },
  rowOwn: {
    justifyContent: 'flex-end',
  },
  rowOther: {
    justifyContent: 'flex-start',
  },
  bubble: {
    maxWidth: '78%',
    borderRadius: 14,
    paddingVertical: 8,
    paddingHorizontal: 12,
    gap: 4,
  },
  bubbleOwn: {
    backgroundColor: colors.primary,
    borderTopRightRadius: 4,
  },
  bubbleOther: {
    backgroundColor: colors.gray[100],
    borderTopLeftRadius: 4,
  },
  text: {
    fontFamily,
    fontSize: sizes.sm,
    fontWeight: weights.regular,
    lineHeight: 20,
  },
  textOwn: {
    color: colors.white,
  },
  textOther: {
    color: colors.secondary,
  },
  time: {
    fontFamily,
    fontSize: sizes.xs - 2,
    alignSelf: 'flex-end',
    marginTop: 2,
  },
  timeOwn: {
    color: colors.white,
    opacity: 0.7,
  },
  timeOther: {
    color: colors.gray[500],
  },
})
