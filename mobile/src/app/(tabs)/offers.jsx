import { router, useFocusEffect } from 'expo-router'
import { useCallback, useState } from 'react'
import { FlatList, StyleSheet, Text, View } from 'react-native'

import ConfirmDialog from '../../components/common/ConfirmDialog'
import DemoNotice from '../../components/common/DemoNotice'
import EmptyState from '../../components/feedback/EmptyState'
import ErrorView from '../../components/feedback/ErrorView'
import SubmittedOfferCardSkeleton from '../../components/feedback/SubmittedOfferCardSkeleton'
import SubmittedOfferCard from '../../components/marketplace/SubmittedOfferCard'
import ScreenContainer from '../../components/layout/ScreenContainer'
import { useSession } from '../../context/SessionContext'
import { fetchMyOffers, withdrawOffer } from '../../services/api/handlers'
import { colors, spacing, typography } from '../../theme'

const { fontFamily } = typography

function displayName(user) {
  return user?.name || user?.email || 'your account'
}

/**
 * My Offers — the seller's submitted offers, mirroring the website's Offers
 * index page. Lists the signed-in seller's offers across every status with
 * accurate badges, View Listing navigation, and pending-only Withdraw.
 */
export default function MyOffersScreen() {
  const { user, isSeller } = useSession()
  const [offers, setOffers] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [withdrawTarget, setWithdrawTarget] = useState(null)
  const [withdrawing, setWithdrawing] = useState(false)
  const [actionError, setActionError] = useState(null)

  const load = useCallback(() => {
    setLoading(true)
    setError(false)
    fetchMyOffers()
      .then(setOffers)
      .catch(() => setError(true))
      .finally(() => setLoading(false))
  }, [])

  useFocusEffect(
    useCallback(() => {
      load()
    }, [load])
  )

  const handleWithdraw = useCallback(async () => {
    if (!withdrawTarget) return
    setWithdrawing(true)
    setActionError(null)
    try {
      await withdrawOffer(withdrawTarget)
      setOffers((prev) =>
        prev.map((o) => (o.id === withdrawTarget ? { ...o, status: 'withdrawn' } : o))
      )
      setWithdrawTarget(null)
    } catch (err) {
      setActionError(err?.message ?? 'Failed to withdraw the offer.')
    } finally {
      setWithdrawing(false)
    }
  }, [withdrawTarget])

  const openOffer = useCallback((id) => {
    router.push(`/offers/${id}`)
  }, [])

  const openListing = useCallback((requestId) => {
    router.push(`/buyer-requests/${requestId}`)
  }, [])

  const header = (
    <View style={styles.header}>
      <Text style={styles.heading}>Track your submitted offers and their current status.</Text>
      <DemoNotice
        style={styles.demoNotice}
        text={`You are viewing ${displayName(user)}’s live offers.`}
      />
    </View>
  )

  return (
    <ScreenContainer edges={['left', 'right']}>
      <FlatList
        data={offers}
        keyExtractor={(item) => String(item.id)}
        renderItem={({ item, index }) => (
          <SubmittedOfferCard
            offer={item}
            index={index}
            onPress={() => openOffer(item.id)}
            onViewListing={openListing}
            onWithdraw={() => setWithdrawTarget(item.id)}
            withdrawing={withdrawing && withdrawTarget === item.id}
          />
        )}
        ListHeaderComponent={header}
        ListEmptyComponent={
          loading ? (
            <SubmittedOfferCardSkeleton count={3} />
          ) : error ? (
            <ErrorView message="We couldn’t load your offers right now." onRetry={load} />
          ) : (
            <EmptyState
              icon="zap"
              title="No offers yet"
              description={isSeller
                ? 'Browse open buyer demands and submit your first offer.'
                : 'Explore public buyer demands and discover what is available.'}
              actionLabel={isSeller ? 'Browse Demands' : 'Explore'}
              onAction={() => router.push(isSeller ? '/browse' : '/explore')}
            />
          )
        }
        contentContainerStyle={styles.listContent}
        style={styles.list}
        showsVerticalScrollIndicator={false}
      />

      <ConfirmDialog
        visible={Boolean(withdrawTarget)}
        title="Withdraw Offer"
        message="Withdraw this offer? It frees your active slot but still uses one of your three total attempts on this demand."
        confirmLabel="Withdraw"
        variant="danger"
        loading={withdrawing}
        error={actionError}
        onConfirm={handleWithdraw}
        onCancel={() => { setWithdrawTarget(null); setActionError(null) }}
      />
    </ScreenContainer>
  )
}

const styles = StyleSheet.create({
  list: {
    flex: 1,
  },
  listContent: {
    paddingBottom: spacing[4],
  },
  header: {
    marginBottom: spacing[1],
  },
  heading: {
    fontFamily,
    fontSize: 13.5,
    color: colors.gray[600],
    marginTop: spacing[1],
  },
  demoNotice: {
    marginTop: spacing[1],
  },
})