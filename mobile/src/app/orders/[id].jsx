import { Feather } from '@expo/vector-icons'
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router'
import { useCallback, useState } from 'react'
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'

import Avatar from '../../components/common/Avatar'
import ConfirmDialog from '../../components/common/ConfirmDialog'
import EmptyState from '../../components/feedback/EmptyState'
import ErrorView from '../../components/feedback/ErrorView'
import LoadingView from '../../components/feedback/LoadingView'
import PriceText from '../../components/common/PriceText'
import StatusBadge from '../../components/common/StatusBadge'
import AppButton from '../../components/forms/AppButton'
import OrderDetailsSheet from '../../components/marketplace/OrderDetailsSheet'
import OrderStatusTimeline from '../../components/marketplace/OrderStatusTimeline'
import ScreenContainer from '../../components/layout/ScreenContainer'
import { canRaiseDispute, disputeBlockedReason } from '../../constants/disputes'
import { fetchOrderDetail, runOrderAction } from '../../services/api/handlers'
import { colors, radii, spacing, typography } from '../../theme'
import { formatCurrency } from '../../utils/format'
import {
  canEditDeliveryDetails,
  canReviewOrder,
  getOrderActions,
  hasReviewedOrder,
} from '../../utils/orders'

const { fontFamily, sizes, weights } = typography

function formatDate(d) {
  if (!d) return '—'
  try {
    return new Date(d).toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
  } catch {
    return '—'
  }
}

function VerificationRow({ label, verified }) {
  return (
    <View style={styles.verifyRow}>
      <Feather
        name={verified ? 'check-circle' : 'clock'}
        size={16}
        color={verified ? colors.success : colors.gray[400]}
      />
      <Text style={styles.verifyLabel}>{label}</Text>
      <Text style={[styles.verifyState, verified ? styles.verifyDone : styles.verifyWaiting]}>
        {verified ? 'Verified' : 'Waiting'}
      </Text>
    </View>
  )
}

