// Live marketplace handlers backed by the Django REST API.
//
// Every export here mirrors a function that previously lived in
// `services/mock/mockHandlers.js`, so screens can switch imports without
// changing their data contracts. The backend contract (`backend/api_docs.md`
// and the DRF serializers) is the source of truth; nothing here invents an
// endpoint.
//
// Presentation-only fields the API does not expose are derived here, never in
// screens:
// - Offer `seller_id` / `seller_name` (the serializer nests `seller_profile`)
// - Offer `viewer_role` and `buyer_has_accepted` (from the signed-in user)
// - Request `offers_count` (serializer calls it `offer_count`)
// - Order `total_amount` / `escrow_status` (the serializer nests `escrow`)

import { apiClient, unwrapPagination } from './client'
import { getCurrentUser } from './currentUser'
import { DISPUTABLE_ESCROW_STATUSES } from '../../constants/disputes'
import { orderActionPath } from '../../utils/orders'
import { normalizeOffer, normalizeOrder, normalizeRequest } from '../utils/normalize'

function currentUserId() {
  return getCurrentUser()?.id ?? null
}

function toQuery(params) {
  const search = new URLSearchParams()
  Object.entries(params).forEach(([key, value]) => {
    if (value === undefined || value === null || value === '') return
    search.set(key, String(value))
  })
  const text = search.toString()
  return text ? `?${text}` : ''
}

function asList(payload) {
  const list = unwrapPagination(payload)
  return Array.isArray(list) ? list : []
}

async function getList(path, options) {
  return asList(await apiClient.getAllPages(path, options))
}

// ─────────────────────────────────────────────────────────────────────────────
// Categories
// ─────────────────────────────────────────────────────────────────────────────

let categoriesPromise = null

export function fetchCategories() {
  if (!categoriesPromise) {
    categoriesPromise = apiClient
      .get('/categories/')
      .then((payload) => asList(payload))
      .catch((error) => {
        categoriesPromise = null
        throw error
      })
  }
  return categoriesPromise
}

/**
 * The demand search filter expects a numeric category id, while the mobile
 * filter UI works with category names (as the website does). Resolve a name,
 * slug or numeric id to the id the API accepts.
 */
async function resolveCategoryId(value) {
  if (value === undefined || value === null || value === '') return undefined
  const text = String(value).trim()
  if (!text) return undefined
  if (/^\d+$/.test(text)) return text
  const categories = await fetchCategories().catch(() => [])
  const match = categories.find(
    (category) => category.name === text || category.slug === text
  )
  return match?.id
}

function postedTimeToDate(postedTime) {
  if (!postedTime) return undefined
  const now = new Date()
  if (postedTime === 'today') {
    const start = new Date(now)
    start.setHours(0, 0, 0, 0)
    return start.toISOString()
  }
  if (postedTime === 'week') return new Date(now.getTime() - 7 * 86400000).toISOString()
  if (postedTime === 'month') return new Date(now.getTime() - 30 * 86400000).toISOString()
  return undefined
}

// `sortBy` is a presentation concept; map it onto the endpoint's `ordering`.
const ORDERING = {
  newest: '-created_at',
  oldest: 'created_at',
  offers: '-offer_count',
  budget_high: '-budget',
  budget_low: 'budget',
}
const DISCOVERY_FEED_PAGE_SIZE = 20
const DISCOVERY_FEED_MAX_PAGES = 25

// ─────────────────────────────────────────────────────────────────────────────
// Requests (demands)
// ─────────────────────────────────────────────────────────────────────────────

function decorateRequest(raw = {}) {
  return normalizeRequest(raw)
}

async function demandQuery(filters = {}) {
  const q = String(filters.search ?? '').trim()
  const categoryId = await resolveCategoryId(filters.category)
  const params = {
    q,
    category: categoryId,
    location: filters.location ? String(filters.location).trim() : undefined,
    budget_min: filters.budgetMin === '' ? undefined : filters.budgetMin,
    budget_max: filters.budgetMax === '' ? undefined : filters.budgetMax,
    urgency: filters.urgency && filters.urgency !== 'any' ? filters.urgency : undefined,
    date_from: postedTimeToDate(filters.postedTime),
  }
  return { params, q }
}

/**
 * Public demand feed (`/demands/search/`). The endpoint applies the backend's
 * own visibility rules (open, public, moderation-approved) and supports the
 * filters the mobile UI exposes.
 */
