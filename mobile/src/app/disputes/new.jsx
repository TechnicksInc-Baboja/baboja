import { Feather } from '@expo/vector-icons'
import { router, useLocalSearchParams } from 'expo-router'
import { useCallback, useEffect, useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'

import Card from '../../components/common/Card'
import PriceText from '../../components/common/PriceText'
import StatusBadge from '../../components/common/StatusBadge'
import EmptyState from '../../components/feedback/EmptyState'
import ErrorView from '../../components/feedback/ErrorView'
import LoadingView from '../../components/feedback/LoadingView'
import AppButton from '../../components/forms/AppButton'
import AppTextInput from '../../components/forms/AppTextInput'
import FormError from '../../components/forms/FormError'
import FormField from '../../components/forms/FormField'
import ScreenContainer from '../../components/layout/ScreenContainer'
import {
  DISPUTE_REASONS,
  canRaiseDispute,
  disputeBlockedReason,
} from '../../constants/disputes'
import { createDispute, fetchDisputableOrders, fetchOrderDetail } from '../../services/api/handlers'
import { colors, radii, spacing, typography } from '../../theme'
import { formatRelativeShort } from '../../utils/format'

const { fontFamily, sizes, weights } = typography

const CLOSED_ORDER_STATUSES = ['completed', 'cancelled', 'refunded']

export default function NewDisputeScreen() {
  // Passing `orderId` (order detail) skips the picker; opening the screen from
  // the disputes list offers the orders that can still be disputed.
  const { orderId } = useLocalSearchParams()

  const [selected, setSelected] = useState(null)
  const [candidates, setCandidates] = useState([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(null)
  const [reason, setReason] = useState('')
  const [description, setDescription] = useState('')
  const [fieldErrors, setFieldErrors] = useState({})
  const [submitError, setSubmitError] = useState(null)
  const [submitting, setSubmitting] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setLoadError(null)
    try {
      if (orderId) {
        const order = await fetchOrderDetail(orderId)
        setSelected(order)
        setCandidates([])
      } else {
        const list = await fetchDisputableOrders()
        setCandidates(list)
        // One eligible order means there is nothing to choose.
        setSelected(list.length === 1 ? list[0] : null)
      }
    } catch (e) {
      setLoadError(e.message || 'Failed to load your orders')
    } finally {
      setLoading(false)
    }
  }, [orderId])

  useEffect(() => {
    load()
  }, [load])

  const submit = async () => {
    if (!selected) return

    const nextErrors = {}
    if (!reason) nextErrors.reason = 'Choose the reason that fits best.'
    if (!description.trim()) nextErrors.description = 'Describe what went wrong.'
    setFieldErrors(nextErrors)
    setSubmitError(null)
    if (Object.keys(nextErrors).length > 0) return

    setSubmitting(true)
    try {
      const dispute = await createDispute({
        order: selected.id,
        reason,
        description,
      })
      router.replace(`/disputes/${dispute.id}`)
    } catch (e) {
      // The API re-checks everything (membership, escrow state, duplicates).
      // Show its message instead of a generic failure.
      setSubmitError(e.message || 'Could not open the dispute.')
      setFieldErrors(e.fieldErrors || {})
    } finally {
      setSubmitting(false)
    }
  }

  if (loading) return <LoadingView label="Loading your orders…" />
  if (loadError) return <ErrorView message={loadError} onRetry={load} />

  if (!selected) {
    if (candidates.length === 0) {
      return (
        <ScreenContainer edges={['left', 'right']}>
          <EmptyState
            icon="shield"
            title="No orders can be disputed"
            description="A dispute can be opened while the order's escrow is awaiting verification, funded or locked."
          />
        </ScreenContainer>
      )
    }

    return (
      <ScreenContainer edges={['left', 'right']}>
        <View style={styles.pickerList}>
          <Text style={styles.intro}>
            Choose the order this dispute is about. Only orders whose escrow still
            allows a dispute are listed.
          </Text>
          {candidates.map((order) => {
            const escrow = colors.escrowStatus[order.escrow_status]
            return (
              <Card key={String(order.id)} onPress={() => setSelected(order)}>
                <View style={styles.orderRow}>
                  <View style={styles.orderInfo}>
                    <Text style={styles.orderTitle}>
                      {order.buyer_request_title || order.title || 'Buyer demand'}
                    </Text>
                    <Text style={styles.orderMeta}>
                      {formatRelativeShort(order.created_at)}
                    </Text>
                  </View>
                  <Feather name="chevron-right" size={18} color={colors.gray[400]} />
                </View>
                <View style={styles.orderFooter}>
                  {escrow ? (
                    <StatusBadge label={escrow.label} bg={escrow.bg} color={escrow.color} size="sm" />
                  ) : null}
                  <PriceText amount={order.total_amount} decimals={2} size={14} />
                </View>
              </Card>
            )
          })}
        </View>
      </ScreenContainer>
    )
  }

  const escrow = colors.escrowStatus[selected.escrow_status]
  const orderClosed = CLOSED_ORDER_STATUSES.includes(selected.status)
  const eligible = !orderClosed && canRaiseDispute(selected.escrow_status)
  const blockedReason = orderClosed
    ? 'This order is already completed or cancelled, so a dispute cannot be opened.'
    : disputeBlockedReason(selected.escrow_status)

  return (
    <ScreenContainer scroll edges={['left', 'right']}>
      <Card style={styles.orderCard}>
        <View style={styles.orderRow}>
          <View style={styles.orderInfo}>
            <Text style={styles.orderTitle}>
              {selected.buyer_request_title || selected.title || 'Buyer demand'}
            </Text>
            <Text style={styles.orderMeta}>
              Opened {formatRelativeShort(selected.created_at)}
            </Text>
          </View>
          {escrow ? (
            <StatusBadge label={escrow.label} bg={escrow.bg} color={escrow.color} size="sm" />
          ) : null}
        </View>
        {selected.total_amount ? (
          <View style={styles.amountRow}>
            <Text style={styles.amountLabel}>Escrow amount</Text>
            <PriceText amount={selected.total_amount} decimals={2} size={15} />
          </View>
        ) : null}
      </Card>

      {!eligible ? (
        <Card style={styles.blockedCard}>
          <View style={styles.blockedRow}>
            <Feather name="info" size={16} color={colors.warning} />
            <Text style={styles.blockedText}>{blockedReason}</Text>
          </View>
          {orderId ? (
            <AppButton
              title="Back to order"
              variant="outline"
              fullWidth
              onPress={() => router.back()}
            />
          ) : (
            <AppButton
              title="Choose another order"
              variant="outline"
              fullWidth
              onPress={() => setSelected(null)}
            />
          )}
        </Card>
      ) : (
        <>
          <FormError message={submitError} />

          <Card style={styles.formCard}>
            <FormField label="Reason" required error={fieldErrors.reason}>
              <View style={styles.options}>
                {DISPUTE_REASONS.map((option) => {
                  const active = reason === option
                  return (
                    <Pressable
                      key={option}
                      onPress={() => {
                        setReason(option)
                        setFieldErrors((current) => ({ ...current, reason: undefined }))
                      }}
                      accessibilityRole="radio"
                      accessibilityState={{ selected: active }}
                      style={[styles.option, active && styles.optionActive]}
                    >
                      <View style={[styles.radio, active && styles.radioActive]}>
                        {active ? <View style={styles.radioDot} /> : null}
                      </View>
                      <Text style={[styles.optionText, active && styles.optionTextActive]}>
                        {option}
                      </Text>
                    </Pressable>
                  )
                })}
              </View>
            </FormField>

            <AppTextInput
              label="What happened?"
              required
              value={description}
              onChangeText={(text) => {
                setDescription(text)
                setFieldErrors((current) => ({ ...current, description: undefined }))
              }}
              placeholder="Explain the problem in detail…"
              helper="Include what you expected, what you received, and anything agreed with the seller."
              error={fieldErrors.description}
              multiline
              maxLength={2000}
              autoCapitalize="sentences"
            />
          </Card>

          <Card style={styles.noteCard}>
            <View style={styles.blockedRow}>
              <Feather name="paperclip" size={16} color={colors.info} />
              <Text style={styles.noteText}>
                Photos, PDFs and documents can be added from the dispute page once
                it is open (up to 5 files, 2 MB each).
              </Text>
            </View>
          </Card>

          <AppButton
            title="Open dispute"
            variant="danger"
            size="lg"
            fullWidth
            loading={submitting}
            onPress={submit}
          />
          <Text style={styles.footnote}>
            Opening a dispute places the order’s escrow on hold. An admin reviews
            both sides before any money moves.
          </Text>
        </>
      )}
    </ScreenContainer>
  )
}

const styles = StyleSheet.create({
  pickerList: {
    gap: spacing[2],
  },
  intro: {
    fontFamily,
    fontSize: 13,
    lineHeight: 19,
    color: colors.gray[600],
  },
  orderCard: {
    marginBottom: spacing[2],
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
    fontSize: 12,
    color: colors.gray[500],
  },
  orderFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: spacing[1],
  },
  amountRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  amountLabel: {
    fontFamily,
    fontSize: 12,
    color: colors.gray[600],
  },
  blockedCard: {
    gap: spacing[2],
  },
  blockedRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  blockedText: {
    flex: 1,
    fontFamily,
    fontSize: 13,
    lineHeight: 19,
    color: colors.gray[700],
  },
  formCard: {
    gap: spacing[2],
  },
  options: {
    gap: 8,
  },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1.5,
    borderColor: colors.border,
    borderRadius: radii.sm,
    paddingVertical: 10,
    paddingHorizontal: 12,
    backgroundColor: colors.white,
  },
  optionActive: {
    borderColor: colors.primary,
    backgroundColor: colors.primaryLight,
  },
  radio: {
    width: 18,
    height: 18,
    borderRadius: radii.full,
    borderWidth: 2,
    borderColor: colors.gray[300],
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioActive: {
    borderColor: colors.primary,
  },
  radioDot: {
    width: 8,
    height: 8,
    borderRadius: radii.full,
    backgroundColor: colors.primary,
  },
  optionText: {
    flex: 1,
    fontFamily,
    fontSize: sizes.sm,
    color: colors.gray[800],
  },
  optionTextActive: {
    fontWeight: weights.semibold,
    color: colors.secondary,
  },
  noteCard: {
    backgroundColor: colors.infoBg,
    borderColor: 'rgba(37,99,235,0.25)',
  },
  noteText: {
    flex: 1,
    fontFamily,
    fontSize: 12.5,
    lineHeight: 18,
    color: colors.gray[700],
  },
  footnote: {
    fontFamily,
    fontSize: 12,
    lineHeight: 17,
    color: colors.gray[500],
    marginTop: spacing[1],
    marginBottom: spacing[2],
  },
})
