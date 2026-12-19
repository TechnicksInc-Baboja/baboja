import { router, useFocusEffect } from 'expo-router'
import { useCallback, useState } from 'react'
import { FlatList, StyleSheet, Text, View } from 'react-native'

import EmptyState from '../../components/feedback/EmptyState'
import ErrorView from '../../components/feedback/ErrorView'
import LoadingView from '../../components/feedback/LoadingView'
import OrderCard from '../../components/marketplace/OrderCard'
import ScreenContainer from '../../components/layout/ScreenContainer'
import { useSession } from '../../context/SessionContext'
import { fetchOrders } from '../../services/api/handlers'
import { colors, spacing, typography } from '../../theme'

const { fontFamily, sizes, weights } = typography

export default function OrdersScreen() {
  const { isSeller } = useSession()
  const [orders, setOrders] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)

  const load = useCallback(() => {
    setLoading(true)
    setError(false)
    fetchOrders({ role: isSeller ? 'seller' : 'buyer' })
      .then(setOrders)
      .catch(() => setError(true))
      .finally(() => setLoading(false))
  }, [isSeller])

  useFocusEffect(
    useCallback(() => {
      load()
    }, [load])
  )

  const openDetail = useCallback((id) => {
    router.push(`/orders/${id}`)
  }, [])

  return (
    <ScreenContainer edges={['left', 'right']}>
      <FlatList
        data={orders}
        keyExtractor={(item) => String(item.id)}
        renderItem={({ item }) => <OrderCard order={item} onPress={() => openDetail(item.id)} />}
        contentContainerStyle={styles.listContent}
        ListHeaderComponent={
          <View style={styles.header}>
            <Text style={styles.title}>{isSeller ? 'Your Orders' : 'My Orders'}</Text>
            <Text style={styles.subtitle}>
              {isSeller
                ? 'Open an order to verify escrow, start processing, mark it shipped and confirm payment.'
                : 'Open an order to verify and fund escrow, confirm delivery and release payment.'}
            </Text>
          </View>
        }
        ListEmptyComponent={
          loading ? (
            <LoadingView label="Loading orders…" />
          ) : error ? (
            <ErrorView message="We couldn’t load your orders right now." onRetry={load} />
          ) : (
            <EmptyState
              icon="package"
              title="No orders yet"
              description="Once you accept an offer or an offer on your request becomes an order, it will appear here."
            />
          )
        }
        showsVerticalScrollIndicator={false}
      />
    </ScreenContainer>
  )
}

const styles = StyleSheet.create({
  header: {
    marginBottom: spacing[2],
    gap: spacing[1],
  },
  title: {
    fontFamily,
    fontSize: sizes.lg,
    fontWeight: weights.bold,
    color: colors.secondary,
  },
  subtitle: {
    fontFamily,
    fontSize: 13,
    lineHeight: 19,
    color: colors.gray[600],
  },
  listContent: {
    gap: spacing[2],
    paddingBottom: spacing[4],
  },
})
