import { Feather } from '@expo/vector-icons'
import { router, Stack, useFocusEffect } from 'expo-router'
import { useCallback, useState } from 'react'
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native'

import EmptyState from '../../components/feedback/EmptyState'
import ErrorView from '../../components/feedback/ErrorView'
import LoadingView from '../../components/feedback/LoadingView'
import ScreenContainer from '../../components/layout/ScreenContainer'
import { fetchCallHistory } from '../../services/api/callHandlers'
import { colors, radii, spacing, typography } from '../../theme'

const { fontFamily, sizes, weights } = typography

function durationLabel(seconds) {
  const total = Math.max(0, Number(seconds) || 0)
  const minutes = Math.floor(total / 60)
  const remainder = total % 60
  return minutes ? `${minutes}m ${remainder}s` : `${remainder}s`
}

function CallHistoryItem({ call }) {
  const mode = call.mode === 'video' ? 'Video' : 'Voice'
  const status = String(call.status || 'unknown').replace(/_/g, ' ')
  const initiator = call.initiator_name || 'Unknown caller'
  const recipient = call.recipient_name || 'Unknown recipient'
  const initiatorRole = call.initiator_role ? ` (${call.initiator_role})` : ''
  const recipientRole = call.recipient_role ? ` (${call.recipient_role})` : ''
  const timestamp = call.created_at
    ? new Date(call.created_at).toLocaleString()
    : 'Time unavailable'

  return (
    <Pressable
      onPress={() => router.push(`/chat/${call.conversation_id}`)}
      accessibilityRole="button"
      accessibilityLabel={`${mode} call from ${initiator}${initiatorRole} to ${recipient}${recipientRole}, ${status}`}
      style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
    >
      <View style={styles.icon}>
        <Feather name={call.mode === 'video' ? 'video' : 'phone'} size={18} color={colors.primary} />
      </View>
      <View style={styles.copy}>
        <Text style={styles.rowTitle}>{initiator}{initiatorRole} → {recipient}{recipientRole}</Text>
        <Text style={styles.meta}>{mode} call · {status}</Text>
        <Text style={styles.meta}>Conversation #{call.conversation_id} · {timestamp}</Text>
        <Text style={styles.meta}>Duration: {durationLabel(call.duration_seconds)}</Text>
        {call.buyer_request_title ? (
          <Text style={styles.demand} numberOfLines={1}>
            Buyer request: {call.buyer_request_title}
          </Text>
        ) : null}
      </View>
      <Feather name="chevron-right" size={18} color={colors.gray[400]} />
    </Pressable>
  )
}

export default function CallHistoryScreen() {
  const [calls, setCalls] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      setCalls(await fetchCallHistory())
    } catch (loadError) {
      setError(loadError.message || 'Could not load call history.')
    } finally {
      setLoading(false)
    }
  }, [])

  useFocusEffect(
    useCallback(() => {
      load()
    }, [load]),
  )

  return (
    <ScreenContainer>
      <Stack.Screen options={{ title: 'Call history' }} />
      {loading ? (
        <LoadingView label="Loading call history…" />
      ) : error ? (
        <ErrorView message={error} onRetry={load} />
      ) : calls.length === 0 ? (
        <EmptyState
          icon="phone"
          title="No calls yet"
          description="Calls made in your conversations will appear here."
        />
      ) : (
        <FlatList
          data={calls}
          keyExtractor={(item) => String(item.id)}
          renderItem={({ item }) => <CallHistoryItem call={item} />}
          contentContainerStyle={styles.list}
          ItemSeparatorComponent={() => <View style={styles.separator} />}
        />
      )}
    </ScreenContainer>
  )
}

const styles = StyleSheet.create({
  list: { paddingVertical: spacing[2] },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[2],
    padding: spacing[2],
    borderRadius: radii.md,
    backgroundColor: colors.white,
  },
  rowPressed: { opacity: 0.7 },
  icon: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.full,
    backgroundColor: colors.primaryLight,
  },
  copy: { flex: 1, gap: 3 },
  rowTitle: {
    fontFamily,
    fontSize: sizes.sm,
    fontWeight: weights.bold,
    color: colors.secondary,
    textTransform: 'capitalize',
  },
  meta: {
    fontFamily,
    fontSize: sizes.xs - 1,
    color: colors.gray[600],
  },
  demand: {
    fontFamily,
    fontSize: sizes.xs - 1,
    fontWeight: weights.semibold,
    color: colors.primary,
  },
  separator: { height: spacing[1] },
})
