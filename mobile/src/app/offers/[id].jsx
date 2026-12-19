import { Feather } from '@expo/vector-icons'
import { router, useLocalSearchParams } from 'expo-router'
import { useCallback, useEffect, useState } from 'react'
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native'

import ConfirmDialog from '../../components/common/ConfirmDialog'
import DemoNotice from '../../components/common/DemoNotice'
import EmptyState from '../../components/feedback/EmptyState'
import ErrorView from '../../components/feedback/ErrorView'
import LoadingView from '../../components/feedback/LoadingView'
import PriceText from '../../components/common/PriceText'
import StatusBadge from '../../components/common/StatusBadge'
import AppButton from '../../components/forms/AppButton'
import ScreenContainer from '../../components/layout/ScreenContainer'
import { acceptOffer, fetchOfferDetail, withdrawOffer } from '../../services/api/handlers'
import { createChatConversation } from '../../services/api/chatHandlers'
import {
  absoluteMediaUrl,
  attachmentNameFrom as attachmentName,
} from '../../services/api/uploads'
import { colors, radii, spacing, typography } from '../../theme'
import { ensureContactAccess } from '../../utils/contactAccess'
import { timeAgo } from '../../utils/format'

const { fontFamily, weights } = typography

/**
 * Offer Detail — role-aware single offer view.
 *   - Seller (the offer's author): price/terms/status + linked request, with
 *     pending-only Edit and Withdraw actions (OfferUpdateView / OfferWithdrawView).
 *   - Buyer (owns the linked request): detail plus an "Accept this offer" action
 *     that creates the order and escrow on the backend.
 */