export async function fetchRequests(filters = {}) {
  const { params, q } = await demandQuery(filters)
  const ordering = ORDERING[filters.sortBy]
  // With a query but no explicit sort, leave ordering off so the backend's
  // relevance ranking applies.
  if (ordering && !(q && filters.sortBy === 'newest')) params.ordering = ordering
  const list = await getList(`/demands/search/${toQuery(params)}`)
  return list.map(decorateRequest)
}

export async function fetchDemandFeed(filters = {}) {
  const { params, q } = await demandQuery(filters)
  const tab = filters.tab || 'for-you'
  const ordering = tab === 'latest'
    ? ({ oldest: 'created_at', offers: '-offer_count' })[filters.sortBy]
    : undefined
  const items = []
  let feedEnabled = true

  for (let page = 1; page <= DISCOVERY_FEED_MAX_PAGES; page += 1) {
    const query = {
      tab,
      page,
      page_size: DISCOVERY_FEED_PAGE_SIZE,
      category: params.category,
      location: params.location,
      search: q,
      ordering,
    }
    const payload = await apiClient.get(`/discovery/feed/${toQuery(query)}`)

    if (Array.isArray(payload)) {
      items.push(...payload)
      break
    }
    if (!Array.isArray(payload?.results)) {
      throw new Error('The demand feed returned an unexpected response.')
    }

    if (page === 1) feedEnabled = payload.feed_enabled !== false
    items.push(...payload.results)
    if (!payload.next) break
    if (page === DISCOVERY_FEED_MAX_PAGES) {
      throw new Error('The demand feed has too many pages to load at once.')
    }
  }

  return {
    items: items.map(decorateRequest),
    feedEnabled,
  }
}

export function searchRequests(query, filters = {}) {
  return fetchRequests({ ...filters, search: filters.search || query })
}

export async function fetchRequestById(id) {
  return decorateRequest(await apiClient.get(`/buyer-requests/${id}/`))
}

export async function fetchOffersForRequest(requestId, { mineOnly = false } = {}) {
  const list = await getList(`/buyer-requests/${requestId}/offers/`)
  const offers = list.map(decorateOffer)
  if (!mineOnly) return offers
  const viewerId = currentUserId()
  return offers.filter((offer) => offer.seller_id === viewerId)
}

// ─────────────────────────────────────────────────────────────────────────────
// Offers
// ─────────────────────────────────────────────────────────────────────────────

function sellerProfileName(profile = {}) {
  return (
    profile.business_name ||
    [profile.first_name, profile.last_name].filter(Boolean).join(' ') ||
    profile.email ||
    'Seller'
  )
}

function decorateOffer(raw = {}) {
  const profile = raw.seller_profile ?? {}
  const sellerId = profile.id ?? raw.seller_id ?? null
  const base = normalizeOffer({
    ...raw,
    seller_id: sellerId,
    seller_name: sellerProfileName(profile),
  })
  const viewerId = currentUserId()
  return {
    ...base,
    seller_profile: profile,
    seller_id: sellerId,
    seller_name: sellerProfileName(profile),
    viewer_role: viewerId !== null && sellerId === viewerId ? 'seller' : 'buyer',
  }
}

export async function fetchMyOffers() {
  const list = await getList('/offers/')
  return list
    .map(decorateOffer)
    .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
}

export async function fetchOfferById(id) {
  return decorateOffer(await apiClient.get(`/offers/${id}/`))
}

/**
 * A single offer plus the linked request's status, for the role-aware offer
 * detail screen. The API only lets a party (seller or request owner) read it.
 */
export async function fetchOfferDetail(id) {
  const offer = await fetchOfferById(id)
  let request = null
  if (offer.buyer_request) {
    request = await fetchRequestById(offer.buyer_request).catch(() => null)
  }
  return {
    ...offer,
    buyer_request_status: request?.status ?? null,
    buyer_has_accepted: request?.has_accepted_offer ?? request?.status === 'accepted',
  }
}

export async function createOffer(buyerRequestId, payload = {}) {
  const body = {
    message: payload.message ?? '',
    warranty_info: payload.warranty_info ?? '',
  }
  if (payload.offered_price !== undefined && payload.offered_price !== '') {
    body.offered_price = payload.offered_price
  }
  if (payload.delivery_days !== undefined && payload.delivery_days !== '') {
    body.delivery_days = Number(payload.delivery_days)
  }
  return decorateOffer(
    await apiClient.post(`/buyer-requests/${buyerRequestId}/offers/`, body)
  )
}

