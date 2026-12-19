import { Feather } from '@expo/vector-icons'
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router'
import { useCallback, useState } from 'react'
import { Image, ScrollView, StyleSheet, Text, View } from 'react-native'

import ConfirmDialog from '../../components/common/ConfirmDialog'
import DemoNotice from '../../components/common/DemoNotice'
import EmptyState from '../../components/feedback/EmptyState'
import ErrorView from '../../components/feedback/ErrorView'
import LoadingView from '../../components/feedback/LoadingView'
import OfferCard from '../../components/marketplace/OfferCard'
import PriceText from '../../components/common/PriceText'
import AppButton from '../../components/forms/AppButton'
import ScreenContainer from '../../components/layout/ScreenContainer'
import StatusBadge from '../../components/common/StatusBadge'
import { useSession } from '../../context/SessionContext'
import { createChatConversation } from '../../services/api/chatHandlers'
import { acceptOffer, deleteMyRequest, fetchOffersForRequest, fetchRequestById, returnToMarketplace } from '../../services/api/handlers'
import { colors, radii, spacing, typography } from '../../theme'
import { ensureContactAccess } from '../../utils/contactAccess'

const { fontFamily, sizes, weights } = typography

function formatDate(dateStr) {
  if (!dateStr) return '—'
  const date = new Date(dateStr)
  if (Number.isNaN(date.getTime())) return '—'
  return date.toLocaleDateString('en-US', {
    month: 'long', day: 'numeric', year: 'numeric',
    hour: '2-digit', minute: '2-digit',
  })
}