export default function OfferDetailScreen() {
  const { id } = useLocalSearchParams()

  const [offer, setOffer] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [confirmWithdraw, setConfirmWithdraw] = useState(false)
  const [confirmSelect, setConfirmSelect] = useState(false)
  const [acting, setActing] = useState(false)
  const [selectNotice, setSelectNotice] = useState(false)
  const [actionError, setActionError] = useState(null)

  const load = useCallback(() => {
    setLoading(true)
    setError(false)
    fetchOfferDetail(id)
      .then(setOffer)
      .catch(() => setError(true))
      .finally(() => setLoading(false))
  }, [id])

  useEffect(() => { load() }, [load])

  const handleWithdraw = useCallback(() => {
    setActing(true)
    setActionError(null)
    withdrawOffer(offer?.id)
      .then(({ offer: updated }) => setOffer((prev) => ({ ...prev, ...updated })))
      .catch((err) => setActionError(err?.message ?? 'Failed to withdraw the offer.'))
      .finally(() => {
        setActing(false)
        setConfirmWithdraw(false)
      })
  }, [offer?.id])

  // Accepting is a real backend action: it creates the order and escrow, opens
  // the conversation and notifies both parties.
  const handleSelect = useCallback(() => {
    setActing(true)
    setActionError(null)
    acceptOffer(offer?.id)
      .then(() => {
        setSelectNotice(true)
        load()
      })
      .catch((err) => setActionError(err?.message ?? 'Failed to accept the offer.'))
      .finally(() => {
        setActing(false)
        setConfirmSelect(false)
      })
  }, [offer?.id, load])

  const handleMessageSeller = useCallback(async () => {
    if (!offer) return
    setActing(true)
    setActionError(null)
    try {
      const hasContactAccess = await ensureContactAccess(
        'buyer',
        { offer_id: offer.id },
      )
      if (!hasContactAccess) return
      const conversation = await createChatConversation(
        offer.buyer_request,
        { offerId: offer.id },
      )
      router.push(`/chat/${conversation.id}`)
    } catch (err) {
      setActionError(err?.message ?? 'Could not start a conversation with this seller.')
    } finally {
      setActing(false)
    }
  }, [offer])

  if (loading) {
    return (
      <ScreenContainer>
        <LoadingView label="Loading offer…" />
      </ScreenContainer>
    )
  }

  if (error) {
    return (
      <ScreenContainer>
        <ErrorView message="We couldn’t load this offer." onRetry={load} />
      </ScreenContainer>
    )
  }

  if (!offer) {
    return (
      <ScreenContainer>
        <EmptyState icon="tag" title="Offer not found" description="This offer may have been removed or hidden." />
      </ScreenContainer>
    )
  }

  const statusStyle = colors.offerStatus[offer.status] ?? colors.offerStatus.pending
  const isSellerViewer = offer.viewer_role === 'seller'
  const isPending = offer.status === 'pending'
  const isAccepted = offer.status === 'accepted'
  const canSelect = !isSellerViewer && isPending && ['open', 'accepted'].includes(offer.buyer_request_status)
  const canMessageSeller = !isSellerViewer && isPending && offer.buyer_request_status === 'open'

  return (
    <ScreenContainer scroll>
      <View style={styles.badges}>
        <StatusBadge label={statusStyle.label} bg={statusStyle.bg} color={statusStyle.color} size="md" />
      </View>

      <View style={styles.headCard}>
        <Text style={styles.headLabel}>Offered price</Text>
        <PriceText amount={offer.offered_price} decimals={2} size={32} weight={weights.bold} color={colors.primary} />

        <View style={styles.metaRow}>
          <View style={styles.metaItem}>
            <Feather name="truck" size={13} color={colors.gray[400]} />
            <Text style={styles.metaText}>
              {offer.delivery_days} {offer.delivery_days === 1 ? 'day' : 'days'} delivery
            </Text>
          </View>
          <View style={styles.metaItem}>
            <Feather name="clock" size={13} color={colors.gray[400]} />
            <Text style={styles.metaText}>Submitted {timeAgo(offer.created_at)}</Text>
          </View>
        </View>
      </View>

      <View style={styles.card}>
        <Text style={styles.cardLabel}>Seller</Text>
        <Text style={styles.detailValue}>{offer.seller_name}</Text>
      </View>

      {offer.message ? (
        <View style={styles.card}>
          <Text style={styles.cardLabel}>Message</Text>
          <Text style={styles.message}>{offer.message}</Text>
        </View>
      ) : null}

      {offer.warranty_info ? (
        <View style={styles.card}>
          <Text style={styles.cardLabel}>Warranty</Text>
          <Text style={styles.detailValue}>{offer.warranty_info}</Text>
        </View>
      ) : null}

      {offer.attachments?.length ? (
        <View style={styles.card}>
          <Text style={styles.cardLabel}>
            Attachments ({offer.attachments.length})
          </Text>
          {offer.attachments.map((item) => (
            <Pressable
              key={String(item.id)}
              style={({ pressed }) => [styles.attachmentRow, pressed && styles.attachmentPressed]}
              onPress={() => openAttachment(item.file)}
              accessibilityRole="link"
              accessibilityLabel={`Open ${attachmentName(item.file)}`}
            >
              <Feather name="paperclip" size={14} color={colors.gray[500]} />
              <Text style={styles.attachmentName} numberOfLines={1}>
                {attachmentName(item.file)}
              </Text>
              <Feather name="external-link" size={14} color={colors.gray[400]} />
            </Pressable>
          ))}
        </View>
      ) : null}

      <View style={styles.card}>
        <Text style={styles.cardLabel}>Buyer request</Text>
        <Text style={styles.requestTitle}>{offer.buyer_request_title ?? 'Buyer request'}</Text>
        <AppButton
          title="View Request"
          variant="outline"
          size="sm"
          icon="external-link"
          onPress={() => router.push(`/buyer-requests/${offer.buyer_request}`)}
          style={styles.viewReqBtn}
          accessibilityLabel="View the linked buyer request"
        />
      </View>

      {selectNotice ? (
        <DemoNotice style={styles.topNotice} text="Offer accepted. An order was created and the seller was notified." />
      ) : null}
      {actionError && !confirmSelect && !confirmWithdraw ? (
        <ErrorView message={actionError} />
      ) : null}

      {isAccepted && !selectNotice ? (
        <DemoNotice
          style={styles.topNotice}
          text="This offer was accepted and an order was created. Open Orders to verify and fund the escrow, then track delivery."
        />
      ) : null}
      {offer.status === 'rejected' ? (
        <DemoNotice style={styles.topNotice} text="This offer was not selected by the buyer." />
      ) : null}

      {canMessageSeller ? (
        <View style={styles.actions}>
          <AppButton
            title="Message Seller"
            variant="outline"
            fullWidth
            icon="message-circle"
            loading={acting}
            onPress={handleMessageSeller}
            style={styles.actionBtn}
            accessibilityLabel="Message this seller about the offer"
          />
        </View>
      ) : null}

      {canSelect ? (
        <View style={styles.actions}>
          <AppButton
            title="Accept This Offer"
            variant="success"
            fullWidth
            icon="check-circle"
            onPress={() => setConfirmSelect(true)}
            style={styles.actionBtn}
            accessibilityLabel="Accept this offer"
          />
        </View>
      ) : null}

      {isSellerViewer && isPending ? (
        <View style={styles.actions}>
          <AppButton
            title="Edit Offer"
            fullWidth
            icon="edit-2"
            onPress={() => router.push(`/offers/create?id=${offer.id}`)}
            style={styles.actionBtn}
            accessibilityLabel="Edit offer"
          />
          <AppButton
            title="Withdraw Offer"
            variant="outline"
            fullWidth
            icon="x-circle"
            onPress={() => setConfirmWithdraw(true)}
            style={styles.actionBtn}
            accessibilityLabel="Withdraw offer"
          />
        </View>
      ) : null}

      <ConfirmDialog
        visible={confirmWithdraw}
        title="Withdraw Offer"
        message="Withdraw this offer? It frees your active slot but still uses one of your three total attempts on this demand."
        confirmLabel="Withdraw"
        variant="danger"
        loading={acting}
        error={actionError}
        onConfirm={handleWithdraw}
        onCancel={() => { setConfirmWithdraw(false); setActionError(null) }}
      />

      <ConfirmDialog
        visible={confirmSelect}
        title="Select This Offer"
        message={`Accept ${offer.seller_name}’s offer? A separate order and verification-pending escrow will be created. Other pending offers will remain open, and the seller will be notified.`}
        confirmLabel="Accept Offer"
        variant="success"
        loading={acting}
        error={actionError}
        onConfirm={handleSelect}
        onCancel={() => { setConfirmSelect(false); setActionError(null) }}
      />
    </ScreenContainer>
  )
}

