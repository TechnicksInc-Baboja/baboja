import { StyleSheet, Text, View } from 'react-native'

import DemoNotice from '../common/DemoNotice'
import StatusBadge from '../common/StatusBadge'
import { colors, radii, spacing, typography } from '../../theme'

const { fontFamily, sizes, weights } = typography

// The real backend order lifecycle (marketplace.models.OrderStatus). Escrow
// timestamps come from the nested `escrow` object; the order serializer does
// not expose per-step order timestamps, so only those are dated.
const STEP_ORDER = [
  { key: 'pending_payment', label: 'Pending payment' },
  { key: 'escrow_funded', label: 'Escrow funded', escrowKey: 'funded_at' },
  { key: 'processing', label: 'Processing' },
  { key: 'ready_for_delivery', label: 'Ready for delivery' },
  { key: 'shipped', label: 'Shipped' },
  { key: 'delivered', label: 'Delivered' },
  { key: 'awaiting_buyer_confirmation', label: 'Awaiting buyer confirmation' },
  { key: 'released', label: 'Escrow released', escrowKey: 'released_at' },
  { key: 'completed', label: 'Completed' },
]

const TERMINAL = ['cancelled', 'refunded', 'disputed', 'frozen', 'paused']

function formatDate(d) {
  if (!d) return null
  const dt = new Date(d)
  if (Number.isNaN(dt.getTime())) return null
  return dt.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
}

function TerminalState({ status, escrow }) {
  const palette = colors.orderStatus[status] ?? colors.orderStatus.cancelled
  const detail =
    status === 'disputed'
      ? 'This order is under dispute. Resolution is handled by the platform.'
      : status === 'refunded'
        ? 'This order was cancelled and the escrow refunded.'
        : status === 'frozen'
          ? 'This order was frozen while the platform reviews it.'
          : status === 'paused'
            ? 'This order is paused.'
            : 'This order was cancelled.'
  const date =
    formatDate(escrow?.disputed_at) ||
    formatDate(escrow?.refunded_at) ||
    formatDate(escrow?.cancelled_at)

  return (
    <>
      <View style={[styles.badgeRow, styles.dangerBox]}>
        <StatusBadge label={palette.label} bg={palette.bg} color={palette.color} size="md" />
        <Text style={styles.note}>{detail}</Text>
      </View>
      {date ? <Text style={styles.stepDate}>{date}</Text> : null}
    </>
  )
}

/**
 * OrderStatusTimeline — renders the live order lifecycle and escrow status.
 * Read-only: no money is moved and no delivery is confirmed from this screen.
 */
export default function OrderStatusTimeline({ order = {} }) {
  const status = order.status ?? 'pending_payment'
  const escrow = order.escrow ?? null
  const escrowStatus = escrow?.status

  if (TERMINAL.includes(status)) {
    return (
      <View style={styles.wrap}>
        <Text style={styles.title}>Order status</Text>
        <TerminalState status={status} escrow={escrow} />
      </View>
    )
  }

  const currentIndex = STEP_ORDER.findIndex((step) => step.key === status)

  return (
    <View style={styles.wrap}>
      <View style={styles.titleRow}>
        <Text style={styles.title}>Order status</Text>
        {escrowStatus && colors.escrowStatus[escrowStatus] ? (
          <StatusBadge
            label={colors.escrowStatus[escrowStatus].label}
            bg={colors.escrowStatus[escrowStatus].bg}
            color={colors.escrowStatus[escrowStatus].color}
            size="sm"
          />
        ) : null}
      </View>

      <View style={styles.steps}>
        {STEP_ORDER.map((step, idx) => {
          let state = 'upcoming'
          if (currentIndex >= 0) {
            if (idx < currentIndex) state = 'done'
            if (idx === currentIndex) state = 'current'
          }
          return (
            <View key={step.key} style={styles.stepRow}>
              <View style={[styles.dot, state === 'done' && styles.dotDone, state === 'current' && styles.dotCurrent]} />
              <View style={styles.stepText}>
                <Text style={[styles.stepLabel, state === 'current' && styles.stepLabelCurrent]}>{step.label}</Text>
                {step.escrowKey ? (
                  <Text style={styles.stepDate}>{formatDate(escrow?.[step.escrowKey]) ?? ''}</Text>
                ) : null}
              </View>
            </View>
          )
        })}
      </View>

      <DemoNotice style={styles.notice} text="Dates come from the API. The “Next step” card shows what you can do right now." />
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: {
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.lg,
    padding: spacing[2],
    gap: spacing[1],
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing[1],
  },
  title: {
    fontFamily,
    fontSize: 15,
    fontWeight: weights.bold,
    color: colors.secondary,
  },
  steps: {
    marginTop: spacing[1],
    gap: 10,
  },
  stepRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing[1],
  },
  dot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: colors.gray[300],
    marginTop: 4,
  },
  dotDone: {
    backgroundColor: colors.success,
  },
  dotCurrent: {
    backgroundColor: colors.primary,
  },
  stepText: {
    flex: 1,
  },
  stepLabel: {
    fontFamily,
    fontSize: 13,
    fontWeight: weights.medium,
    color: colors.gray[700],
  },
  stepLabelCurrent: {
    fontWeight: weights.semibold,
    color: colors.secondary,
  },
  stepDate: {
    fontFamily,
    fontSize: 11,
    color: colors.gray[500],
    marginTop: 1,
  },
  badgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[1],
    marginTop: spacing[1],
  },
  dangerBox: {
    backgroundColor: colors.dangerBg,
    borderRadius: radii.md,
    padding: spacing[1],
  },
  note: {
    flex: 1,
    fontFamily,
    fontSize: sizes.xs,
    color: colors.gray[700],
  },
  notice: {
    marginTop: spacing[1],
  },
})