function plainTextDescription(value) {
  return String(value ?? '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|div|li|h[1-6]|tr|section)>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;|&#160;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/[ \t]+\n/g, '\n')
    .trim()
}

/**
 * Request Detail — the website's BuyerRequestDetail page: request info
 * (badges, title, meta, description, images) plus the received offers. Owners
 * see every received offer, can compare them, accept one (creating the order)
 * and manage their listing; sellers see only their own offers with a "Submit
 * Offer" entry point and can message the buyer.
 */
export default function BuyerRequestDetailScreen() {
  const { id } = useLocalSearchParams()
  const { isAuthenticated, isSeller, setAuthReturnTo, user } = useSession()
  const isGuest = !isAuthenticated

  const [request, setRequest] = useState(null)
  const [offers, setOffers] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [brokenImages, setBrokenImages] = useState(() => new Set())
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [confirmReturn, setConfirmReturn] = useState(false)
  const [selectTarget, setSelectTarget] = useState(null)
  const [selectedNotice, setSelectedNotice] = useState(null)
  const [acting, setActing] = useState(false)
  const [actionError, setActionError] = useState(null)
  const [startingChat, setStartingChat] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)

    try {
      const data = await fetchRequestById(id)
      setRequest(data)

      if (isGuest) {
        setOffers([])
        return
      }

      const isOwner = isAuthenticated
        && data.buyer_id != null
        && user?.id != null
        && String(data.buyer_id) === String(user.id)
      const nextOffers = await fetchOffersForRequest(data.id, isSeller && !isOwner ? { mineOnly: true } : {})
      setOffers(nextOffers)
    } catch (err) {
      setError(err?.message || 'We couldn’t load this buyer request.')
    } finally {
      setLoading(false)
    }
  }, [id, isAuthenticated, isGuest, isSeller, user])

  useFocusEffect(
    useCallback(() => {
      load()
    }, [load])
  )

  const markBroken = useCallback((imageId) => {
    setBrokenImages((prev) => new Set(prev).add(imageId))
  }, [])

  const handleDelete = useCallback(() => {
    setActing(true)
    setActionError(null)
    deleteMyRequest(request?.id)
      .then(() => router.back())
      .catch((err) => setActionError(err?.message ?? 'Failed to delete request.'))
      .finally(() => {
        setActing(false)
        setConfirmDelete(false)
      })
  }, [request?.id])

  const handleReturnToMarketplace = useCallback(() => {
    setActing(true)
    setActionError(null)
    returnToMarketplace(request?.id)
      .then(load)
      .catch((err) => setActionError(err?.message ?? 'Failed to return to marketplace.'))
      .finally(() => {
        setActing(false)
        setConfirmReturn(false)
      })
  }, [request?.id, load])

  // Accepting an offer is a real backend action: the API creates the order and
  // escrow, deposits a conversation, and notifies both parties.
  const handleSelectOffer = useCallback(() => {
    if (!selectTarget) return
    setActing(true)
    setActionError(null)
    acceptOffer(selectTarget.id)
      .then(() => {
        setSelectedNotice(selectTarget.seller_name)
        return load()
      })
      .catch((err) => setActionError(err?.message ?? 'Failed to accept the offer.'))
      .finally(() => {
        setActing(false)
        setSelectTarget(null)
      })
  }, [selectTarget, load])

  // Open the conversation about this demand. The API creates/reopens it and the
  // seller's opening message when required.
  const handleMessageBuyer = useCallback(async () => {
    if (!request) return
    setStartingChat(true)
    setActionError(null)
    try {
      const hasContactAccess = await ensureContactAccess(
        'seller',
        { buyer_request_id: request.id },
      )
      if (!hasContactAccess) return
      const conversation = await createChatConversation(request.id)
      router.push(`/chat/${conversation.id}`)
    } catch (err) {
      setActionError(err?.message ?? 'Could not start a conversation.')
    } finally {
      setStartingChat(false)
    }
  }, [request])

  if (loading) {
    return (
      <ScreenContainer>
        <LoadingView label="Loading request…" />
      </ScreenContainer>
    )
  }

  if (error) {
    return (
      <ScreenContainer>
        <ErrorView message={error} onRetry={load} />
      </ScreenContainer>
    )
  }

  if (!request) {
    return (
      <ScreenContainer>
        <EmptyState icon="file-text" title="Request not found" description="This buyer request may have been removed." />
      </ScreenContainer>
    )
  }

  const urgency = colors.urgency[request.urgency] ?? colors.urgency.medium
  const status = colors.requestStatus[request.status] ?? colors.requestStatus.open
  const description = plainTextDescription(request.description)
  const images = (request.images ?? []).filter((img) => !brokenImages.has(img.id))
  const isOwner = isAuthenticated
    && request.buyer_id != null
    && user?.id != null
    && String(request.buyer_id) === String(user.id)
  const isHidden = request.is_public === false && request.status === 'open'
  const inNegotiation = request.negotiation_status === 'in_negotiation'

  const isSellerView = isAuthenticated && isSeller && !isOwner
  const myPendingOffer = isSellerView ? offers.find((o) => o.status === 'pending') : null
  const myAcceptedOffer = isSellerView ? offers.find((o) => o.status === 'accepted') : null
  const attemptsExhausted = isSellerView && offers.length >= 3
  const hasAcceptedOffer = request.has_accepted_offer ?? request.status === 'accepted'
  const marketplaceNotice = hasAcceptedOffer
    ? 'One or more offers have been accepted. You can accept additional pending offers; each creates a separate order. This demand will not return to the marketplace.'
    : `Marketplace round ${request.marketplace_round ?? 1}: ${request.seller_slots_remaining ?? '—'} of 5 seller slots remaining. A new round begins only after five different sellers are rejected and no offer is accepted.`
  const canOffer =
    isSellerView &&
    request.status === 'open' &&
    request.is_public !== false &&
    !myPendingOffer &&
    !myAcceptedOffer &&
    !attemptsExhausted

  return (
    <ScreenContainer scroll>
      <View style={styles.badges}>
        <StatusBadge label={urgency.label} bg={urgency.bg} color={urgency.color} size="md" uppercase />
        <StatusBadge label={status.label} bg={status.bg} color={status.color} size="md" />
        {isOwner && isHidden ? (
          <StatusBadge label="Hidden" bg={colors.ownerStatus.hidden.bg} color={colors.ownerStatus.hidden.color} size="md" />
        ) : null}
        {isOwner && inNegotiation ? (
          <StatusBadge label="In Negotiation" bg={colors.ownerStatus.in_negotiation.bg} color={colors.ownerStatus.in_negotiation.color} size="md" />
        ) : null}
      </View>

      {request.status === 'open' || request.status === 'accepted' ? (
        <DemoNotice style={styles.selectedNotice} text={marketplaceNotice} />
      ) : null}

      {isOwner && request.status === 'open' ? (
        <View style={styles.ownerActions}>
          <AppButton
            title="Edit"
            variant="outline"
            size="sm"
            icon="edit-2"
            onPress={() => router.push(`/buyer-requests/create?id=${request.id}`)}
            style={styles.ownerAction}
            accessibilityLabel="Edit request"
          />
          <AppButton
            title="Delete"
            variant="danger"
            size="sm"
            icon="trash-2"
            onPress={() => setConfirmDelete(true)}
            style={styles.ownerAction}
            accessibilityLabel="Delete request"
          />
          {inNegotiation ? (
            <AppButton
              title="Return to Marketplace"
              variant="outline"
              size="sm"
              icon="rotate-cw"
              onPress={() => setConfirmReturn(true)}
              style={styles.ownerAction}
              accessibilityLabel="Return request to marketplace"
            />
          ) : null}
        </View>
      ) : null}

      <Text style={styles.title}>{request.title}</Text>

      <View style={styles.metaGrid}>
        <View style={styles.metaCard}>
          <Text style={styles.metaLabel}>Core Logistics</Text>
          <View style={styles.metaRow}>
            <Feather name="dollar-sign" size={13} color={colors.gray[500]} />
            <Text style={styles.metaText}>Budget</Text>
          </View>
          <PriceText amount={request.budget} decimals={2} size={16} weight={weights.bold} color={colors.primary} />
          <View style={styles.metaRow}>
            <Feather name="package" size={13} color={colors.gray[500]} />
            <Text style={styles.metaText}>Quantity: {request.quantity ?? '—'}</Text>
          </View>
        </View>

        <View style={styles.metaCard}>
          <Text style={styles.metaLabel}>Sourcing Details</Text>
          <View style={styles.metaRow}>
            <Feather name="map-pin" size={13} color={colors.gray[500]} />
            <Text style={[styles.metaText, styles.metaTextFlex]} numberOfLines={1}>
              {request.location || '—'}
            </Text>
          </View>
          <View style={styles.metaRow}>
            <Feather name="calendar" size={13} color={colors.gray[500]} />
            <Text style={[styles.metaText, styles.metaTextFlex]} numberOfLines={1}>
              Posted: {formatDate(request.created_at)}
            </Text>
          </View>
        </View>

        <View style={styles.metaCard}>
          <Text style={styles.metaLabel}>{isGuest ? 'Posted By' : 'Buyer Contact'}</Text>
          <View style={styles.metaRow}>
            <Feather name="user" size={13} color={colors.gray[500]} />
            <Text style={styles.metaText}>
              {isGuest ? (request.buyer_name || 'Anonymous buyer') : `Buyer #${request.buyer_id ?? '—'}`}
            </Text>
          </View>
        </View>
      </View>

      <View style={styles.detailsCard}>
        <View style={styles.detailsRow}>
          <Text style={styles.detailsLabel}>Category</Text>
          <Text style={styles.detailsValue}>{request.category_name ?? '—'}</Text>
        </View>
        {description ? (
          <View style={styles.detailsRow}>
            <Text style={styles.detailsLabel}>Description</Text>
            <Text style={[styles.detailsValue, styles.detailsDesc]}>{description}</Text>
          </View>
        ) : null}
        <View style={styles.detailsRow}>
          <Text style={styles.detailsLabel}>Views</Text>
          <Text style={styles.detailsValue}>{request.total_views ?? 0}</Text>
        </View>
      </View>

      {images.length > 0 ? (
        <View style={styles.imagesBlock}>
          <Text style={styles.sectionTitle}>Images</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.imagesRow}>
            {images.map((img) => (
              <Image
                key={String(img.id)}
                source={{ uri: img.image }}
                style={styles.image}
                resizeMode="cover"
                onError={() => markBroken(img.id)}
                accessibilityLabel={img.alt_text ?? 'Request image'}
              />
            ))}
          </ScrollView>
        </View>
      ) : null}

      {isGuest && request.status === 'open' ? (
        <View style={styles.guestCta}>
          <Text style={styles.guestCtaTitle}>Want to supply this demand?</Text>
          <Text style={styles.guestCtaText}>
            Sign in to submit an offer to the buyer.
          </Text>
          <AppButton
            title="Sign in to Offer"
            fullWidth
            icon="send"
            accessibilityLabel="Sign in to offer on this demand"
            onPress={() => {
              setAuthReturnTo(`/offers/create?buyer_request=${request.id}`)
              router.push('/login')
            }}
          />
        </View>
      ) : null}

      {!isGuest ? (
        <View style={styles.offersBlock}>
        <Text style={styles.sectionTitle}>
          {isSellerView ? `Your Offers (${offers.length})` : `Offers (${offers.length})`}
        </Text>

        {isOwner && (request.status === 'open' || request.status === 'accepted') && offers.length >= 2 ? (
          <AppButton
            title="Compare Offers"
            variant="outline"
            size="sm"
            icon="columns"
            fullWidth
            onPress={() => router.push(`/offers/compare?buyer_request=${request.id}`)}
            style={styles.compareBtn}
            accessibilityLabel="Compare received offers side by side"
          />
        ) : null}

        {selectedNotice ? (
          <DemoNotice
            style={styles.selectedNotice}
            text={`You accepted ${selectedNotice}’s offer. A separate order was created; other pending offers remain open for you to accept or reject.`}
          />
        ) : null}

        {isSellerView ? (
          <View style={styles.sellerCta}>
            <AppButton
              title="Message Buyer"
              variant="outline"
              fullWidth
              icon="message-circle"
              loading={startingChat}
              onPress={handleMessageBuyer}
              accessibilityLabel="Start a chat with this buyer about the demand"
            />
            {actionError && !confirmDelete && !confirmReturn && !selectTarget ? (
              <Text style={styles.ctaError} accessibilityRole="alert">{actionError}</Text>
            ) : null}
            <DemoNotice text={`You have used ${offers.length} of 3 total offer attempts on this demand. Withdrawal or rejection frees your active slot but still uses an attempt.`} />
            {myPendingOffer ? (
              <AppButton
                title="View Your Pending Offer"
                fullWidth
                icon="eye"
                onPress={() => router.push(`/offers/${myPendingOffer.id}`)}
                accessibilityLabel="View your pending offer"
              />
            ) : myAcceptedOffer ? (
              <AppButton
                title="View Your Accepted Offer"
                fullWidth
                icon="check-circle"
                onPress={() => router.push(`/offers/${myAcceptedOffer.id}`)}
                accessibilityLabel="View your accepted offer"
              />
            ) : attemptsExhausted ? (
              <DemoNotice text="You have used all three offer attempts on this demand. Withdrawn, rejected, accepted and expired offers all count." />
            ) : canOffer ? (
              <AppButton
                title="Submit Offer"
                fullWidth
                icon="send"
                onPress={() => router.push(`/offers/create?buyer_request=${request.id}`)}
                accessibilityLabel="Submit an offer on this request"
              />
            ) : request.status !== 'open' ? (
              <DemoNotice text="This request is closed and no longer accepts offers." />
            ) : null}
          </View>
        ) : null}

        {offers.length === 0 ? (
          <View style={styles.offersEmpty}>
            <Feather name="inbox" size={22} color={colors.gray[400]} />
            <Text style={styles.offersEmptyText}>
              {isSellerView ? 'No offers yet. Be the first to submit one.' : 'No offers received yet.'}
            </Text>
          </View>
        ) : (
          offers.map((offer) => (
            <OfferCard
              key={String(offer.id)}
              offer={offer}
              selected={offer.status === 'accepted'}
              onPress={() => router.push(`/offers/${offer.id}`)}
              onAccept={
                isOwner && (request.status === 'open' || request.status === 'accepted') && offer.status === 'pending'
                  ? () => setSelectTarget(offer)
                  : undefined
              }
              acceptLabel="Select Offer"
            />
          ))
        )}
        </View>
      ) : null}

      <ConfirmDialog
        visible={confirmDelete}
        title="Delete Request"
        message="Are you sure you want to delete this request? This cannot be undone."
        confirmLabel="Delete"
        variant="danger"
        loading={acting}
        error={actionError}
        onConfirm={handleDelete}
        onCancel={() => { setConfirmDelete(false); setActionError(null) }}
      />

      <ConfirmDialog
        visible={confirmReturn}
        title="Return to Marketplace"
        message="A new marketplace round begins only after five different sellers are rejected, no pending offers remain, and no offer has been accepted."
        confirmLabel="Return"
        variant="primary"
        loading={acting}
        error={actionError}
        onConfirm={handleReturnToMarketplace}
        onCancel={() => { setConfirmReturn(false); setActionError(null) }}
      />

      <ConfirmDialog
        visible={Boolean(selectTarget)}
        title="Select This Offer"
        message={
          selectTarget
            ? `Accept ${selectTarget.seller_name}’s offer? A separate order and verification-pending escrow will be created. Other pending offers will remain open, and the seller will be notified.`
            : ''
        }
        confirmLabel="Accept Offer"
        variant="success"
        loading={acting}
        error={actionError}
        onConfirm={handleSelectOffer}
        onCancel={() => { setSelectTarget(null); setActionError(null) }}
      />
    </ScreenContainer>
  )
}

