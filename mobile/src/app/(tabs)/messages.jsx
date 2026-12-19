import { router, useFocusEffect } from 'expo-router'
import { useCallback, useState } from 'react'
import { FlatList, StyleSheet, Text, View } from 'react-native'

import DemoNotice from '../../components/common/DemoNotice'
import EmptyState from '../../components/feedback/EmptyState'
import ErrorView from '../../components/feedback/ErrorView'
import LoadingView from '../../components/feedback/LoadingView'
import ConversationListItem from '../../components/messaging/ConversationListItem'
import ScreenContainer from '../../components/layout/ScreenContainer'
import ChatContactAccessBanner from '../../components/chat/ChatContactAccessBanner'
import useChatContactAccess from '../../hooks/useChatContactAccess'
import { fetchConversations } from '../../services/api/chatHandlers'
import { colors, spacing, typography } from '../../theme'
import { useSession } from '../../context/SessionContext'

const { fontFamily, sizes, weights } = typography

export default function MessagesScreen() {
  const { role } = useSession()
  const contactAccess = useChatContactAccess({ audience: role })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [conversations, setConversations] = useState([])

  const load = useCallback(() => {
    setLoading(true)
    setError(null)
    fetchConversations({ role })
      .then((data) => {
        setConversations(data)
      })
      .catch((e) => {
        setError(e.message || 'Failed to load conversations')
      })
      .finally(() => setLoading(false))
  }, [role])

  useFocusEffect(
    useCallback(() => {
      load()
    }, [load])
  )

  const totalUnread = conversations.reduce((s, c) => s + (c.unread_count || 0), 0)

  return (
    <ScreenContainer>
      <View style={styles.header}>
        <Text style={styles.title}>Conversations</Text>
        <Text style={styles.subtitle}>Your conversations with buyers and sellers.</Text>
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
        {totalUnread > 0 && (
          <Text style={styles.unread}>{totalUnread} unread</Text>
        )}
      </View>

      {loading ? (
        <LoadingView label="Loading conversations..." />
      ) : error ? (
        <ErrorView message={error} onRetry={load} />
      ) : conversations.length === 0 ? (
        <EmptyState
          icon="message-square"
          title="No conversations yet"
          description="Conversations will appear here once started."
        />
      ) : (
        <FlatList
          data={conversations}
          keyExtractor={(item) => String(item.id)}
          renderItem={({ item }) => (
            <View style={styles.itemWrap}>
              <ConversationListItem
                conversation={item}
                onPress={() => router.push(`/messages/${item.id}`)}
              />
            </View>
          )}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
        />
      )}
    </ScreenContainer>
  )
}

const styles = StyleSheet.create({
  header: {
    gap: 6,
    marginBottom: spacing[2],
  },
  title: {
    fontFamily,
    fontSize: sizes.xl,
    fontWeight: weights.bold,
    color: colors.secondary,
  },
  subtitle: {
    fontFamily,
    fontSize: sizes.sm,
    color: colors.gray[600],
  },
  unread: {
    fontFamily,
    fontSize: sizes.sm,
    color: colors.primary,
    fontWeight: weights.semibold,
  },
  listContent: {
    gap: spacing[1],
    paddingBottom: spacing[4],
  },
  itemWrap: {
    marginBottom: spacing[1],
  },
})
