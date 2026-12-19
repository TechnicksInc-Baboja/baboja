import { Feather } from '@expo/vector-icons'
import { router, useFocusEffect } from 'expo-router'
import { useCallback, useMemo, useRef, useState } from 'react'
import { FlatList, StyleSheet, Text, View } from 'react-native'

import {
  ChatConversationRow,
  ChatContactAccessBanner,
  ChatSearch,
  DemoNotice,
  EmptyState,
  ErrorView,
  LoadingView,
  ScreenContainer,
} from '../../components'
import useChatContactAccess from '../../hooks/useChatContactAccess'
import { fetchChatConversations } from '../../services/api/chatHandlers'
import { colors, spacing, typography } from '../../theme'

const { fontFamily, sizes, weights } = typography
const PRESENCE_REFRESH_MS = 15000

export default function ChatListScreen() {
  const contactAccess = useChatContactAccess()
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [conversations, setConversations] = useState([])
  const [search, setSearch] = useState('')
  const mountedRef = useRef(true)

  const load = useCallback(async ({ silent = false } = {}) => {
    if (!silent) {
      setLoading(true)
      setError(null)
    }
    try {
      const data = await fetchChatConversations()
      if (mountedRef.current) setConversations(data)
    } catch (e) {
      if (mountedRef.current && !silent) {
        setError(e.message || 'Could not load conversations.')
      }
    } finally {
      if (mountedRef.current && !silent) setLoading(false)
    }
  }, [])

  useFocusEffect(
    useCallback(() => {
      mountedRef.current = true
      load()
      const interval = setInterval(() => load({ silent: true }), PRESENCE_REFRESH_MS)
      return () => {
        mountedRef.current = false
        clearInterval(interval)
      }
    }, [load])
  )

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase()
    if (!query) return conversations
    return conversations.filter((conversation) => (
      conversation.other?.name?.toLowerCase().includes(query)
      || String(conversation.buyer_request_title || '').toLowerCase().includes(query)
      || String(conversation.last_message?.content || '').toLowerCase().includes(query)
    ))
  }, [conversations, search])

  const unreadTotal = conversations.reduce((total, conversation) => total + (conversation.unread_count || 0), 0)

  return (
    <ScreenContainer padded={false} edges={['top', 'left', 'right']}>
      <View style={styles.header}>
        <View style={styles.titleRow}>
          <View style={styles.titleCopy}>
            <View style={styles.titleLine}>
              <Feather name="message-circle" size={20} color={colors.primary} />
              <Text style={styles.title} accessibilityRole="header">Chat</Text>
            </View>
            <Text style={styles.subtitle}>Buyer and seller conversations</Text>
          </View>
          {unreadTotal > 0 ? (
            <View style={styles.totalBadge} accessibilityLabel={`${unreadTotal} unread messages`}>
              <Text style={styles.totalBadgeText}>{unreadTotal > 99 ? '99+' : unreadTotal}</Text>
            </View>
          ) : null}
        </View>
        <DemoNotice text="Conversations and unread counts come from your live account. Open a conversation to send messages or attachments." />
        {contactAccess.accessExpired || contactAccess.accessCheckError ? (
          <ChatContactAccessBanner
            accessExpired={contactAccess.accessExpired}
            error={contactAccess.accessCheckError}
            fee={contactAccess.fee}
            durationDays={contactAccess.durationDays}
            onRenew={contactAccess.renewAccess}
            renewing={contactAccess.renewing}
          />
        ) : null}
        <ChatSearch
          value={search}
          onChangeText={setSearch}
          onClear={() => setSearch('')}
          placeholder="Search people, requests or messages"
        />
      </View>

      {loading ? (
        <LoadingView label="Loading conversations…" />
      ) : error ? (
        <ErrorView message={error} onRetry={() => load()} />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={search ? 'search' : 'message-square'}
          title={search ? 'No matches' : 'No conversations yet'}
          description={search
            ? 'Try a different name, request or message.'
            : 'Chats appear here after a seller contacts a buyer about a request.'}
        />
      ) : (
        <FlatList
          data={filtered}
          keyExtractor={(item) => String(item.id)}
          renderItem={({ item }) => (
            <ChatConversationRow
              conversation={item}
              onPress={() => router.push(`/chat/${item.id}`)}
            />
          )}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        />
      )}
    </ScreenContainer>
  )
}

const styles = StyleSheet.create({
  header: {
    gap: 14,
    paddingHorizontal: spacing[2],
    paddingTop: 14,
    paddingBottom: 12,
    backgroundColor: colors.white,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 10,
  },
  titleCopy: {
    flex: 1,
    minWidth: 0,
  },
  titleLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  title: {
    fontFamily,
    fontSize: sizes.lg,
    fontWeight: weights.extrabold,
    color: colors.secondary,
  },
  subtitle: {
    marginTop: 2,
    marginLeft: 28,
    fontFamily,
    fontSize: sizes.xs,
    color: colors.gray[500],
  },
  totalBadge: {
    minWidth: 24,
    height: 24,
    paddingHorizontal: 7,
    borderRadius: 12,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  totalBadgeText: {
    fontFamily,
    fontSize: sizes.xs - 1,
    fontWeight: weights.extrabold,
    color: colors.white,
  },
  listContent: {
    paddingBottom: spacing[4],
  },
})