const styles = StyleSheet.create({
  badges: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[1],
    marginBottom: spacing[1],
  },
  ownerActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing[1],
    marginBottom: spacing[2],
  },
  ownerAction: {
    flexGrow: 0,
  },
  title: {
    fontFamily,
    fontSize: sizes.lg,
    fontWeight: weights.bold,
    color: colors.secondary,
    lineHeight: 27,
    marginBottom: spacing[2],
  },
  metaGrid: {
    gap: spacing[2],
    marginBottom: spacing[2],
  },
  metaCard: {
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.lg,
    padding: spacing[2],
  },
  metaLabel: {
    fontFamily,
    fontSize: 11,
    fontWeight: weights.bold,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: colors.gray[400],
    marginBottom: 6,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 4,
  },
  metaText: {
    fontFamily,
    fontSize: 13,
    fontWeight: weights.medium,
    color: colors.gray[700],
  },
  metaTextFlex: {
    flex: 1,
    minWidth: 0,
  },
  detailsCard: {
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.lg,
    padding: spacing[2],
    gap: spacing[2],
    marginBottom: spacing[3],
  },
  detailsRow: {
    gap: 4,
  },
  detailsLabel: {
    fontFamily,
    fontSize: 11,
    fontWeight: weights.bold,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: colors.gray[400],
  },
  detailsValue: {
    fontFamily,
    fontSize: 14,
    color: colors.gray[800],
  },
  detailsDesc: {
    lineHeight: 21,
    color: colors.gray[600],
  },
  imagesBlock: {
    marginBottom: spacing[3],
  },
  sectionTitle: {
    fontFamily,
    fontSize: 17,
    fontWeight: weights.bold,
    color: colors.secondary,
    marginBottom: spacing[1],
  },
  imagesRow: {
    gap: spacing[1],
    paddingVertical: 2,
  },
  image: {
    width: 150,
    height: 100,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.gray[100],
  },
  guestCta: {
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.lg,
    padding: spacing[2],
    gap: spacing[1],
    marginBottom: spacing[3],
  },
  guestCtaTitle: {
    fontFamily,
    fontSize: sizes.lg,
    fontWeight: weights.bold,
    color: colors.secondary,
  },
  guestCtaText: {
    fontFamily,
    fontSize: sizes.sm,
    lineHeight: 20,
    color: colors.gray[600],
    marginBottom: spacing[1],
  },
  offersBlock: {
    marginBottom: spacing[3],
  },
  sellerCta: {
    gap: spacing[1],
    marginTop: spacing[1],
    marginBottom: spacing[1],
  },
  ctaError: {
    fontFamily,
    fontSize: sizes.xs,
    color: colors.dangerDark,
  },
  compareBtn: {
    marginTop: spacing[1],
    marginBottom: spacing[1],
  },
  selectedNotice: {
    marginBottom: spacing[1],
  },
  offersEmpty: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.lg,
    paddingVertical: 28,
    marginTop: spacing[2],
  },
  offersEmptyText: {
    fontFamily,
    fontSize: sizes.sm,
    color: colors.gray[500],
  },
})