async function openAttachment(file) {
  const url = absoluteMediaUrl(file)
  if (!url) return
  try {
    await Linking.openURL(url)
  } catch {
    // The device could not open this file type; leave the screen as it is.
  }
}

const styles = StyleSheet.create({
  badges: {    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[1],
    marginBottom: spacing[1],
  },
  headCard: {
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.lg,
    padding: spacing[3],
    gap: 6,
    marginBottom: spacing[2],
  },
  headLabel: {
    fontFamily,
    fontSize: 11,
    fontWeight: weights.bold,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: colors.gray[400],
  },
  metaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 14,
    marginTop: 6,
  },
  metaItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  metaText: {
    fontFamily,
    fontSize: 13,
    fontWeight: weights.medium,
    color: colors.gray[600],
  },
  card: {
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.lg,
    padding: spacing[2],
    gap: 4,
    marginBottom: spacing[2],
  },
  cardLabel: {
    fontFamily,
    fontSize: 11,
    fontWeight: weights.bold,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: colors.gray[400],
  },
  message: {
    fontFamily,
    fontSize: 14,
    lineHeight: 21,
    color: colors.gray[700],
  },
  detailValue: {
    fontFamily,
    fontSize: 14,
    color: colors.gray[800],
  },
  requestTitle: {
    fontFamily,
    fontSize: 15,
    fontWeight: weights.semibold,
    lineHeight: 20,
    color: colors.gray[900],
  },
  viewReqBtn: {
    marginTop: spacing[1],
  },
  attachmentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[1],
    paddingVertical: 8,
    paddingHorizontal: spacing[1],
    borderRadius: radii.sm,
    backgroundColor: colors.gray[50],
    marginTop: spacing[1],
  },
  attachmentPressed: {
    opacity: 0.85,
  },
  attachmentName: {
    flex: 1,
    fontFamily,
    fontSize: 13,
    color: colors.gray[700],
  },
  topNotice: {
    marginTop: spacing[1],
    marginBottom: spacing[1],
  },
  actions: {
    gap: spacing[1],
    marginTop: spacing[1],
  },
  actionBtn: {
    alignSelf: 'stretch',
  },
})
