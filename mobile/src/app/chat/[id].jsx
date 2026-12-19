import { Feather } from '@expo/vector-icons'
import { Stack, router, useCanGoBack, useFocusEffect, useLocalSearchParams } from 'expo-router'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  FlatList,
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native'

import {
  AppButton,
  AttachmentPreview,
  Avatar,
  ChatBubble,
  ChatContactAccessBanner,
  ChatStatusPill,
  EmptyState,
  ErrorView,
  FileSourceSheet,
  LoadingView,
  PresenceDot,
  PresenceLabel,
  ScreenContainer,
  TypingIndicator,
} from '../../components'
import CallPanel from '../../components/chat/CallPanel'
import {
  acceptChatConversation,
  fetchChatConversation,
  fetchChatMessagePage,
  fetchChatMessages,
  rejectChatConversation,
  sendChatMessage,
  setChatTyping,
} from '../../services/api/chatHandlers'
import { pickedFileName, pickedMimeType, resolvePickedFileSize } from '../../services/api/uploads'
import {
  MAX_MESSAGE_ATTACHMENT_BYTES,
  MESSAGE_ATTACHMENT_MIME_TYPES,
} from '../../constants/chat'
import { colors, radii, spacing, typography } from '../../theme'
import { formatDayLabel } from '../../utils/format'
import { formatRemaining, getRejectionRemaining } from '../../utils/chat'
import { isContactAccessError } from '../../utils/contactAccess'
import { pickDocument, pickImage } from '../../utils/pickers'
import useChatContactAccess from '../../hooks/useChatContactAccess'

const { fontFamily, sizes, weights } = typography
const PRESENCE_REFRESH_MS = 4000
// Back off on repeated refresh failures so an unreachable API does not get a
// request every 4 seconds for as long as the chat stays open.
const MAX_PRESENCE_REFRESH_MS = 60000
const TYPING_THROTTLE_MS = 2500

// Camera + library are the practical sources for the image/video/audio files
// the API accepts; the document picker covers audio and video from storage.
const CHAT_ATTACHMENT_SOURCES = [
  { key: 'camera', icon: 'camera', label: 'Take a photo' },
  { key: 'library', icon: 'image', label: 'Choose from library' },
  { key: 'file', icon: 'file-text', label: 'Choose a file' },
]

// Map a picked MIME type onto the coarse types AttachmentPreview understands.
function attachmentPreviewType(mime = '') {
  const raw = String(mime).toLowerCase()
  if (raw.startsWith('image/')) return 'image'
  if (raw.startsWith('video/')) return 'video'
  if (raw.startsWith('audio/')) return 'audio'
  return 'file'
}

function mergeMessages(previous, incoming, viewerId, otherLastReadAt) {
  const byId = new Map(previous.map((message) => [message.id, message]))
  incoming.forEach((message) => byId.set(message.id, message))
  const readAt = otherLastReadAt ? new Date(otherLastReadAt).getTime() : null
  return Array.from(byId.values())
    .map((message) => {
      if (message.sender_id !== viewerId) return message
      const isRead = readAt != null && new Date(message.created_at).getTime() <= readAt
      return message.is_read === isRead ? message : { ...message, is_read: isRead }
    })
    .sort((a, b) => new Date(a.created_at) - new Date(b.created_at) || a.id - b.id)
}

function latestMessageId(messages) {
  return messages.reduce((latest, message) => Math.max(latest, message.id), 0) || null
}

