import { Feather } from '@expo/vector-icons'
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router'
import { useCallback, useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'

import Card from '../../components/common/Card'
import EmptyState from '../../components/feedback/EmptyState'
import ErrorView from '../../components/feedback/ErrorView'
import LoadingView from '../../components/feedback/LoadingView'
import AppButton from '../../components/forms/AppButton'
import AppTextInput from '../../components/forms/AppTextInput'
import FormError from '../../components/forms/FormError'
import FormField from '../../components/forms/FormField'
import ScreenContainer from '../../components/layout/ScreenContainer'
import { fetchOrderDetail, submitOrderReview } from '../../services/api/handlers'
import { colors, radii, spacing, typography } from '../../theme'
import { canReviewOrder, hasReviewedOrder } from '../../utils/orders'

const { fontFamily, sizes, weights } = typography

// Same criteria the website's ReviewForm collects. Every rating is required by
// the API; the title is required and the comment is optional.
const RATING_FIELDS = [
  { key: 'rating', label: 'Overall rating' },
  { key: 'honesty_rating', label: 'Honesty' },
  { key: 'transparency_rating', label: 'Transparency' },
  { key: 'communication_rating', label: 'Communication' },
  { key: 'delivery_rating', label: 'Delivery' },
  { key: 'value_rating', label: 'Value' },
]

const RATING_LABELS = ['Poor', 'Fair', 'Good', 'Very good', 'Excellent']

const EMPTY_RATINGS = RATING_FIELDS.reduce(
  (acc, field) => ({ ...acc, [field.key]: 0 }),
  {}
)

function StarPicker({ label, value, onChange }) {
  return (
    <FormField label={label} required>
      <View style={styles.starRow}>
        {[1, 2, 3, 4, 5].map((rating) => {
          const active = rating <= value
          return (
            <Pressable
              key={rating}
              onPress={() => onChange(rating)}
              accessibilityRole="button"
              accessibilityLabel={`${label}: ${rating} star${rating === 1 ? '' : 's'}`}
              accessibilityState={{ selected: active }}
              hitSlop={6}
              style={styles.starButton}
            >
              <Feather
                name="star"
                size={28}
                color={active ? colors.amber : colors.gray[300]}
              />
            </Pressable>
          )
        })}
        {value ? (
          <Text style={styles.ratingLabel}>{RATING_LABELS[value - 1]}</Text>
        ) : null}
      </View>
    </FormField>
  )
}

export default function OrderReviewScreen() {
  const params = useLocalSearchParams()
  const orderId = params.orderId
  const targetParam = params.target

  const [order, setOrder] = useState(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(null)
  const [ratings, setRatings] = useState(EMPTY_RATINGS)
  const [title, setTitle] = useState('')
  const [comment, setComment] = useState('')
  const [fieldErrors, setFieldErrors] = useState({})
  const [submitError, setSubmitError] = useState(null)
  const [submitting, setSubmitting] = useState(false)
  const [submitted, setSubmitted] = useState(false)

  const load = useCallback(() => {
    if (!orderId) {
      setLoading(false)
      setLoadError('This review is missing its order.')
      return
    }
    setLoading(true)
    setLoadError(null)
    fetchOrderDetail(orderId)
      .then(setOrder)
      .catch((error) => setLoadError(error.message || 'Failed to load the order'))
      .finally(() => setLoading(false))
  }, [orderId])

  useFocusEffect(
    useCallback(() => {
      load()
    }, [load])
  )

  if (loading) return <LoadingView label="Loading order…" />
  if (loadError) return <ErrorView message={loadError} onRetry={load} />

  if (!order) {
    return (
      <ScreenContainer>
        <EmptyState icon="package" title="Order not found" description="This order may not exist or you don't have access." />
      </ScreenContainer>
    )
  }

  const target =
    targetParam === 'buyer' || targetParam === 'seller'
      ? targetParam
      : order.viewer_role === 'seller'
        ? 'buyer'
        : 'seller'
  const counterparty = target === 'buyer' ? order.buyer : order.seller
  const counterpartyName = counterparty?.name || (target === 'buyer' ? 'Buyer' : 'Seller')
  const demandName = order.buyer_request_title || order.title || 'Buyer demand'
  const eligible = canReviewOrder(order, order.viewer_role)
  const alreadyReviewed = hasReviewedOrder(order, order.viewer_role)

  const setRating = (key, value) => {
    setRatings((current) => ({ ...current, [key]: value }))
  }

  const submit = async () => {
    const nextErrors = {}
    if (RATING_FIELDS.some((field) => !ratings[field.key])) {
      nextErrors.ratings = 'Rate every category before submitting.'
    }
    if (!title.trim()) nextErrors.title = 'Add a short review title.'
    setFieldErrors(nextErrors)
    setSubmitError(null)
    if (Object.keys(nextErrors).length > 0) return

    setSubmitting(true)
    try {
      await submitOrderReview({ order: order.id, target, ratings, title, comment })
      setSubmitted(true)
    } catch (error) {
      // The API re-checks ownership, the escrow state and duplicates. Show its
      // message instead of a generic failure.
      setSubmitError(error.message || 'Could not submit the review.')
      setFieldErrors(error.fieldErrors || {})
    } finally {
      setSubmitting(false)
    }
  }

  if (submitted) {
    return (
      <ScreenContainer>
        <Card style={styles.successCard}>
          <View style={styles.successIcon}>
            <Feather name="check" size={22} color={colors.white} />
          </View>
          <Text style={styles.successTitle}>Review submitted</Text>
          <Text style={styles.successText}>
            Your review of {counterpartyName} for {demandName} is now on their
            public profile.
          </Text>
        </Card>
        <AppButton
          title="Back to order"
          icon="arrow-left"
          size="lg"
          fullWidth
          onPress={() => router.back()}
        />
      </ScreenContainer>
    )
  }

  if (!eligible || alreadyReviewed) {
    return (
      <ScreenContainer>
        <EmptyState
          icon={alreadyReviewed ? 'check-circle' : 'clock'}
          title={alreadyReviewed ? 'Already reviewed' : 'Review not available yet'}
          description={
            alreadyReviewed
              ? 'You have already submitted a review for this order.'
              : 'Reviews open after the order is completed and its escrow is finalised.'
          }
        />
        <AppButton
          title="Back to order"
          icon="arrow-left"
          variant="outline"
          fullWidth
          onPress={() => router.back()}
        />
      </ScreenContainer>
    )
  }

  return (
    <ScreenContainer scroll>
      <Card style={styles.orderCard}>
        <View style={styles.orderRow}>
          <View style={styles.orderInfo}>
            <Text style={styles.orderTitle}>{demandName}</Text>
            <Text style={styles.orderMeta}>Reviewing {counterpartyName}</Text>
          </View>
          <Feather name="star" size={20} color={colors.escrow.review} />
        </View>
      </Card>

      <View style={styles.infoCard}>
        <Feather name="info" size={15} color={colors.info} />
        <Text style={styles.infoText}>
          You can submit one review per order. Ratings are public on the other
          party’s profile.
        </Text>
      </View>

      <FormError message={submitError} />

      <Card style={styles.formCard}>
        {RATING_FIELDS.map((field) => (
          <StarPicker
            key={field.key}
            label={field.label}
            value={ratings[field.key]}
            onChange={(value) => setRating(field.key, value)}
          />
        ))}
        {fieldErrors.ratings ? (
          <Text style={styles.fieldError}>{fieldErrors.ratings}</Text>
        ) : null}

        <AppTextInput
          label="Review title"
          required
          value={title}
          onChangeText={(value) => {
            setTitle(value)
            if (fieldErrors.title) {
              setFieldErrors((current) => ({ ...current, title: undefined }))
            }
          }}
          placeholder="Summarise your experience"
          helper="Up to 200 characters."
          error={fieldErrors.title}
          maxLength={200}
          autoCapitalize="sentences"
        />

        <AppTextInput
          label="Review comment"
          value={comment}
          onChangeText={setComment}
          placeholder="Share details about your experience…"
          helper="Optional. Up to 2000 characters."
          error={fieldErrors.comment}
          multiline
          maxLength={2000}
          autoCapitalize="sentences"
        />
      </Card>

      <AppButton
        title="Submit review"
        icon="star"
        size="lg"
        fullWidth
        loading={submitting}
        onPress={submit}
      />
      <Text style={styles.footnote}>
        Reviews cannot be edited after submission. Contact support if a review
        breaks the marketplace rules.
      </Text>
    </ScreenContainer>
  )
}

const styles = StyleSheet.create({
  orderCard: {
    gap: spacing[1],
  },
  orderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing[1],
  },
  orderInfo: {
    flex: 1,
    gap: 2,
  },
  orderTitle: {
    fontFamily,
    fontSize: 15,
    fontWeight: weights.bold,
    color: colors.secondary,
  },
  orderMeta: {
    fontFamily,
    fontSize: 12.5,
    color: colors.gray[500],
  },
  infoCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    backgroundColor: colors.infoBg,
    borderRadius: radii.md,
    padding: spacing[2],
  },
  infoText: {
    flex: 1,
    fontFamily,
    fontSize: 12.5,
    lineHeight: 18,
    color: colors.gray[600],
  },
  formCard: {
    gap: spacing[2],
  },
  starRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  starButton: {
    paddingVertical: 4,
    paddingHorizontal: 2,
  },
  ratingLabel: {
    marginLeft: 6,
    fontFamily,
    fontSize: 12.5,
    fontWeight: weights.semibold,
    color: colors.amber,
  },
  fieldError: {
    fontFamily,
    fontSize: 12.5,
    color: colors.danger,
  },
  successCard: {
    alignItems: 'center',
    gap: spacing[1],
    paddingVertical: spacing[3],
    marginBottom: spacing[2],
  },
  successIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.success,
  },
  successTitle: {
    fontFamily,
    fontSize: sizes.lg,
    fontWeight: weights.bold,
    color: colors.secondary,
  },
  successText: {
    fontFamily,
    fontSize: 13,
    lineHeight: 19,
    textAlign: 'center',
    color: colors.gray[600],
  },
  footnote: {
    fontFamily,
    fontSize: 12,
    lineHeight: 17,
    color: colors.gray[500],
  },
})