export default function OrderDetailScreen() {
  const { id } = useLocalSearchParams()
  const [order, setOrder] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [pendingAction, setPendingAction] = useState(null)
  const [actionBusy, setActionBusy] = useState(false)
  const [actionError, setActionError] = useState('')
  const [notice, setNotice] = useState('')
  const [shortfall, setShortfall] = useState(null)
  const [detailsOpen, setDetailsOpen] = useState(false)

  const load = useCallback(() => {
    setLoading(true)
    setError(false)
    fetchOrderDetail(id)
      .then(setOrder)
      .catch(() => setError(true))
      .finally(() => setLoading(false))
  }, [id])

  // Refetch on focus so a review written on the review screen is reflected
  // here as soon as the user comes back.
  useFocusEffect(
    useCallback(() => {
      load()
    }, [load])
  )

  if (loading) {
    return (
      <ScreenContainer>
        <LoadingView label="Loading order…" />
      </ScreenContainer>
    )
  }

  if (error || !order) {
    return (
      <ScreenContainer>
        <ErrorView message="We couldn’t load this order." onRetry={load} />
        <EmptyState icon="package" title="Order not found" description="This order may not exist or you don’t have access." />
      </ScreenContainer>
    )
  }

  const status = order.status ? colors.orderStatus?.[order.status] : null
  const escrow = order.escrow_status ? colors.escrowStatus?.[order.escrow_status] : null
  const isBuyerViewer = order.viewer_role === 'buyer'
  const disputeInProgress =
    order.status === 'disputed' || ['disputed', 'under_review'].includes(order.escrow_status)
  const orderOpen = !['completed', 'cancelled', 'refunded'].includes(order.status)
  const disputeAvailable = !disputeInProgress && canRaiseDispute(order.escrow_status)
  const { actions, hint } = getOrderActions(order)
  const primaryAction = actions[0] ?? null
  const secondaryActions = actions.slice(1)
  const editableDetails = canEditDeliveryDetails(order)
  const reviewAvailable = canReviewOrder(order, order.viewer_role)
  const reviewDone = hasReviewedOrder(order, order.viewer_role)
  const showVerification =
    order.escrow &&
    ['pending', 'verification_pending', 'verified'].includes(order.escrow_status)

  const openDispute = () =>
    router.push({
      pathname: '/disputes/new',
      params: { orderId: String(order.id) },
    })

  const startAction = (action) => {
    setActionError('')
    setNotice('')
    setPendingAction(action)
  }

  const confirmAction = async () => {
    if (!pendingAction || actionBusy) return
    setActionBusy(true)
    setActionError('')
    try {
      const updated = await runOrderAction(order.id, pendingAction.key)
      setOrder(updated)
      setNotice(pendingAction.successMessage)
      setShortfall(null)
      setPendingAction(null)
    } catch (e) {
      // Funding fails with a structured shortfall payload; surface it as an
      // "add money" card instead of a generic dialog error. Never compute the
      // shortfall in the client — use the backend's numbers.
      const data = e?.data
      if (pendingAction.key === 'fund' && data && (data.shortfall || data.required)) {
        setShortfall({
          balance: data.balance ?? '',
          required: data.required ?? '',
          shortfall: data.shortfall ?? '',
        })
        setPendingAction(null)
        return
      }
      setActionError(e?.message || 'The action did not complete. Please try again.')
    } finally {
      setActionBusy(false)
    }
  }

  const cancelAction = () => {
    if (actionBusy) return
    setPendingAction(null)
    setActionError('')
  }

  return (
    <ScreenContainer>
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <View style={styles.header}>
          <View style={styles.badges}>
            {status ? <StatusBadge label={status.label} bg={status.bg} color={status.color} size="md" /> : null}
            {escrow ? <StatusBadge label={escrow.label} bg={escrow.bg} color={escrow.color} size="md" /> : null}
          </View>
          <Text style={styles.title}>
            {order.buyer_request_title || order.title || 'Buyer demand'}
          </Text>
          <Text style={styles.subtle}>Created {formatDate(order.created_at)}</Text>
        </View>

        {notice ? (
          <View style={styles.noticeCard} accessibilityRole="alert">
            <Feather name="check-circle" size={16} color={colors.success} />
            <Text style={styles.noticeText}>{notice}</Text>
          </View>
        ) : null}

        {shortfall ? (
          <View style={[styles.card, styles.shortfallCard]}>
            <Text style={styles.cardTitle}>Not enough wallet balance</Text>
            <Text style={styles.bodyText}>
              This escrow needs {formatCurrency(shortfall.required)} but your wallet has{' '}
              {formatCurrency(shortfall.balance)}. Add {formatCurrency(shortfall.shortfall)} to
              your wallet, then fund the escrow again.
            </Text>
            <AppButton
              title="Add money to wallet"
              icon="plus-circle"
              size="sm"
              fullWidth
              onPress={() => router.push('/wallet')}
            />
          </View>
        ) : null}

        <View style={styles.card}>
          <Text style={styles.cardTitle}>Next step</Text>
          <Text style={styles.bodyText}>{hint}</Text>
          {primaryAction ? (
            <AppButton
              title={primaryAction.label}
              icon={primaryAction.icon}
              variant={primaryAction.variant}
              fullWidth
              onPress={() => startAction(primaryAction)}
            />
          ) : null}
          {secondaryActions.map((action) => (
            <AppButton
              key={action.key}
              title={action.label}
              icon={action.icon}
              variant={action.variant}
              size="sm"
              fullWidth
              onPress={() => startAction(action)}
            />
          ))}
        </View>

        <OrderStatusTimeline order={order} />

        {reviewAvailable ? (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>{reviewDone ? 'Review submitted' : 'Rate this order'}</Text>
            <Text style={styles.bodyText}>
              {reviewDone
                ? 'You already reviewed the other party for this order.'
                : isBuyerViewer
                  ? 'Tell other buyers how the seller handled this order.'
                  : 'Tell other sellers how the buyer handled this order.'}
            </Text>
            {reviewDone ? null : (
              <AppButton
                title={isBuyerViewer ? 'Write a review' : 'Review buyer'}
                icon="star"
                fullWidth
                onPress={() =>
                  router.push({
                    pathname: '/orders/review',
                    params: {
                      orderId: String(order.id),
                      target: isBuyerViewer ? 'seller' : 'buyer',
                    },
                  })
                }
              />
            )}
          </View>
        ) : null}

        {showVerification ? (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Escrow verification</Text>
            <VerificationRow
              label={isBuyerViewer ? 'You (buyer)' : `Buyer · ${order.buyer?.name || 'Buyer'}`}
              verified={!!order.escrow.buyer_verified_at}
            />
            <VerificationRow
              label={!isBuyerViewer ? 'You (seller)' : `Seller · ${order.seller?.name || 'Seller'}`}
              verified={!!order.escrow.seller_verified_at}
            />
          </View>
        ) : null}

        <View style={styles.card}>
          <Text style={styles.cardTitle}>Order details</Text>
          <View style={styles.grid}>
            <View style={styles.gridItem}>
              <Text style={styles.gridLabel}>Total amount</Text>
              <PriceText amount={order.total_amount} decimals={2} size={16} />
            </View>
            {order.delivery_days ? (
              <View style={styles.gridItem}>
                <Text style={styles.gridLabel}>Delivery estimate</Text>
                <Text style={styles.gridValue}>{order.delivery_days} {order.delivery_days === 1 ? 'day' : 'days'}</Text>
              </View>
            ) : null}
            {order.escrow?.amount ? (
              <View style={styles.gridItem}>
                <Text style={styles.gridLabel}>Escrow amount</Text>
                <PriceText amount={order.escrow.amount} decimals={2} size={14} />
              </View>
            ) : null}
            <View style={styles.gridItem}>
              <Text style={styles.gridLabel}>Created</Text>
              <Text style={styles.gridValue}>{formatDate(order.created_at)}</Text>
            </View>
            <View style={styles.gridItem}>
              <Text style={styles.gridLabel}>Updated</Text>
              <Text style={styles.gridValue}>{formatDate(order.updated_at) || '—'}</Text>
            </View>
          </View>
        </View>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>Parties</Text>
          <Pressable style={styles.partyRow} onPress={() => order.buyer?.id ? router.push(`/buyers/${order.buyer.id}`) : null}>
            <Avatar name={order.buyer?.name} size={40} />
            <View style={styles.partyInfo}>
              <Text style={styles.partyName}>{order.buyer?.name || 'Buyer'}</Text>
              <Text style={styles.partySubtle}>Buyer {order.buyer?.id ? `#${order.buyer.id}` : ''} {isBuyerViewer ? '(you)' : ''}</Text>
            </View>
          </Pressable>
          <View style={styles.partyDivider} />
          <Pressable style={styles.partyRow} onPress={() => order.seller?.id ? router.push(`/sellers/${order.seller.id}`) : null}>
            <Avatar name={order.seller?.name} size={40} />
            <View style={styles.partyInfo}>
              <Text style={styles.partyName}>{order.seller?.name || 'Seller'}</Text>
              <Text style={styles.partySubtle}>Seller {order.seller?.id ? `#${order.seller.id}` : ''} {!isBuyerViewer ? '(you)' : ''}</Text>
            </View>
          </Pressable>
        </View>

        {(editableDetails || order.shipping_address || order.notes || order.escrow?.funded_at || order.escrow?.released_at) ? (
          <View style={styles.card}>
            <View style={styles.cardHeader}>
              <Text style={styles.cardTitle}>Delivery & escrow</Text>
              {editableDetails ? (
                <AppButton
                  title={order.shipping_address ? 'Edit' : 'Add details'}
                  icon="edit-2"
                  variant="outline"
                  size="sm"
                  onPress={() => setDetailsOpen(true)}
                />
              ) : null}
            </View>
            {order.shipping_address ? (
              <View style={styles.row}>
                <Feather name="map-pin" size={14} color={colors.gray[500]} />
                <Text style={styles.rowText}>{order.shipping_address}</Text>
              </View>
            ) : editableDetails ? (
              <Text style={styles.bodyText}>
                Add a delivery address so the seller knows where to send this order.
              </Text>
            ) : null}
            {order.notes ? (
              <View style={styles.row}>
                <Feather name="file-text" size={14} color={colors.gray[500]} />
                <Text style={styles.rowText}>{order.notes}</Text>
              </View>
            ) : null}
            {order.escrow?.funded_at ? (
              <View style={[styles.row, styles.noteBox]}>
                <Feather name="lock" size={14} color={colors.success} />
                <Text style={styles.noteText}>Escrow funded · {formatDate(order.escrow.funded_at)}</Text>
              </View>
            ) : null}
            {order.escrow?.released_at ? (
              <View style={[styles.row, styles.noteBox]}>
                <Feather name="unlock" size={14} color={colors.success} />
                <Text style={styles.noteText}>Escrow released · {formatDate(order.escrow.released_at)}</Text>
              </View>
            ) : null}
          </View>
        ) : null}

        {order.status === 'cancelled' || order.status === 'refunded' || order.escrow_status === 'cancelled' || order.escrow_status === 'refunded' ? (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Cancellation / refund</Text>
            <Text style={styles.bodyText}>
              {order.escrow_status === 'refunded' || order.status === 'refunded'
                ? 'Order cancelled and escrow refunded.'
                : 'Order cancelled.'}
            </Text>
          </View>
        ) : null}

        {disputeInProgress ? (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Dispute</Text>
            <Text style={styles.bodyText}>
              A dispute is open for this order. The escrow stays with the platform
              until an admin resolves it.
            </Text>
            <AppButton
              title="View dispute"
              icon="external-link"
              size="sm"
              variant="outline"
              onPress={() => router.push('/disputes')}
            />
          </View>
        ) : orderOpen ? (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Problem with this order?</Text>
            <Text style={styles.bodyText}>
              {disputeAvailable
                ? 'Open a dispute to place the escrow on hold while the platform reviews what happened.'
                : disputeBlockedReason(order.escrow_status)}
            </Text>
            {disputeAvailable ? (
              <AppButton
                title="Raise a dispute"
                icon="alert-triangle"
                size="sm"
                variant="danger"
                onPress={openDispute}
              />
            ) : null}
          </View>
        ) : null}

        <View style={styles.actions}>
          <Feather name="arrow-left" size={16} color={colors.gray[600]} />
          <Text style={styles.backText} onPress={() => router.back()}>
            Back to orders
          </Text>
        </View>
      </ScrollView>

      <ConfirmDialog
        visible={!!pendingAction}
        title={pendingAction?.confirmTitle}
        message={pendingAction?.confirmMessage}
        confirmLabel={pendingAction?.confirmLabel}
        variant={pendingAction?.variant === 'danger' ? 'danger' : 'primary'}
        loading={actionBusy}
        error={actionError}
        onConfirm={confirmAction}
        onCancel={cancelAction}
      />

      {detailsOpen ? (
        <OrderDetailsSheet
          visible
          order={order}
          onClose={() => setDetailsOpen(false)}
          onSaved={(updated) => {
            setOrder(updated)
            setDetailsOpen(false)
            setNotice('Delivery details saved.')
          }}
        />
      ) : null}
    </ScreenContainer>
  )
}

