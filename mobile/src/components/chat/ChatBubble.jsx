import { Feather } from '@expo/vector-icons'
import { useState } from 'react'
import { Image, StyleSheet, Text, View } from 'react-native'

import AttachmentPreview from '../messaging/AttachmentPreview'
import { colors, typography } from '../../theme'
import { formatChatTime } from '../../utils/chat'

const { fontFamily, sizes, weights } = typography

function Ticks({ read }) {
  return (
    <View style={styles.ticks} accessibilityLabel={read ? 'Read' : 'Sent'}>
      <Feather name="check" size={12} color={read ? '#BFE8FF' : colors.white} />
      {read ? (
        <Feather name="check" size={12} color="#BFE8FF" style={styles.secondTick} />
      ) : null}
    </View>
  )
}

/**
 * ChatBubble — a single message. Supports sent/received styling, read ticks,
 * attachments, the locked blur used while a buyer has not accepted, and the
 * rich demand card attached to the conversation's first message.
 */
export default function ChatBubble({
  message,
  isOwn = false,
  locked = false,
  demandCard = false,
  demandImage = null,
  demandTitle = '',
}) {
  const [imageFailed, setImageFailed] = useState(false)
  if (!message) return null

  return (
    <View style={[styles.row, isOwn ? styles.rowOwn : styles.rowOther]}>
      <View
        style={[
          styles.bubble,
          isOwn ? styles.bubbleOwn : styles.bubbleOther,
          locked && styles.bubbleLocked,
          demandCard && styles.bubbleRich,
        ]}
      >
        {demandCard ? (
          <View style={[styles.demand, isOwn && styles.demandOwn]}>
            <View style={styles.demandImage}>
              {demandImage && !imageFailed ? (
                <Image
                  source={{ uri: demandImage }}
                  style={styles.demandImageInner}
                  resizeMode="cover"
                  onError={() => setImageFailed(true)}
                  accessibilityIgnoresInvertColors
                />
              ) : (
                <Feather name="inbox" size={18} color={colors.gray[400]} />
              )}
            </View>
            <View style={styles.demandCopy}>
              <Text style={[styles.demandLabel, isOwn && styles.textOwnMuted]}>Buyer request</Text>
              <Text style={[styles.demandTitle, isOwn && styles.textOwn]} numberOfLines={1}>
                {demandTitle || 'Request details'}
              </Text>
            </View>
          </View>
        ) : null}

        {locked ? (
          <View style={styles.locked}>
            <View style={[styles.lockedLine, isOwn && styles.lockedLineOwn]} />
            <View style={[styles.lockedLine, styles.lockedLineShort, isOwn && styles.lockedLineOwn]} />
          </View>
        ) : (
          <>
            {message.attachment ? (
              <View style={[styles.attachment, demandCard && styles.attachmentRich]}>
                <AttachmentPreview attachment={message.attachment} />
              </View>
            ) : null}
            {message.content ? (
              <Text
                style={[
                  styles.text,
                  isOwn ? styles.textOwn : styles.textOther,
                  demandCard && styles.textRich,
                ]}
              >
                {message.content}
              </Text>
            ) : null}
          </>
        )}

        <View style={[styles.meta, demandCard && styles.metaRich]}>
          <Text style={[styles.time, isOwn ? styles.timeOwn : styles.timeOther]}>
            {formatChatTime(message.created_at)}
          </Text>
          {isOwn ? <Ticks read={!!message.is_read} /> : null}
        </View>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    marginBottom: 6,
  },
  rowOwn: {
    justifyContent: 'flex-end',
  },
  rowOther: {
    justifyContent: 'flex-start',
  },
  bubble: {
    maxWidth: '84%',
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 15,
    gap: 4,
  },
  bubbleOther: {
    backgroundColor: colors.white,
    borderBottomLeftRadius: 4,
    shadowColor: '#0F172A',
    shadowOpacity: 0.07,
    shadowRadius: 2,
    shadowOffset: { width: 0, height: 1 },
    elevation: 1,
  },
  bubbleOwn: {
    backgroundColor: colors.primary,
    borderBottomLeftRadius: 15,
    borderBottomRightRadius: 4,
    shadowColor: colors.primary,
    shadowOpacity: 0.22,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
  bubbleLocked: {
    minWidth: 180,
  },
  bubbleRich: {
    padding: 0,
    overflow: 'hidden',
  },
  demand: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    paddingVertical: 9,
    paddingHorizontal: 12,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(0,0,0,0.08)',
  },
  demandOwn: {
    borderBottomColor: 'rgba(255,255,255,0.22)',
  },
  demandImage: {
    width: 38,
    height: 38,
    borderRadius: 8,
    overflow: 'hidden',
    backgroundColor: colors.gray[100],
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  demandImageInner: {
    width: '100%',
    height: '100%',
  },
  demandCopy: {
    flex: 1,
    minWidth: 0,
  },
  demandLabel: {
    fontFamily,
    fontSize: sizes.xs - 2,
    fontWeight: weights.extrabold,
    letterSpacing: 0.4,
    textTransform: 'uppercase',
    color: colors.primary,
    opacity: 0.8,
  },
  demandTitle: {
    fontFamily,
    fontSize: sizes.xs + 0.5,
    fontWeight: weights.bold,
    color: colors.secondary,
  },
  text: {
    fontFamily,
    fontSize: sizes.sm,
    lineHeight: 20,
  },
  textOwn: {
    color: colors.white,
  },
  textOther: {
    color: colors.secondary,
  },
  textOwnMuted: {
    color: colors.white,
  },
  attachment: {
    marginBottom: 2,
  },
  attachmentRich: {
    paddingTop: 7,
    paddingHorizontal: 12,
  },
  textRich: {
    paddingTop: 7,
    paddingHorizontal: 12,
  },
  locked: {
    paddingVertical: 4,
    gap: 6,
  },
  lockedLine: {
    height: 9,
    width: '100%',
    borderRadius: 5,
    backgroundColor: colors.gray[300],
    opacity: 0.7,
  },
  lockedLineOwn: {
    backgroundColor: colors.white,
    opacity: 0.35,
  },
  lockedLineShort: {
    width: '62%',
  },
  meta: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-end',
    justifyContent: 'flex-end',
    gap: 4,
    marginTop: 1,
  },
  metaRich: {
    paddingHorizontal: 12,
    paddingBottom: 7,
  },
  time: {
    fontFamily,
    fontSize: sizes.xs - 2,
  },
  timeOwn: {
    color: colors.white,
    opacity: 0.72,
  },
  timeOther: {
    color: colors.gray[500],
  },
  ticks: {
    flexDirection: 'row',
    alignItems: 'center',
    opacity: 0.9,
  },
  secondTick: {
    marginLeft: -6,
  },
})