export async function updateOffer(id, patch = {}) {
  const body = {}
  ;['offered_price', 'message', 'delivery_days', 'warranty_info'].forEach((key) => {
    if (patch[key] !== undefined) {
      body[key] = key === 'delivery_days' ? Number(patch[key]) : patch[key]
    }
  })
  return decorateOffer(await apiClient.patch(`/offers/${id}/`, body))
}

/**
 * Withdraw a pending offer. The endpoint replies with
 * `{ offer, buyer_request }`, matching the shape screens already expect.
 */
export async function withdrawOffer(id) {
  const data = await apiClient.post(`/offers/${id}/withdraw/`)
  return {
    offer: decorateOffer(data?.offer ?? {}),
    buyerRequest: data?.buyer_request ? decorateRequest(data.buyer_request) : null,
  }
}

/**
 * Accept a pending offer. This is the real backend action: it creates the
 * Order and Escrow, starts verification, opens a conversation and notifies
 * both parties. The response only carries the offer, so the request is
 * re-fetched for callers that render its new status.
 */
export async function acceptOffer(offerId) {
  const offer = decorateOffer(await apiClient.post(`/offers/${offerId}/accept/`))
  let buyerRequest = null
  if (offer.buyer_request) {
    buyerRequest = await fetchRequestById(offer.buyer_request).catch(() => null)
  }
  return { offer, buyerRequest }
}

// ─────────────────────────────────────────────────────────────────────────────
// Owner ("My Posts")
// ─────────────────────────────────────────────────────────────────────────────

export async function fetchMyRequests() {
  const list = await getList('/buyer-requests/?buyer=me')
  return list
    .map(decorateRequest)
    .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
}

export async function createMyRequest(payload = {}) {
  const categoryId = await resolveCategoryId(payload.category)
  if (!categoryId) {
    throw new Error('Choose a category before posting your demand.')
  }
  const body = {
    title: payload.title ?? '',
    description: payload.description ?? '',
    category: categoryId,
    budget: payload.budget ?? '',
    quantity: Number(payload.quantity ?? 1),
    location: payload.location ?? '',
    urgency: payload.urgency ?? 'medium',
    category_attribute_values: payload.category_attribute_values ?? {},
  }
  return decorateRequest(await apiClient.post('/buyer-requests/', body))
}

export async function updateMyRequest(id, patch = {}) {
  const body = {}
  ;['title', 'description', 'budget', 'quantity', 'location', 'urgency'].forEach((key) => {
    if (patch[key] !== undefined) body[key] = patch[key]
  })
  if (patch.category_attribute_values !== undefined) {
    body.category_attribute_values = patch.category_attribute_values
  }
  if (patch.category !== undefined) {
    body.category = await resolveCategoryId(patch.category)
  }
  return decorateRequest(await apiClient.patch(`/buyer-requests/${id}/`, body))
}

export async function deleteMyRequest(id) {
  await apiClient.delete(`/buyer-requests/${id}/`)
  return true
}

/**
 * Pause / unpause a listing by flipping the request's own `is_public` flag
 * (the website's Pause button). The current value is read first because the
 * caller only passes the request id.
 */
export async function toggleMyRequestPause(id) {
  const request = await fetchRequestById(id)
  const updated = await apiClient.patch(`/buyer-requests/${id}/`, {
    is_public: !request.is_public,
  })
  return decorateRequest(updated)
}