export default function ChatConversationScreen() {
  const { id } = useLocalSearchParams()
  const canGoBack = useCanGoBack()

  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [conversation, setConversation] = useState(null)
  const [messages, setMessages] = useState([])
  const [draft, setDraft] = useState('')
  const [sending, setSending] = useState(false)
  const [sendError, setSendError] = useState(null)
  const [historyError, setHistoryError] = useState(null)
  const [hasOlderMessages, setHasOlderMessages] = useState(false)
  const [loadingOlderMessages, setLoadingOlderMessages] = useState(false)
  const [demandImageFailed, setDemandImageFailed] = useState(false)
  const [pendingAttachment, setPendingAttachment] = useState(null)
  const [attachSheetOpen, setAttachSheetOpen] = useState(false)
  const contactAccess = useChatContactAccess({
    audience: conversation?.viewer_role,
    enabled: Boolean(conversation),
    conversationId: id,
  })

  const listRef = useRef(null)
  const mountedRef = useRef(true)
  const lastTypingRef = useRef(0)
  const lastRenderedMessageIdRef = useRef(null)
  const lastMessageIdRef = useRef(null)

  const load = useCallback(async ({ silent = false } = {}) => {
    if (!silent) {
      setLoading(true)
      setError(null)
    }
    try {
      const [freshConversation, messagePage] = await Promise.all([
        fetchChatConversation(id),
        fetchChatMessagePage(id),
      ])
      if (!mountedRef.current) return
      setConversation(freshConversation)
      setMessages(messagePage.messages)
      setHasOlderMessages(messagePage.hasMore)
      lastRenderedMessageIdRef.current = null
      lastMessageIdRef.current = latestMessageId(messagePage.messages)
    } catch (e) {
      if (mountedRef.current && !silent) {
        setError(e.message || 'Could not load this conversation.')
      }
    } finally {
      if (mountedRef.current && !silent) setLoading(false)
    }
  }, [id])

  // Poll presence/typing and message receipts while the screen is focused.
  // A failed refresh keeps the current state and doubles the delay (capped at
  // MAX_PRESENCE_REFRESH_MS); the next success returns to the normal cadence.
  useFocusEffect(
    useCallback(() => {
      mountedRef.current = true
      let cancelled = false
      load()
      let timer = null
      let delay = PRESENCE_REFRESH_MS
      const poll = async () => {
        try {
          const [freshConversation, freshMessages] = await Promise.all([
            fetchChatConversation(id),
            fetchChatMessages(id, { afterId: lastMessageIdRef.current }),
          ])
          delay = PRESENCE_REFRESH_MS
          if (cancelled || !mountedRef.current) return
          setConversation(freshConversation)
          const viewerId = freshConversation.viewer_role === 'seller'
            ? freshConversation.seller_id
            : freshConversation.buyer_id
          setMessages((previous) => mergeMessages(
            previous,
            freshMessages,
            viewerId,
            freshConversation.other_last_read_at,
          ))
          lastMessageIdRef.current = latestMessageId([
            ...freshMessages,
            { id: lastMessageIdRef.current ?? 0 },
          ])
        } catch {
          if (cancelled) return
          delay = Math.min(delay * 2, MAX_PRESENCE_REFRESH_MS)
        }
        if (!cancelled) timer = setTimeout(poll, delay)
      }
      timer = setTimeout(poll, delay)
      return () => {
        cancelled = true
        mountedRef.current = false
        if (timer) clearTimeout(timer)
      }
    }, [id, load])
  )

  const scrollToEnd = useCallback(() => {
    setTimeout(() => listRef.current?.scrollToEnd({ animated: true }), 80)
  }, [])

  const viewerId = conversation?.viewer_role === 'seller'
    ? conversation?.seller_id
    : conversation?.buyer_id

  const loadOlderMessages = useCallback(async () => {
    const beforeId = messages[0]?.id
    if (!beforeId || !hasOlderMessages || loadingOlderMessages) return
    setLoadingOlderMessages(true)
    setHistoryError(null)
    try {
      const page = await fetchChatMessagePage(id, { beforeId })
      if (!mountedRef.current) return
      setMessages((previous) => [...page.messages, ...previous])
      setHasOlderMessages(page.hasMore)
    } catch (e) {
      if (mountedRef.current) {
        setHistoryError(e.message || 'Could not load earlier messages.')
      }
    } finally {
      if (mountedRef.current) setLoadingOlderMessages(false)
    }
  }, [
    hasOlderMessages,
    id,
    loadingOlderMessages,
    messages,
  ])

  useEffect(() => {
    const latestId = messages[messages.length - 1]?.id ?? null
    if (latestId != null && latestId !== lastRenderedMessageIdRef.current) {
      lastRenderedMessageIdRef.current = latestId
      scrollToEnd()
    }
  }, [messages, scrollToEnd])

  const groupedMessages = useMemo(() => {
    const groups = []
    let lastDay = null
    messages.forEach((message) => {
      const day = formatDayLabel(message.created_at)
      if (day !== lastDay) {
        groups.push({ type: 'divider', key: `day-${day}`, label: day })
        lastDay = day
      }
      groups.push({ type: 'message', key: `message-${message.id}`, message })
    })
    return groups
  }, [messages])

  const other = conversation?.other || {}
  const otherName = other.name || 'Conversation'
  const canSend = conversation?.status === 'active'
  const isPendingBuyer = conversation?.status === 'pending' && viewerId === conversation?.buyer_id
  const hasSellerSent = messages.some((message) => message.sender_id === viewerId)
  const rejectionRemaining = getRejectionRemaining(conversation?.rejected_at)
  const isSeller = conversation?.viewer_role === 'seller'
  const isRejectedBlocked = isSeller && rejectionRemaining > 0
  const remainingAttempts = Math.max(0, 3 - (conversation?.rejection_count || 0))

  const handleDraftChange = (value) => {
    setDraft(value)
    if (!conversation || conversation.status !== 'active') return
    const now = Date.now()
    if (now - lastTypingRef.current > TYPING_THROTTLE_MS) {
      lastTypingRef.current = now
      setChatTyping(id).catch(() => {})
    }
  }

  const handleSend = () => {
    if (!conversation || sending) return
    const text = draft.trim()
    if (!text && !pendingAttachment) return
    setSendError(null)
    setSending(true)
    sendChatMessage(id, {
      content: text,
      attachment: pendingAttachment?.file ?? null,
    })
      .then((message) => {
        if (!mountedRef.current) return
        const viewerId = conversation.viewer_role === 'seller'
          ? conversation.seller_id
          : conversation.buyer_id
        setMessages((previous) => mergeMessages(
          previous,
          [message],
          viewerId,
          conversation.other_last_read_at,
        ))
        lastMessageIdRef.current = Math.max(
          lastMessageIdRef.current ?? 0,
          message.id,
        ) || null
        setDraft('')
        setPendingAttachment(null)
        fetchChatConversation(id)
          .then((fresh) => {
            if (mountedRef.current) setConversation(fresh)
          })
          .catch(() => {})
      })
      .catch((e) => {
        if (!mountedRef.current) return
        if (isContactAccessError(e)) {
          contactAccess.markAccessExpired()
          setSendError('Contact access expired. Renew access to continue messaging.')
        } else {
          setSendError(e.message || 'Message failed to send.')
        }
      })
      .finally(() => {
        if (mountedRef.current) setSending(false)
      })
  }

  // The API accepts image/video/audio files up to 2 MB (MessageCreateSerializer),
  // so the picker checks both before the message is sent.
  const handleAttachSource = async (source) => {
    setAttachSheetOpen(false)
    setSendError(null)

    let file = null
    try {
      file = source === 'file'
        ? await pickDocument({ type: MESSAGE_ATTACHMENT_MIME_TYPES })
        : await pickImage({ source, quality: 0.8 })
    } catch (err) {
      setSendError(err?.message || 'The file picker could not be opened.')
      return
    }
    if (!file) return

    let mime = pickedMimeType(file)
    // Image/video pickers can return `type: 'image'` (etc.) with no MIME and
    // no file extension (common for content:// URIs). Map that category to a
    // MIME the API accepts instead of rejecting the file client-side.
    if (mime === 'application/octet-stream') {
      if (file.type === 'image') mime = 'image/jpeg'
      else if (file.type === 'video') mime = 'video/mp4'
      else if (file.type === 'audio') mime = 'audio/mpeg'
    }
    const allowed = MESSAGE_ATTACHMENT_MIME_TYPES.some((pattern) =>
      mime.startsWith(pattern.replace('/*', '/'))
    )
    if (!allowed) {
      setSendError('Attachments must be a photo, video or audio file.')
      return
    }

    const size = await resolvePickedFileSize(file)
    if (size != null && size > MAX_MESSAGE_ATTACHMENT_BYTES) {
      setSendError('Attachments must be 2 MB or smaller.')
      return
    }

    setPendingAttachment({
      file: { ...file, mimeType: mime },
      preview: {
        url: file.uri,
        name: pickedFileName(file, 'attachment'),
        type: attachmentPreviewType(mime),
      },
    })
  }

  const handleAccept = () => {
    setSendError(null)
    acceptChatConversation(id)
      .then(() => load({ silent: true }))
      .catch((e) => setSendError(e.message || 'Could not accept this request.'))
  }

  const handleReject = () => {
    setSendError(null)
    rejectChatConversation(id)
      .then(() => load({ silent: true }))
      .catch((e) => setSendError(e.message || 'Could not reject this request.'))
  }

  const renderMessage = ({ item }) => {
    if (item.type === 'divider') {
      return (
        <View style={styles.dayDivider}>
          <Text style={styles.dayDividerText}>{item.label}</Text>
        </View>
      )
    }
    const message = item.message
    const isOwn = message.sender_id === viewerId
    const isFirst = messages[0]?.id === message.id
    const locked = conversation?.status === 'pending' && viewerId === conversation?.buyer_id && !isOwn
    return (
      <ChatBubble
        message={message}
        isOwn={isOwn}
        locked={locked}
        demandCard={isFirst && !!conversation?.buyer_request_image}
        demandImage={conversation?.buyer_request_image}
        demandTitle={conversation?.buyer_request_title}
      />
    )
  }

  return (
    <ScreenContainer padded={false} edges={['top', 'left', 'right', 'bottom']}>
      <Stack.Screen options={{ title: otherName, headerShown: false }} />

      <View style={styles.chatHeader}>
        <Pressable
          onPress={() => (canGoBack ? router.back() : router.replace('/chat'))}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="Go back"
          style={({ pressed }) => [styles.headerBack, pressed && styles.headerBackPressed]}
        >
          <Feather name="arrow-left" size={22} color={colors.secondary} />
        </Pressable>
        <View style={styles.avatarWrap}>
          <Avatar name={otherName} uri={other.avatar} size={44} />
          {conversation ? (
            <PresenceDot online={other.online} size={12} style={styles.headerDot} />
          ) : null}
        </View>
        <View style={styles.headerInfo}>
          <Text style={styles.headerName} numberOfLines={1} accessibilityRole="header">{otherName}</Text>
          {conversation ? (
            <View style={styles.headerSub}>
              <PresenceLabel online={other.online} lastSeenAt={other.last_seen_at} />
              <Text style={styles.headerDivider}>·</Text>
              <Text style={styles.headerMeta} numberOfLines={1}>
                {conversation.order
                  ? `Order #${conversation.order}`
                  : `Conversation #${conversation.id}`}
              </Text>
              <ChatStatusPill status={conversation.status} />
            </View>
          ) : null}
        </View>
      </View>

      {conversation?.status === 'active' ? (
        <CallPanel conversation={conversation} contactAccess={contactAccess} />
      ) : null}

      {loading ? (
        <LoadingView label="Loading conversation…" />
      ) : error ? (
        <ErrorView message={error} onRetry={() => load()} />
      ) : !conversation ? (
        <EmptyState
          icon="message-square"
          title="Conversation not found"
          description="This conversation does not exist."
        />
      ) : (
        <KeyboardAvoidingView
          style={styles.flex}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          {(conversation.status === 'pending' || conversation.status === 'rejected') && conversation.buyer_request_title ? (
            <View style={styles.demandBanner}>
              <View style={styles.demandImage}>
                {conversation.buyer_request_image && !demandImageFailed ? (
                  <Image
                    source={{ uri: conversation.buyer_request_image }}
                    style={styles.demandImageInner}
                    resizeMode="cover"
                    onError={() => setDemandImageFailed(true)}
                    accessibilityIgnoresInvertColors
                  />
                ) : (
                  <Feather name="inbox" size={20} color={colors.gray[400]} />
                )}
              </View>
              <View style={styles.demandCopy}>
                <Text style={styles.demandLabel}>Buyer request</Text>
                <Text style={styles.demandTitle} numberOfLines={1}>{conversation.buyer_request_title}</Text>
              </View>
            </View>
          ) : null}

          <FlatList
            ref={listRef}
            data={groupedMessages}
            keyExtractor={(item) => item.key}
            renderItem={renderMessage}
            style={styles.flex}
            contentContainerStyle={styles.listContent}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            ListHeaderComponent={hasOlderMessages ? (
              <Pressable
                onPress={loadOlderMessages}
                disabled={loadingOlderMessages}
                style={styles.historyButton}
                accessibilityRole="button"
                accessibilityState={{ disabled: loadingOlderMessages }}
              >
                <Text style={styles.historyButtonText}>
                  {loadingOlderMessages ? 'Loading earlier messages…' : 'Load earlier messages'}
                </Text>
              </Pressable>
            ) : null}
            ListEmptyComponent={(
              <EmptyState icon="message-square" title="No messages yet" description="Messages will appear here." />
            )}
            ListFooterComponent={other.typing ? (
              <View style={styles.typingWrap}>
                <TypingIndicator name={otherName} />
              </View>
            ) : null}
          />

          {historyError ? (
            <View style={styles.errorBar} accessibilityRole="alert">
              <Text style={styles.errorText}>{historyError}</Text>
              <Pressable
                onPress={() => setHistoryError(null)}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Dismiss history error"
              >
                <Feather name="x" size={14} color={colors.dangerDark} />
              </Pressable>
            </View>
          ) : null}

          {sendError ? (
            <View style={styles.errorBar} accessibilityRole="alert">
              <Text style={styles.errorText}>{sendError}</Text>
              <Pressable
                onPress={() => setSendError(null)}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Dismiss error"
              >
                <Feather name="x" size={14} color={colors.dangerDark} />
              </Pressable>
            </View>
          ) : null}

          {(contactAccess.accessExpired && canSend) || contactAccess.accessCheckError ? (
            <ChatContactAccessBanner
              accessExpired={contactAccess.accessExpired}
              error={contactAccess.accessCheckError}
              fee={contactAccess.fee}
              durationDays={contactAccess.durationDays}
              onRenew={contactAccess.renewAccess}
              renewing={contactAccess.renewing}
            />
          ) : null}

          {isRejectedBlocked ? (
            <View style={[styles.banner, styles.bannerWarning]}>
              <Text style={styles.bannerWarningText}>
                You have been blocked for 24h after 3 rejections — {formatRemaining(rejectionRemaining)}
              </Text>
            </View>
          ) : conversation.status === 'rejected' && conversation.viewer_role === 'seller' ? (
            <View style={styles.banner}>
              <Text style={styles.bannerText}>
                {remainingAttempts > 0
                  ? `Request rejected — ${remainingAttempts} of 3 attempts remaining.`
                  : 'You have used all 3 attempts for this request.'}
              </Text>
            </View>
          ) : canSend && !contactAccess.accessExpired ? (
            <View style={styles.composer}>
              {pendingAttachment ? (
                <View style={styles.pendingRow}>
                  <AttachmentPreview
                    attachment={pendingAttachment.preview}
                    pending
                    removable
                    onRemove={() => setPendingAttachment(null)}
                  />
                </View>
              ) : null}
              <View style={styles.inputRow}>
                <Pressable
                  onPress={() => {
                    if (sending) return
                    setSendError(null)
                    setAttachSheetOpen(true)
                  }}
                  disabled={sending}
                  style={[styles.attachBtn, sending && styles.sendBtnDisabled]}
                  accessibilityRole="button"
                  accessibilityLabel="Attach a file"
                  accessibilityState={{ disabled: sending }}
                >
                  <Feather name="paperclip" size={17} color={colors.gray[600]} />
                </Pressable>
                <TextInput
                  value={draft}
                  onChangeText={handleDraftChange}
                  placeholder="Type a message…"
                  placeholderTextColor={colors.gray[400]}
                  style={styles.input}
                  multiline
                  maxLength={1000}
                  accessibilityLabel="Message"
                />
                <Pressable
                  onPress={handleSend}
                  disabled={sending || (!draft.trim() && !pendingAttachment)}
                  style={[
                    styles.sendBtn,
                    (sending || (!draft.trim() && !pendingAttachment)) && styles.sendBtnDisabled,
                  ]}
                  accessibilityRole="button"
                  accessibilityLabel="Send message"
                  accessibilityState={{ disabled: sending || (!draft.trim() && !pendingAttachment) }}
                >
                  <Feather name="send" size={17} color={colors.white} />
                </Pressable>
              </View>
            </View>
          ) : isPendingBuyer ? (
            <View style={styles.lockCard}>
              <View style={styles.lockIcon}>
                <Feather name="message-circle" size={22} color={colors.primary} />
              </View>
              <Text style={styles.lockTitle}>Message request</Text>
              <Text style={styles.lockText}>
                A seller is interested in your request. Accept to read the message and reply.
              </Text>
              <View style={styles.lockActions}>
                <AppButton title="Accept" size="sm" onPress={handleAccept} />
                <AppButton title="Reject" size="sm" variant="outline" onPress={handleReject} />
              </View>
            </View>
          ) : conversation.status === 'pending' && conversation.viewer_role === 'seller' ? (
            <View style={styles.banner}>
              <Text style={styles.bannerText}>
                {hasSellerSent
                  ? 'Request sent — waiting for the buyer to accept.'
                  : 'Your request is being prepared.'}
              </Text>
            </View>
          ) : conversation.status === 'rejected' && conversation.viewer_role === 'buyer' ? (
            <View style={styles.banner}>
              <Text style={styles.bannerText}>You rejected this request.</Text>
            </View>
          ) : (
            <View style={styles.banner}>
              <Text style={styles.bannerText}>Conversation is not active.</Text>
            </View>
          )}
        </KeyboardAvoidingView>
      )}

      <FileSourceSheet
        visible={attachSheetOpen}
        title="Attach a file"
        sources={CHAT_ATTACHMENT_SOURCES}
        onSelect={handleAttachSource}
        onClose={() => setAttachSheetOpen(false)}
      />
    </ScreenContainer>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  chatHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 10,
    paddingHorizontal: spacing[2],
    backgroundColor: colors.white,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  headerBack: {
    width: 36,
    height: 40,
    marginLeft: -8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerBackPressed: {
    opacity: 0.6,
  },
  avatarWrap: {
    position: 'relative',
    flexShrink: 0,
  },
  headerDot: {
    position: 'absolute',
    right: 0,
    bottom: 1,
  },
  headerInfo: {
    flex: 1,
    minWidth: 0,
  },
  headerName: {
    fontFamily,
    fontSize: sizes.sm + 1,
    fontWeight: weights.extrabold,
    color: colors.secondary,
  },
  headerSub: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 2,
  },
  headerDivider: {
    fontFamily,
    fontSize: sizes.xs - 1,
    color: colors.gray[300],
  },
  headerMeta: {
    flexShrink: 1,
    fontFamily,
    fontSize: sizes.xs - 1,
    color: colors.gray[500],
  },
  demandBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 9,
    paddingHorizontal: spacing[2],
    backgroundColor: '#FFF8F4',
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  demandImage: {
    width: 40,
    height: 40,
    borderRadius: 10,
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
    letterSpacing: 0.5,
    textTransform: 'uppercase',
    color: colors.primary,
  },
  demandTitle: {
    fontFamily,
    fontSize: sizes.xs + 1,
    fontWeight: weights.bold,
    color: colors.secondary,
  },
  listContent: {
    flexGrow: 1,
    paddingTop: 12,
    paddingBottom: 8,
    paddingHorizontal: spacing[2],
  },
  historyButton: {
    alignSelf: 'center',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  historyButtonText: {
    color: colors.primary,
    fontSize: sizes.sm,
    fontWeight: weights.semibold,
    paddingHorizontal: 12,
  },
  dayDivider: {
    alignSelf: 'center',
    marginTop: 10,
    marginBottom: 8,
    paddingVertical: 3,
    paddingHorizontal: 10,
    borderRadius: radii.full,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
  },
  dayDividerText: {
    fontFamily,
    fontSize: sizes.xs - 2,
    fontWeight: weights.bold,
    letterSpacing: 0.2,
    color: colors.gray[500],
  },
  typingWrap: {
    paddingTop: 2,
  },
  errorBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingVertical: 8,
    paddingHorizontal: spacing[2],
    borderTopWidth: 1,
    borderTopColor: '#FECACA',
    backgroundColor: colors.dangerBg,
  },
  errorText: {
    flex: 1,
    fontFamily,
    fontSize: sizes.xs,
    color: colors.dangerDark,
  },
  banner: {
    paddingVertical: 12,
    paddingHorizontal: spacing[2],
    borderTopWidth: 1,
    borderTopColor: colors.border,
    backgroundColor: colors.gray[50],
  },
  bannerText: {
    fontFamily,
    fontSize: sizes.xs + 0.5,
    color: colors.gray[600],
  },
  bannerWarning: {
    backgroundColor: colors.dangerBg,
    borderTopColor: colors.danger,
  },
  bannerWarningText: {
    fontFamily,
    fontSize: sizes.xs + 0.5,
    color: colors.dangerDark,
    fontWeight: weights.semibold,
  },
  composer: {
    gap: 8,
    paddingTop: 8,
    paddingBottom: 10,
    paddingHorizontal: 10,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    backgroundColor: colors.white,
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 7,
  },
  attachBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.gray[50],
  },
  pendingRow: {
    paddingLeft: 1,
  },
  input: {
    flex: 1,
    minHeight: 40,
    maxHeight: 120,
    paddingHorizontal: 15,
    paddingVertical: 10,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.gray[50],
    fontFamily,
    fontSize: sizes.sm,
    color: colors.secondary,
  },
  sendBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: colors.primary,
    shadowOpacity: 0.3,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 3 },
    elevation: 3,
  },
  sendBtnDisabled: {
    opacity: 0.45,
  },
  lockCard: {
    margin: 10,
    padding: 18,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
    alignItems: 'center',
    shadowColor: '#0F172A',
    shadowOpacity: 0.16,
    shadowRadius: 40,
    shadowOffset: { width: 0, height: 16 },
    elevation: 6,
  },
  lockIcon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 6,
  },
  lockTitle: {
    fontFamily,
    fontSize: sizes.sm + 1,
    fontWeight: weights.bold,
    color: colors.secondary,
  },
  lockText: {
    marginTop: 4,
    marginBottom: 12,
    fontFamily,
    fontSize: sizes.xs + 0.5,
    lineHeight: 18,
    textAlign: 'center',
    color: colors.gray[600],
  },
  lockActions: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: spacing[1],
  },
})