const styles = StyleSheet.create({
  scroll: {
    paddingBottom: spacing[4],
    gap: spacing[2],
  },
  header: {
    gap: 4,
  },
  badges: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing[1],
  },
  title: {
    fontFamily,
    fontSize: sizes.lg,
    fontWeight: weights.bold,
    color: colors.secondary,
  },
  subtle: {
    fontFamily,
    fontSize: 12,
    color: colors.gray[500],
  },
  card: {
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.lg,
    padding: spacing[2],
    gap: spacing[1],
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing[1],
  },
  cardTitle: {
    fontFamily,
    fontSize: 15,
    fontWeight: weights.bold,
    color: colors.secondary,
  },
  noticeCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    backgroundColor: colors.successBg,
    borderRadius: radii.md,
    padding: spacing[2],
  },
  noticeText: {
    flex: 1,
    fontFamily,
    fontSize: 13,
    lineHeight: 19,
    color: colors.gray[700],
  },
  shortfallCard: {
    borderColor: colors.warning,
    backgroundColor: colors.warningBg,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing[2],
  },
  gridItem: {
    flexBasis: '45%',
    minWidth: 140,
    gap: 2,
  },
  gridLabel: {
    fontFamily,
    fontSize: 11,
    fontWeight: weights.semibold,
    color: colors.gray[500],
    textTransform: 'uppercase',
  },
  gridValue: {
    fontFamily,
    fontSize: 13,
    color: colors.gray[800],
  },
  partyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[1],
  },
  partyInfo: {
    flex: 1,
  },
  partyName: {
    fontFamily,
    fontSize: 13,
    fontWeight: weights.semibold,
    color: colors.secondary,
  },
  partySubtle: {
    fontFamily,
    fontSize: 12,
    color: colors.gray[500],
  },
  partyDivider: {
    height: 1,
    backgroundColor: colors.gray[100],
    marginVertical: spacing[1],
  },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  rowText: {
    flex: 1,
    fontFamily,
    fontSize: 13,
    color: colors.gray[700],
  },
  noteBox: {
    backgroundColor: colors.successBg,
    borderRadius: radii.md,
    padding: spacing[1],
    marginTop: spacing[1],
  },
  noteText: {
    flex: 1,
    fontFamily,
    fontSize: 12,
    color: colors.gray[700],
  },
  bodyText: {
    fontFamily,
    fontSize: 13,
    lineHeight: 19,
    color: colors.gray[700],
  },
  verifyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 2,
  },
  verifyLabel: {
    flex: 1,
    fontFamily,
    fontSize: 13,
    color: colors.gray[700],
  },
  verifyState: {
    fontFamily,
    fontSize: 12,
    fontWeight: weights.semibold,
  },
  verifyDone: {
    color: colors.success,
  },
  verifyWaiting: {
    color: colors.warning,
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  backText: {
    fontFamily,
    fontSize: 13,
    fontWeight: weights.medium,
    color: colors.gray[700],
  },
})
