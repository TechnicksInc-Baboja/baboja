import { router } from 'expo-router'
import { useEffect, useState } from 'react'
import { FlatList, StyleSheet, Text, View } from 'react-native'

import AppButton from '../components/forms/AppButton'
import DisputeCard from '../components/marketplace/DisputeCard'
import EmptyState from '../components/feedback/EmptyState'
import ErrorView from '../components/feedback/ErrorView'
import LoadingView from '../components/feedback/LoadingView'
import ScreenContainer from '../components/layout/ScreenContainer'
import { fetchDisputes } from '../services/api/handlers'
import { colors, spacing, typography } from '../theme'

const { fontFamily, sizes } = typography

export default function DisputesScreen() {
  const [items, setItems] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)

  const load = async () => {
    setLoading(true)
    setError(null)
    try {
      const d = await fetchDisputes()
      setItems(d)
    } catch (e) {
      setError(e.message || 'Failed to load disputes')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
  }, [])

  if (loading) return <LoadingView />
  if (error) return <ErrorView message={String(error)} onRetry={load} />

  const openNew = () => router.push('/disputes/new')

  return (
    <ScreenContainer edges={['left', 'right']}>
      <View style={styles.header}>
        <Text style={styles.intro}>
          Disputes on your orders, live from your account. Open one while the
          order’s escrow is still held, then add photos or documents as evidence.
        </Text>
        <AppButton title="Raise a dispute" icon="plus" size="sm" onPress={openNew} />
      </View>

      {items.length === 0 ? (
        <EmptyState
          icon="alert-triangle"
          title="No disputes"
          description="Disputes you raise, or that are raised on your orders, will appear here."
          actionLabel="Raise a dispute"
          onAction={openNew}
        />
      ) : (
        <FlatList
          data={items}
          keyExtractor={(x) => String(x.id)}
          contentContainerStyle={styles.list}
          renderItem={({ item }) => (
            <DisputeCard dispute={item} onPress={() => router.push(`/disputes/${item.id}`)} />
          )}
          showsVerticalScrollIndicator={false}
        />
      )}
    </ScreenContainer>
  )
}

const styles = StyleSheet.create({
  header: {
    gap: spacing[1],
    marginBottom: spacing[2],
  },
  intro: {
    fontFamily,
    fontSize: sizes.xs + 0.5,
    lineHeight: 18,
    color: colors.gray[600],
  },
  list: {
    paddingBottom: spacing[4],
  },
})