export async function returnToMarketplace(id) {
  return decorateRequest(
    await apiClient.post(`/buyer-requests/${id}/return-to-marketplace/`)
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// Dashboard summary
// ─────────────────────────────────────────────────────────────────────────────

function countBy(list, key, statuses) {
  return statuses.reduce((acc, status) => {
    acc[status] = list.filter((item) => (item[key] ?? 'pending') === status).length
    return acc
  }, {})
}

/**
 * `/dashboard/stats/` provides request/offer/order/wallet aggregates but not
 * the per-status breakdowns the mobile dashboard renders. Those are derived
 * from the viewer's own requests, the viewer's submitted offers and the offers
 * received on their requests — one list call each (`/offers/?role=buyer` for
 * the last), avoiding an N+1 fetch per request.
 */
export async function fetchDashboardSummary() {
  const [stats, myRequests, myOffers, receivedOffers] = await Promise.all([
    apiClient.get('/dashboard/stats/'),
    getList('/buyer-requests/?buyer=me'),
    getList('/offers/'),
    getList('/offers/?role=buyer'),
  ])

  const requests = myRequests.map(decorateRequest)
  const offers = myOffers.map(decorateOffer)
  const received = receivedOffers.map(decorateOffer)

  return {
    ...stats,
    buyer: {
      active_requests:
        stats?.buyer?.active_requests ??
        requests.filter((r) => r.status === 'open' || r.status === 'matched').length,
      offers_received: stats?.buyer?.offers_received ?? received.length,
      pending_offers: received.filter((offer) => offer.status === 'pending').length,
      request_statuses: countBy(requests, 'status', ['open', 'matched', 'accepted', 'cancelled']),
      offer_statuses: countBy(received, 'status', [
        'pending',
        'accepted',
        'rejected',
        'withdrawn',
        'expired',
      ]),
    },
    seller: {
      total_offers: stats?.seller?.total_offers ?? offers.length,
      pending_offers: offers.filter((offer) => offer.status === 'pending').length,
      accepted_offers:
        stats?.seller?.accepted_offers ??
        offers.filter((offer) => offer.status === 'accepted').length,
      offer_statuses: countBy(offers, 'status', [
        'pending',
        'accepted',
        'rejected',
        'withdrawn',
        'expired',
      ]),
    },
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Orders
// ─────────────────────────────────────────────────────────────────────────────

function userWithName(user = {}) {
  const name =
    [user.first_name, user.last_name].filter(Boolean).join(' ') ||
    user.username ||
    user.email ||
    'User'
  return { ...user, name }
}

function decorateOrder(raw = {}) {
  const escrow = raw.escrow ?? null
  const base = normalizeOrder({
    ...raw,
    buyer: userWithName(raw.buyer ?? {}),
    seller: userWithName(raw.seller ?? {}),
    escrow,
    escrow_status: escrow?.status ?? null,
    total_amount: escrow?.amount ?? raw.total_amount ?? raw.amount ?? '',
  })
  const viewerId = currentUserId()
  const viewerRole =
    viewerId !== null && base.buyer?.id === viewerId
      ? 'buyer'
      : viewerId !== null && base.seller?.id === viewerId
        ? 'seller'
        : 'buyer'
  return {
    ...base,
    escrow,
    escrow_status: escrow?.status ?? null,
    total_amount: escrow?.amount ?? base.total_amount ?? '',
    // The order serializer does not carry the offer's delivery window; screens
    // treat a null value as "not shown".
    delivery_days: null,
    viewer_role: viewerRole,
  }
}

export async function fetchOrders({ role } = {}) {
  const list = await getList('/orders/')
  const viewerId = currentUserId()
  const isSellerView = role === 'seller'
  return list
    .map(decorateOrder)
    .filter((order) =>
      isSellerView ? order.seller?.id === viewerId : order.buyer?.id === viewerId
    )
    .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
}

export async function fetchOrderDetail(id) {
  return decorateOrder(await apiClient.get(`/orders/${id}/`))
}

// Escrow lifecycle steps. Each is a POST with no body that returns the updated
// order, so callers replace their local order with the response rather than
// guessing the next state. Paths and state rules live in `utils/orders`.
export async function runOrderAction(orderId, actionKey) {
  const suffix = orderActionPath(actionKey)
  if (!suffix) throw new Error(`Unknown order action: ${actionKey}`)
  return decorateOrder(await apiClient.post(`/orders/${orderId}/${suffix}/`))
}

// Buyer-maintained delivery details. The backend only accepts this while the
// order is `pending_payment`, and OrderUpdateView answers with the write
// serializer (`{ shipping_address, notes }`) rather than the full order, so
// callers merge these fields into the order they already hold.
export async function updateOrderDetails(id, { shipping_address, notes }) {
  return apiClient.patch(`/orders/${id}/update/`, { shipping_address, notes })
}

// Buyer -> seller reviews live at /reviews/, seller -> buyer reviews at
// /buyer-reviews/. The API derives the counterparty from the order and rejects
// incomplete orders, unfinalised escrows and duplicate reviews, so the client
// only sends the ratings and copy.
export async function submitOrderReview({ order, target = 'seller', ratings, title, comment = '' }) {
  const path = target === 'buyer' ? '/buyer-reviews/' : '/reviews/'
  return apiClient.post(path, {
    order,
    ...ratings,
    title: String(title).trim(),
    comment: String(comment).trim(),
  })
}

// ─────────────────────────────────────────────────────────────────────────────
// Notifications
// ─────────────────────────────────────────────────────────────────────────────

export async function fetchNotifications() {
  const list = await getList('/notifications/')
  return list.sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
}

export async function fetchNotificationById(id) {
  return apiClient.get(`/notifications/${id}/`)
}

export async function markNotificationRead(id) {
  await apiClient.post(`/notifications/${id}/read/`)
  return true
}

export async function markAllNotificationsRead() {
  return apiClient.post('/notifications/mark-all-read/')
}

export async function deleteNotification(id) {
  await apiClient.delete(`/notifications/${id}/delete/`)
  return true
}

export async function fetchUnreadNotificationCount() {
  const payload = await apiClient.get('/notifications/unread-count/')
  return Number(payload?.count ?? 0)
}

// ─────────────────────────────────────────────────────────────────────────────
// Wallet
// ─────────────────────────────────────────────────────────────────────────────

export async function fetchWallet() {
  return apiClient.get('/wallet/')
}

/**
 * Start a Paystack deposit. The API returns
 * `{ authorization_url, reference, access_code }`; open `authorization_url`
 * in a browser, then confirm with `verifyWalletDeposit(reference)`.
 * Amount stays a decimal string (AGENTS §13).
 *
 * `returnUrl` is the app deep link Paystack's callback should hand the browser
 * back to (`mobile://wallet`, or the Expo Go `exp://.../--/wallet` URL). The
 * server validates it and stores it on the pending deposit; website checkouts
 * omit it.
 */
export async function initializeWalletDeposit(amount, returnUrl) {
  const body = { amount: String(amount) }
  if (returnUrl) body.return_url = returnUrl
  return apiClient.post('/wallet/deposit/', body)
}

/**
 * Confirm a deposit and credit the wallet. Idempotent: re-checking a completed
 * reference returns the wallet without crediting twice. A 400 means Paystack
 * has not confirmed the payment (or it failed) and the wallet is unchanged.
 */
export async function verifyWalletDeposit(reference) {
  return apiClient.post('/wallet/verify/', { reference })
}

/** Send money to a Nigerian bank account via Paystack. */
export async function withdrawFromWallet({
  amount,
  bankCode,
  accountNumber,
  accountName,
  idempotencyKey,
}) {
  const body = {
    amount: String(amount),
    bank_code: bankCode,
    account_number: accountNumber,
    account_name: accountName,
  }
  if (idempotencyKey) body.idempotency_key = idempotencyKey
  return apiClient.post('/wallet/withdraw/', body)
}

export async function fetchWalletTransactionPage(page = 1, pageSize = 10) {
  const payload = await apiClient.get(
    `/transactions/${toQuery({ page, page_size: pageSize })}`
  )
  const items = asList(payload)
  return {
    items,
    count: Array.isArray(payload) ? items.length : Number(payload?.count ?? items.length),
    next: Array.isArray(payload) ? null : payload?.next,
    previous: Array.isArray(payload) ? null : payload?.previous,
  }
}

export async function fetchWalletPendingDeposit() {
  const payload = await apiClient.get(
    `/transactions/${toQuery({
      type: 'deposit',
      status: 'pending',
      page: 1,
      page_size: 1,
    })}`
  )
  return asList(payload)[0] ?? null
}

export async function fetchWalletChartTransactions() {
  return asList(
    await apiClient.get(`/transactions/${toQuery({ page_size: 500 })}`)
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// Disputes
// ─────────────────────────────────────────────────────────────────────────────

export async function fetchDisputes() {
  const disputes = await getList('/disputes/')
  return Promise.all(disputes.map(async (dispute) => {
    try {
      const order = await fetchOrderDetail(dispute.order)
      return {
        ...dispute,
        buyer_request_title: order.buyer_request_title || order.title || '',
      }
    } catch {
      return { ...dispute, buyer_request_title: '' }
    }
  }))
}

export async function fetchDisputeById(id) {
  const dispute = await apiClient.get(`/disputes/${id}/`)
  const order = await fetchOrderDetail(dispute.order)
  return {
    ...dispute,
    buyer_request_title: order.buyer_request_title || order.title || '',
  }
}

/**
 * Orders that can still be disputed (buyer or seller side).
 *
 * `POST /disputes/` rejects completed/cancelled orders and any escrow that is
 * not awaiting verification, funded or locked, so offering only those orders
 * avoids a guaranteed 400.
 */
export async function fetchDisputableOrders() {
  const list = await getList('/orders/')
  return list
    .map(decorateOrder)
    .filter(
      (order) =>
        DISPUTABLE_ESCROW_STATUSES.includes(order.escrow_status) &&
        !['completed', 'cancelled', 'refunded'].includes(order.status)
    )
    .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
}

/** Open a dispute. `order` is the numeric order id. */
export async function createDispute({ order, reason, description }) {
  return apiClient.post('/disputes/', {
    order: Number(order),
    reason: String(reason ?? '').trim(),
    description: String(description ?? '').trim(),
  })
}

/**
 * Upload one evidence file as `multipart/form-data`.
 *
 * `file` comes from expo-image-picker / expo-document-picker; `apiClient.upload`
 * streams it with the native uploader on a phone and sends a real `File` on web.
 */
export async function uploadDisputeEvidence(disputeId, file, description = '') {
  return apiClient.upload(`/disputes/${disputeId}/evidence/`, {
    field: 'file',
    file,
    parameters: description ? { description } : undefined,
  })
}

/** Delete an evidence file owned by the signed-in user. */
export async function deleteDisputeEvidence(evidenceId) {
  return apiClient.delete(`/dispute-evidence/${evidenceId}/`)
}

// ─────────────────────────────────────────────────────────────────────────────
// Uploads — avatar, buyer-request images, offer attachments
//
// All three endpoints are `multipart/form-data`. Only the storage layer is
// skipped here: the backend still enforces ownership (request owner / offer
// seller), the open/pending status rules and the image validation.
// ─────────────────────────────────────────────────────────────────────────────

/** Upload or replace the signed-in user's avatar. Returns the updated user. */
export async function uploadAvatar(file) {
  return apiClient.upload('/auth/profile/avatar/', { field: 'avatar', file })
}

/** Attach one photo to a buyer request. Owner + open request only. */
export async function uploadRequestImage(requestId, file, altText = '') {
  return apiClient.upload(`/buyer-requests/${requestId}/images/`, {
    field: 'image',
    file,
    parameters: altText ? { alt_text: String(altText).slice(0, 150) } : undefined,
  })
}

/** Delete one photo from a buyer request. Owner only. */
export async function deleteRequestImage(imageId) {
  return apiClient.delete(`/buyer-request-images/${imageId}/`)
}

/** Attach one file to a pending offer. Seller only. */
export async function uploadOfferAttachment(offerId, file, description = '') {
  return apiClient.upload(`/offers/${offerId}/attachments/`, {
    field: 'file',
    file,
    parameters: description
      ? { description: String(description).slice(0, 255) }
      : undefined,
  })
}

/** Delete one offer attachment. Seller only. */
export async function deleteOfferAttachment(attachmentId) {
  return apiClient.delete(`/offer-attachments/${attachmentId}/`)
}

/**
 * Upload a list of staged files in order, removing each item from `onUploaded`
 * as it succeeds. The first failure stops the loop, so a retry never duplicates
 * the files that already went through.
 *
 * Returns the number of files that were uploaded before any failure.
 */
export async function uploadStagedFiles(files, upload, { onUploaded } = {}) {
  let uploaded = 0
  for (const file of files) {
    await upload(file)
    uploaded += 1
    onUploaded?.(file, uploaded)
  }
  return uploaded
}

// ─────────────────────────────────────────────────────────────────────────────
// Public profiles
// ─────────────────────────────────────────────────────────────────────────────

export async function toggleFollowUser(userId) {
  return apiClient.post('/follows/toggle/', { user_id: userId })
}

export async function fetchSellerProfile(id) {
  return apiClient.get(`/sellers/${id}/profile/`)
}

export async function fetchBuyerProfile(id) {
  return apiClient.get(`/buyers/${id}/profile/`)
}

export async function fetchProfileReviews(id, kind = 'seller') {
  const path =
    kind === 'buyer' ? `/buyers/${id}/reviews/` : `/sellers/${id}/reviews/`
  return getList(path)
}
