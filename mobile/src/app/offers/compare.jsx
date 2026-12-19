import { Feather } from '@expo/vector-icons'
import { router, useLocalSearchParams } from 'expo-router'
import { useCallback, useEffect, useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'

import DemoNotice from '../../components/common/DemoNotice'
import EmptyState from '../../components/feedback/EmptyState'
import ErrorView from '../../components/feedback/ErrorView'
import LoadingView from '../../components/feedback/LoadingView'
import OfferCard from '../../components/marketplace/OfferCard'
import StatusBadge from '../../components/common/StatusBadge'
import ScreenContainer from '../../components/layout/ScreenContainer'
import { useSession } from '../../context/SessionContext'
import { fetchOffersForRequest, fetchRequestById } from '../../services/api/handlers'
import { colors, radii, spacing, typography } from '../../theme'
import { formatCurrency } from '../../utils/format'

const { fontFamily, weights } = typography

// Statuses that represent an offer still in play for comparison.
const COMPARABLE = ['pending', 'accepted']

/**
 * Compare Offers — stacks the offers received on a buyer request so the owner
 * can compare price, delivery and terms on a small screen. All values are the
 * same fields shown on the request detail card, with two HONESTLY derived
 * highlights (lowest price / fastest delivery) computed from the offers
 * themselves. No ratings, trust scores, or other metrics are invented.
 * Accepting an offer happens on the offer detail screen.
 */
export default function CompareOffersScreen() {
  const { buyer_request: buyerRequestId } = useLocalSearchParams()
  const { user } = useSession()

  const [request, setRequest] = useState(null)
  const [offers, setOffers] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [notAllowed, setNotAllowed] = useState(false)

  const load = useCallback(() => {
    setLoading(true)
    setError(false)
    setNotAllowed(false)
    fetchRequestById(buyerRequestId)
      .then((data) => {
        if (String(data.buyer_id) !== String(user?.id)) {
          setNotAllowed(true)
          return null
        }
        setRequest(data)
        return fetchOffersForRequest(data.id)
      })
      .then((list) => {
        if (list) setOffers(list)
      })
      .catch(() => setError(true))
      .finally(() => setLoading(false))
  }, [buyerRequestId, user?.id])

  useEffect(() => { load() }, [load])

  if (loading) {
    return (
      <ScreenContainer>
        <LoadingView label="Loading offers…" />
      </ScreenContainer>
    )
  }

  if (error) {
    return (
      <ScreenContainer>
        <ErrorView message="We couldn’t load the offers for this request." onRetry={load} />
      </ScreenContainer>
    )
  }

  if (notAllowed || !request) {
    return (
      <ScreenContainer>
        <EmptyState
          icon="lock"
          title="Not available"
          description="You can only compare offers on your own requests."
        />
      </ScreenContainer>
    )
  }

  const active = offers
    .filter((o) => COMPARABLE.includes(o.status))
    .sort((a, b) => Number(a.offered_price) - Number(b.offered_price))

  if (active.length < 2) {
    return (
      <ScreenContainer scroll>
        <DemoNotice style={styles.notice} text="Offers on this request are shown on the request page." />
        <EmptyState
          icon="columns"
          title="Not enough offers to compare"
          description="At least two offers are needed for a comparison."
          actionLabel="Back to Request"
          onAction={() => router.replace(`/buyer-requests/${request.id}`)}
        />
      </ScreenContainer>
    )
  }

  // Derived highlights — parsed for ordering only, never authoritative money.
  const lowest = active.reduce((min, o) => (Number(o.offered_price) < Number(min.offered_price) ? o : min), active[0])
  const fastest = active.reduce((min, o) => (o.delivery_days < min.delivery_days ? o : min), active[0])

  return (
    <ScreenContainer scroll>
      <Text style={styles.title} numberOfLines={2}>{request.title}</Text>
      <Text style={styles.subtitle}>{active.length} offers to compare</Text>

      <DemoNotice
        style={styles.notice}
        text="Comparison uses the offers received on this request. Amounts are the sellers' submitted prices."
      />

      <View style={styles.highlightCard}>
        <Text style={styles.highlightHeading}>At a glance</Text>
        <View style={styles.highlightRow}>
          <Feather name="trending-down" size={15} color={colors.successAlt} />
          <Text style={styles.highlightLabel}>Lowest price</Text>
          <Text style={styles.highlightValue}>{formatCurrency(lowest.offered_price, { decimals: 2 })}</Text>
        </View>
        <Text style={styles.highlightSeller}>{lowest.seller_name}</Text>
        <View style={[styles.highlightRow, styles.highlightRowSpaced]}>
          <Feather name="zap" size={15} color={colors.info} />
          <Text style={styles.highlightLabel}>Fastest delivery</Text>
          <Text style={styles.highlightValue}>{fastest.delivery_days} {fastest.delivery_days === 1 ? 'day' : 'days'}</Text>
        </View>
        <Text style={styles.highlightSeller}>{fastest.seller_name}</Text>
      </View>

      {active.map((offer) => (
        <View key={String(offer.id)} style={styles.cardWrap}>
          {offer.id === lowest.id || offer.id === fastest.id ? (
            <View style={styles.tagRow}>
              {offer.id === lowest.id ? (
                <StatusBadge label="Lowest price" bg={colors.successAltBg} color={colors.successAlt} size="sm" />
              ) : null}
              {offer.id === fastest.id ? (
                <StatusBadge label="Fastest delivery" bg={colors.infoBg} color={colors.info} size="sm" />
              ) : null}
            </View>
          ) : null}
          <OfferCard
            offer={offer}
            selected={offer.status === 'accepted'}
            onPress={() => router.push(`/offers/${offer.id}`)}
          />
        </View>
      ))}
    </ScreenContainer>
  )
}

const styles = StyleSheet.create({
  title: {
    fontFamily,
    fontSize: typography.sizes.lg,
    fontWeight: weights.bold,
    color: colors.secondary,
    lineHeight: 27,
  },
  subtitle: {
    fontFamily,
    fontSize: 13,
    color: colors.gray[500],
    marginTop: 2,
    marginBottom: spacing[2],
  },
  notice: {
    marginBottom: spacing[2],
  },
  highlightCard: {
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.lg,
    padding: spacing[2],
    marginBottom: spacing[2],
  },
  highlightHeading: {
    fontFamily,
    fontSize: 11,
    fontWeight: weights.bold,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: colors.gray[400],
    marginBottom: 6,
  },
  highlightRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  highlightRowSpaced: {
    marginTop: spacing[1],
  },
  highlightLabel: {
    flex: 1,
    fontFamily,
    fontSize: 13.5,
    fontWeight: weights.semibold,
    color: colors.gray[700],
  },
  highlightValue: {
    fontFamily,
    fontSize: 14,
    fontWeight: weights.bold,
    color: colors.secondary,
  },
  highlightSeller: {
    fontFamily,
    fontSize: 12,
    color: colors.gray[500],
    marginLeft: 23,
    marginTop: 1,
  },
  cardWrap: {
    marginBottom: spacing[2],
  },
  tagRow: {
    flexDirection: 'row',
    gap: 6,
    marginBottom: 6,
  },
})
