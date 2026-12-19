// DEMO mock handlers — local marketplace discovery logic (AGENTS §9).
//
// These functions simulate the website's service layer (buyerRequestService,
// searchService, categoryService offersService) purely in memory so every
// screen shows loading/error/empty states the way the real API will later.
// They resolve on a microtask with no artificial delay (AGENTS §18) and never
// talk to a network. Replace one function at a time with the API service when
// the Django backend is connected.
//
// Money: budget/price are decimal strings. Filters only compare parsed
// numbers for range checks/ordering — never for an authoritative financial
// result (AGENTS §13).

import {
  CURRENT_DEMO_BUYER,
  CURRENT_DEMO_SELLER,
  DEMO_CATEGORIES,
  DEMO_CONVERSATIONS,
  DEMO_DISPUTES,
  DEMO_MESSAGES,
  DEMO_NOTIFICATIONS,
  DEMO_OFFERS,
  DEMO_OFFERS_BY_REQUEST,
  DEMO_ORDERS,
  DEMO_PROFILES,
  DEMO_REQUESTS,
  DEMO_REVIEWS,
  DEMO_VIEWERS,
  DEMO_WALLET,
  DEMO_WALLET_TRANSACTIONS,
} from './mockData'
import { normalizeOffer, normalizeOrder, normalizeRequest } from '../utils/normalize'

// Normalize a request to the canonical shape (category_name/budget/images/…)
// and fill derived offer counts from the demo offers so cards show real values.
function toRequestView(request) {
  const normalized = normalizeRequest(request)
  const offers = DEMO_OFFERS_BY_REQUEST[normalized.id] ?? []
  const active = offers.filter((o) => (o.status ?? 'pending') !== 'withdrawn')
  return {
    ...normalized,
    offers_count: request.offers_count ?? active.length,
    has_new_offers: request.has_new_offers ?? active.some((o) => (o.status ?? 'pending') === 'pending'),
  }
}

export function fetchCategories() {
  return Promise.resolve(
    DEMO_CATEGORIES
      .map((category) => ({ ...category }))
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }))
  )
}

/**
 * Fetch all open demands with real local filtering + sorting.
 * @param {object} filters
 * @param {string} [filters.search]        matches title, category or location
 * @param {string} [filters.category]      exact category name
 * @param {string} [filters.location]      substring of location
 * @param {string|number} [filters.budgetMin] min budget range
 * @param {string|number} [filters.budgetMax] max budget range
 * @param {string} [filters.urgency]       exact urgency
 * @param {string} [filters.postedTime]    'today' | 'week' | 'month' | ''
 * @param {string} [filters.sortBy]        'newest' | 'oldest' | 'offers'
 * @returns {Promise<object[]>}
 */
export function fetchRequests(filters = {}) {
  const {
    search: searchQ = '',
    category = '',
    location = '',
    budgetMin = '',
    budgetMax = '',
    urgency = '',
    postedTime = '',
    sortBy = 'newest',
  } = filters

  const q = String(searchQ).trim().toLowerCase()
  const min = budgetMin === '' ? null : Number(budgetMin)
  const max = budgetMax === '' ? null : Number(budgetMax)

  let results = DEMO_REQUESTS.map(toRequestView).filter((request) => {
    // Public demands feed mirrors the backend list endpoint: only OPEN and
    // not-hidden requests are discoverable (status=open, is_public filters).
    if (request.status !== 'open' || request.is_public === false) return false
    if (q) {
      const haystack = `${request.title} ${request.category_name} ${request.location}`.toLowerCase()
      if (!haystack.includes(q)) return false
    }
    if (category && request.category_name !== category) return false
    if (location && !request.location.toLowerCase().includes(location.toLowerCase())) return false
    if (min !== null && Number(request.budget) < min) return false
    if (max !== null && Number(request.budget) > max) return false
    if (urgency && request.urgency !== urgency) return false
    if (postedTime === 'today') {
      const startOfToday = new Date(); startOfToday.setHours(0, 0, 0, 0)
      if (new Date(request.created_at) < startOfToday) return false
    }
    if (postedTime === 'week' && new Date(request.created_at) < new Date(Date.now() - 7 * 86400000)) return false
    if (postedTime === 'month' && new Date(request.created_at) < new Date(Date.now() - 30 * 86400000)) return false
    return true
  })

  results = [...results].sort((a, b) => {
    if (sortBy === 'oldest') return new Date(a.created_at) - new Date(b.created_at)
    if (sortBy === 'offers') return (b.offers_count ?? 0) - (a.offers_count ?? 0)
    return new Date(b.created_at) - new Date(a.created_at)
  })

  return Promise.resolve(results)
}

/**
 * Search across demands (website's /search) with the same local filters.
 * For the demo, "relevance" uses the default newest ordering.
 */
export function searchRequests(query, filters = {}) {
  return fetchRequests({ ...filters, search: filters.search || query, sortBy: filters.sortBy || 'newest' })
}

export function fetchRequestById(id) {
  const mine = getMyRequestsSeed().find((r) => r.id === String(id))
  const request = mine ?? DEMO_REQUESTS.find((r) => r.id === String(id))
  if (!request) return Promise.reject(new Error('Request not found'))
  return Promise.resolve(toRequestView(request))
}

/**
 * Offers received on a request. Read-only in this phase — no accept/reject
 * or order creation exists yet.
 *
 * Mirrors the backend visibility rules (BuyerRequestOfferListCreateView):
 * the buyer/owner sees every non-withdrawn offer; a seller only ever sees
 * their own offers on the request (`mineOnly`).
 */
export function fetchOffersForRequest(requestId, { mineOnly = false } = {}) {
  const offers = DEMO_OFFERS_BY_REQUEST[requestId] ?? []
  const visible = mineOnly
    ? offers.filter((o) => o.seller_id === CURRENT_DEMO_SELLER.id)
    : offers.filter((o) => (o.status ?? 'pending') !== 'withdrawn')
  return Promise.resolve(visible.map(normalizeSellerOffer))
}

// ─────────────────────────────────────────────────────────────────────────────
// Seller ("My Offers") simulation.
//
// Mirrors the website's offersService. `CURRENT_DEMO_SELLER` owns a subset of
// DEMO_OFFERS (seller_id: 201); created offers are added to that seed and to
// the shared DEMO_OFFERS list so request-detail views stay consistent.
// Mutations are LOCAL ONLY (AGENTS §9) — nothing is transmitted to a buyer or
// persisted remotely. The backend's wallet/contact-access gate is intentionally
// not simulated (no payments this phase); the demo seller is assumed to have
// contact access.
// ─────────────────────────────────────────────────────────────────────────────

let myOffersCache = null
let nextOfferId = 300

function getMyOffersSeed() {
  if (myOffersCache) return myOffersCache
  myOffersCache = DEMO_OFFERS.filter((o) => o.seller_id === CURRENT_DEMO_SELLER.id)
  return myOffersCache
}

// Fill presentation fields derived from the linked request (the backend
// OfferSerializer exposes `buyer_request_title` / `buyer_request_image`).
function normalizeSellerOffer(offer) {
  const base = normalizeOffer(offer)
  const request = DEMO_REQUESTS.find((r) => r.id === String(base.buyer_request))
  const req = request ? normalizeRequest(request) : null
  return {
    ...base,
    buyer_request_title: base.buyer_request_title ?? offer.request_title ?? req?.title ?? null,
    buyer_request_image: req?.images?.[0]?.image ?? base.buyer_request_image ?? null,
  }
}

export function fetchMyOffers() {
  return Promise.resolve(
    getMyOffersSeed().map(normalizeSellerOffer).sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
  )
}

export function fetchOfferById(id) {
  const offer = DEMO_OFFERS.find((o) => o.id === String(id))
  if (!offer || offer.seller_id !== CURRENT_DEMO_SELLER.id) {
    return Promise.reject(new Error('Offer not found'))
  }
  return Promise.resolve(normalizeSellerOffer(offer))
}

/**
 * Fetch a single offer for display to either party: the seller who submitted
 * it, or the buyer who owns the linked request. Used by the role-aware offer
 * detail screen. Does NOT grant accept/seller rights — callers decide actions
 * from the offer's own status and the linked request's ownership.
 */
export function fetchOfferDetail(id) {
  const offer = DEMO_OFFERS.find((o) => o.id === String(id))
  if (!offer) return Promise.reject(new Error('Offer not found'))
  const norm = normalizeOffer(offer)
  const request = DEMO_REQUESTS.find((r) => r.id === String(norm.buyer_request))
  const isSellerOwner = offer.seller_id === CURRENT_DEMO_SELLER.id
  const isBuyerOwner = request?.buyer_id === CURRENT_DEMO_BUYER.id
  if (!isSellerOwner && !isBuyerOwner) return Promise.reject(new Error('Offer not found'))
  const requestOffers = DEMO_OFFERS_BY_REQUEST[norm.buyer_request] ?? []
  return Promise.resolve({
    ...normalizeSellerOffer(offer),
    viewer_role: isSellerOwner ? 'seller' : 'buyer',
    buyer_request_status: request?.status ?? null,
    buyer_has_accepted: requestOffers.some((o) => o.status === 'accepted'),
  })
}

/**
 * Locally submit an offer on a buyer request, mirroring the backend
 * `BuyerRequestOfferListCreateView.perform_create` rules (minus the wallet /
 * contact-access gate, which is a payment concern out of scope this phase).
 */
export function createOffer(buyerRequestId, payload = {}) {
  const request = DEMO_REQUESTS.find((r) => r.id === String(buyerRequestId))
  if (!request) return Promise.reject(new Error('Request not found'))
  if (request.buyer_id === CURRENT_DEMO_SELLER.id) {
    return Promise.reject(new Error('Sellers cannot offer on their own buyer requests.'))
  }
  if (request.status !== 'open') {
    return Promise.reject(new Error('Offers can only be submitted to open buyer requests.'))
  }
  if (request.is_public === false) {
    return Promise.reject(new Error('This listing is currently in a private negotiation.'))
  }
  const myAttempts = getMyOffersSeed().filter((o) => normalizeOffer(o).buyer_request === String(buyerRequestId))
  if (myAttempts.some((o) => o.status === 'pending')) {
    return Promise.reject(new Error('You already have a pending offer for this request.'))
  }
  if (myAttempts.length >= 3) {
    return Promise.reject(new Error('You have exhausted your offer attempts (max 3) for this request.'))
  }

  const created = {
    id: `demo-offer-${nextOfferId++}`,
    buyer_request: String(buyerRequestId),
    seller_id: CURRENT_DEMO_SELLER.id,
    seller_name: CURRENT_DEMO_SELLER.business_name,
    offered_price: payload.offered_price ?? '',
    delivery_days: Number(payload.delivery_days),
    warranty_info: payload.warranty_info ?? '',
    message: payload.message ?? '',
    status: 'pending',
    moderation_status: 'pending_review',
    created_at: new Date().toISOString(),
  }
  getMyOffersSeed().unshift(created)
  DEMO_OFFERS.push(created)
  ;(DEMO_OFFERS_BY_REQUEST[created.buyer_request] ??= []).push(created)
  return Promise.resolve(normalizeSellerOffer(created))
}

export function updateOffer(id, patch = {}) {
  const found = DEMO_OFFERS.find((o) => o.id === String(id))
  if (!found || found.seller_id !== CURRENT_DEMO_SELLER.id) {
    return Promise.reject(new Error('Offer not found'))
  }
  if (found.status !== 'pending') {
    return Promise.reject(new Error('Only pending offers can be updated.'))
  }
  const request = DEMO_REQUESTS.find((r) => r.id === found.buyer_request)
  if (request && request.status !== 'open') {
    return Promise.reject(new Error('Offers can only be updated while the buyer request is open.'))
  }
  const allowed = ['offered_price', 'message', 'delivery_days', 'warranty_info']
  allowed.forEach((key) => {
    if (patch[key] !== undefined) found[key] = key === 'delivery_days' ? Number(patch[key]) : patch[key]
  })
  return Promise.resolve(normalizeSellerOffer(found))
}

/**
 * Withdraw a pending offer (website's OfferWithdrawView): pending-only, and if
 * no pending/accepted offers remain on the request, the listing is reopened to
 * the marketplace.
 */
export function withdrawOffer(id) {
  const found = DEMO_OFFERS.find((o) => o.id === String(id))
  if (!found || found.seller_id !== CURRENT_DEMO_SELLER.id) {
    return Promise.reject(new Error('Only the seller who submitted the offer can withdraw it.'))
  }
  if (found.status !== 'pending') {
    return Promise.reject(new Error('Only pending offers can be withdrawn.'))
  }
  found.status = 'withdrawn'
  found.updated_at = new Date().toISOString()

  const request = DEMO_REQUESTS.find((r) => r.id === found.buyer_request)
  const stillActive = (DEMO_OFFERS_BY_REQUEST[found.buyer_request] ?? []).some((o) =>
    (o.id !== found.id) && ['pending', 'accepted'].includes(o.status)
  )
  if (request && !stillActive) {
    request.is_public = true
    request.negotiation_status = 'open'
  }
  return Promise.resolve({
    offer: normalizeSellerOffer(found),
    buyerRequest: request ? normalizeOwnerRequest(request) : null,
  })
}

// ─────────────────────────────────────────────────────────────────────────────
// Owner ("My Posts") simulation.
//
// Sits on top of the DEMO_REQUESTS seed so requests the buyer 101 owns (and
// any created/edited copies) are shared with the rest of the app. Mutations
// are LOCAL ONLY — they mutate the in-memory arrays and are never persisted
// or reported to a server (AGENTS §9 simulated actions).
// ─────────────────────────────────────────────────────────────────────────────

let myRequestsCache = null
let nextRequestId = 200

function getMyRequestsSeed() {
  if (myRequestsCache) return myRequestsCache
  myRequestsCache = DEMO_REQUESTS.filter((r) => r.buyer_id === CURRENT_DEMO_BUYER.id)
  return myRequestsCache
}

// Fill the owner-specific presentation fields when a request omits them,
// mirroring the website's OwnerPostCard defaults.
function normalizeOwnerRequest(request) {
  const base = toRequestView(request)
  const offerCount = base.offer_count ?? base.offers_count ?? 0
  const pending = base.pending_offers ?? 0
  return {
    ...base,
    offer_count: offerCount,
    active_offers: base.active_offers ?? Math.max(0, offerCount - pending),
    pending_offers: pending,
    converted_offers:
      base.converted_offers ?? (base.status === 'accepted' ? 1 : 0),
    is_public: base.is_public !== false,
    negotiation_status: base.negotiation_status ?? 'open',
  }
}

export function fetchMyRequests() {
  return Promise.resolve(getMyRequestsSeed().map(normalizeOwnerRequest))
}

/**
 * Locally create a buyer request on the demo owner's behalf. It becomes an
 * `open` + public listing with `moderation_status: 'pending_review'`. NOT a
 * publish: the request lives only in memory and will be posted to the
 * marketplace backend once the API service layer is connected.
 */
export function createMyRequest(payload = {}) {
  const created = {
    id: `demo-request-${nextRequestId++}`,
    buyer_id: CURRENT_DEMO_BUYER.id,
    buyer_name: CURRENT_DEMO_BUYER.name,
    title: payload.title ?? '',
    description: payload.description ?? '',
    category_name: DEMO_CATEGORIES.find((category) =>
      String(category.id) === String(payload.category) || category.name === payload.category
    )?.name ?? payload.category ?? 'Other',
    category_attribute_values: payload.category_attribute_values ?? {},
    budget: payload.budget ?? '',
    quantity: payload.quantity ?? 1,
    location: payload.location ?? '',
    urgency: payload.urgency ?? 'medium',
    images: (payload.images ?? []).map((img) => ({ ...img })),
    offers_count: 0,
    has_new_offers: false,
    active_offers: 0,
    pending_offers: 0,
    converted_offers: 0,
    total_views: 0,
    status: 'open',
    is_public: true,
    negotiation_status: 'open',
    moderation_status: 'pending_review',
    created_at: new Date().toISOString(),
  }
  getMyRequestsSeed().unshift(created)
  DEMO_REQUESTS.unshift(created)
  return Promise.resolve({ ...created })
}

export function updateMyRequest(id, patch = {}) {
  const found = getMyRequestsSeed().find((r) => r.id === String(id))
  if (!found) return Promise.reject(new Error('Request not found'))
  if (found.buyer_id !== CURRENT_DEMO_BUYER.id) {
    return Promise.reject(new Error('Only the owner can update this request.'))
  }
  if (found.status !== 'open') {
    return Promise.reject(new Error('Only open requests can be updated.'))
  }
  const allowed = ['title', 'description', 'budget', 'quantity', 'category', 'category_attribute_values', 'location', 'urgency', 'images']
  allowed.forEach((key) => {
    if (patch[key] !== undefined) found[key] = patch[key]
  })
  // category is stored by name on the client (backend stores an FK id).
  if (patch.category !== undefined) found.category_name = patch.category
  return Promise.resolve(normalizeOwnerRequest(found))
}

export function deleteMyRequest(id) {
  const list = getMyRequestsSeed()
  const found = list.find((r) => r.id === String(id))
  if (!found) return Promise.reject(new Error('Request not found'))
  if (found.buyer_id !== CURRENT_DEMO_BUYER.id || found.status !== 'open') {
    return Promise.reject(new Error('Only open requests can be deleted.'))
  }
  const index = list.indexOf(found)
  list.splice(index, 1)
  const fromFeed = DEMO_REQUESTS.findIndex((r) => r.id === found.id)
  if (fromFeed !== -1) DEMO_REQUESTS.splice(fromFeed, 1)
  return Promise.resolve()
}

/**
 * Pause / unpause a listing by flipping `is_public` (the website's Pause
 * button → `buyerRequestService.update(id, { is_public })`). Local only.
 */
export function toggleMyRequestPause(id) {
  const found = getMyRequestsSeed().find((r) => r.id === String(id))
  if (!found) return Promise.reject(new Error('Request not found'))
  if (found.status !== 'open') {
    return Promise.reject(new Error('Only open requests can be paused.'))
  }
  found.is_public = !found.is_public
  return Promise.resolve(normalizeOwnerRequest(found))
}

/**
 * Return an in-negotiation request to the marketplace (website's
 * ReturnToMarketplaceView): reopens it and rejects its pending offers.
 */
export function returnToMarketplace(id) {
  const found = getMyRequestsSeed().find((r) => r.id === String(id))
  if (!found) return Promise.reject(new Error('Request not found'))
  if (found.status !== 'open') {
    return Promise.reject(new Error('Only open requests can be returned to marketplace.'))
  }
  if (found.negotiation_status !== 'in_negotiation') {
    return Promise.reject(new Error('Request is not in negotiation.'))
  }
  ;(DEMO_OFFERS_BY_REQUEST[String(id)] ?? []).forEach((offer) => {
    if ((offer.status ?? 'pending') === 'pending') offer.status = 'rejected'
  })
  found.is_public = true
  found.negotiation_status = 'open'
  return Promise.resolve(normalizeOwnerRequest(found))
}

// ─────────────────────────────────────────────────────────────────────────────
// Dashboard summary + simulated offer selection.
//
// Counts are DERIVED from the in-memory demo records (owned requests, received
// offers, the demo seller's offers) — never hardcoded or invented (AGENTS §9,
// task requirement 3). There are no orders/wallet/order metrics here because
// those domains do not exist in this frontend phase.
// ─────────────────────────────────────────────────────────────────────────────

function countBy(list, key, statuses) {
  return statuses.reduce((acc, status) => {
    acc[status] = list.filter((item) => (item[key] ?? 'pending') === status).length
    return acc
  }, {})
}

/**
 * Counts for the buyer/seller dashboards, computed from the current demo
 * records. Buyers see their own requests + the offers received on them;
 * sellers see the offers they submitted. These are real counts *of the demo
 * dataset*, clearly labelled as local sample data in the UI.
 */
export function fetchDashboardSummary() {
  const myRequests = getMyRequestsSeed()
  const myRequestIds = new Set(myRequests.map((r) => r.id))
  const received = DEMO_OFFERS.filter((o) => myRequestIds.has(o.buyer_request))
  const receivedActive = received.filter((o) => o.status !== 'withdrawn')
  const myOffers = getMyOffersSeed()

  return Promise.resolve({
    buyer: {
      active_requests: myRequests.filter((r) => r.status === 'open').length,
      offers_received: receivedActive.length,
      pending_offers: receivedActive.filter((o) => o.status === 'pending').length,
      request_statuses: countBy(myRequests, 'status', ['open', 'accepted', 'cancelled']),
      offer_statuses: countBy(receivedActive, 'status', ['pending', 'accepted', 'rejected', 'expired']),
    },
    seller: {
      total_offers: myOffers.length,
      pending_offers: myOffers.filter((o) => o.status === 'pending').length,
      accepted_offers: myOffers.filter((o) => o.status === 'accepted').length,
      offer_statuses: countBy(myOffers, 'status', ['pending', 'accepted', 'rejected', 'expired', 'withdrawn']),
    },
  })
}

/**
 * SIMULATED offer selection (buyer demo only).
 *
 * Locally marks the chosen pending offer `accepted`, rejects the remaining
 * pending offers on the same request, and moves the request to `accepted`. This
 * is a LOCAL demonstration of the comparison outcome ONLY: it is not a
 * server-side acceptance, creates NO order, and does not notify the seller.
 * The real accept endpoint (backend `OfferAcceptView`) is what creates an order
 * later; nothing here should be mistaken for that (AGENTS §9, requirements 5/6).
 */
export function selectOfferLocally(offerId) {
  const offer = DEMO_OFFERS.find((o) => o.id === String(offerId))
  if (!offer) return Promise.reject(new Error('Offer not found'))
  const request = DEMO_REQUESTS.find((r) => r.id === offer.buyer_request)
  if (!request || request.buyer_id !== CURRENT_DEMO_BUYER.id) {
    return Promise.reject(new Error('Only the buyer who owns the request can select an offer.'))
  }
  if (request.status !== 'open') {
    return Promise.reject(new Error('This request is no longer open for selection.'))
  }
  if (offer.status !== 'pending') {
    return Promise.reject(new Error('Only a pending offer can be selected.'))
  }
  const alreadySelected = (DEMO_OFFERS_BY_REQUEST[offer.buyer_request] ?? []).some(
    (o) => o.status === 'accepted'
  )
  if (alreadySelected) {
    return Promise.reject(new Error('This request already has a selected offer.'))
  }

  ;(DEMO_OFFERS_BY_REQUEST[offer.buyer_request] ?? []).forEach((o) => {
    if (o.id === offer.id) return
    if (o.status === 'pending') {
      o.status = 'rejected'
      o.updated_at = new Date().toISOString()
    }
  })
  offer.status = 'accepted'
  offer.updated_at = new Date().toISOString()

  request.status = 'accepted'
  request.negotiation_status = 'closed'
  request.converted_offers = (request.converted_offers ?? 0) + 1
  request.pending_offers = 0
  request.active_offers = 0
  request.has_new_offers = false
  request.offers_count = request.offers_count ?? DEMO_OFFERS_BY_REQUEST[offer.buyer_request]?.length ?? 0

  return Promise.resolve({
    offer: normalizeSellerOffer(offer),
    buyerRequest: normalizeOwnerRequest(request),
  })
}

// ─────────────────────────────────────────────────────────────────────────────
// Orders (presentation-only)
// ─────────────────────────────────────────────────────────────────────────────

export function fetchOrders({ role } = {}) {
  const isSellerView = role === 'seller'
  const demoSellerId = CURRENT_DEMO_SELLER.id
  const demoBuyerId = CURRENT_DEMO_BUYER.id

  const list = DEMO_ORDERS.map(normalizeOrder).filter((order) => {
    if (isSellerView) return order.seller.id === demoSellerId
    return order.buyer.id === demoBuyerId
  }).map((order) => {
    const offer = DEMO_OFFERS.find((o) => o.id === order.offer_id)
    return {
      ...order,
      viewer_role: isSellerView ? 'seller' : 'buyer',
      delivery_days: order.delivery_days ?? offer?.delivery_days ?? null,
    }
  })

  list.sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
  return Promise.resolve(list)
}

export function fetchOrderDetail(id, { role } = {}) {
  const raw = DEMO_ORDERS.find((o) => o.id === String(id))
  if (!raw) return Promise.reject(new Error('Order not found'))
  const order = normalizeOrder(raw)
  const isSellerView = role === 'seller'
  const demoSellerId = CURRENT_DEMO_SELLER.id
  const demoBuyerId = CURRENT_DEMO_BUYER.id
  const viewerRole = isSellerView
    ? 'seller'
    : order.buyer.id === demoBuyerId
      ? 'buyer'
      : order.seller.id === demoSellerId
        ? 'seller'
        : 'buyer'
  const offer = DEMO_OFFERS.find((o) => o.id === order.offer_id)
  return Promise.resolve({
    ...order,
    viewer_role: viewerRole,
    delivery_days: order.delivery_days ?? offer?.delivery_days ?? null,
  })
}

// Messaging & notifications (frontend-only, no network)

function viewerFor(role) {
  if (role === 'seller') return DEMO_VIEWERS.seller
  return DEMO_VIEWERS.buyer
}

function findConv(id) {
  return DEMO_CONVERSATIONS.find((c) => c.id === String(id))
}

function unreadCount(conv, viewerId) {
  const msgs = (DEMO_MESSAGES[conv.id] || []).slice().sort((a, b) => new Date(a.created_at) - new Date(b.created_at))
  let lastRead = null
  if (viewerId === conv.buyer_id) lastRead = conv.buyer_last_read_at
  if (viewerId === conv.seller_id) lastRead = conv.seller_last_read_at
  return msgs.filter((m) => m.sender_id !== viewerId && (!lastRead || new Date(m.created_at) > new Date(lastRead))).length
}

function normalizeConversation(conv, role) {
  const viewer = viewerFor(role)
  const isBuyer = viewer.id === conv.buyer_id
  const otherParty = isBuyer
    ? { id: conv.seller_id, name: conv.seller_name, avatar: null }
    : { id: conv.buyer_id, name: conv.buyer_name, avatar: null }
  const rawReq = DEMO_REQUESTS.find((r) => r.id === conv.buyer_request)
  const req = rawReq ? normalizeRequest(rawReq) : null
  const order = conv.order ? DEMO_ORDERS.find((o) => o.id === conv.order) : null
  const lastMessage = (DEMO_MESSAGES[conv.id] || []).slice().sort((a, b) => new Date(a.created_at) - new Date(b.created_at)).pop() || null
  return {
    ...conv,
    viewer_role: role === 'seller' ? 'seller' : 'buyer',
    other_party: otherParty,
    buyer_request_title: conv.buyer_request_title || req?.title || '',
    buyer_request_image: conv.buyer_request_image || req?.images?.[0]?.image || null,
    order_number: order?.order_number || null,
    last_message: lastMessage,
    unread_count: unreadCount(conv, viewer.id),
  }
}

export function fetchConversations({ role } = {}) {
  const viewer = viewerFor(role)
  const list = DEMO_CONVERSATIONS.filter((c) => c.buyer_id === viewer.id || c.seller_id === viewer.id)
    .map((c) => normalizeConversation(c, role))
    .sort((a, b) => new Date(b.updated_at) - new Date(a.updated_at))
  return Promise.resolve(list)
}

export function fetchConversationById(id, { role } = {}) {
  const conv = findConv(id)
  if (!conv) return Promise.reject(new Error('Conversation not found'))
  const viewer = viewerFor(role)
  if (conv.buyer_id !== viewer.id && conv.seller_id !== viewer.id) return Promise.reject(new Error('Conversation not found'))
  return Promise.resolve(normalizeConversation(conv, role))
}

export function fetchMessages(conversationId, { role } = {}) {
  const conv = findConv(conversationId)
  if (!conv) return Promise.reject(new Error('Conversation not found'))
  const viewer = viewerFor(role)
  if (conv.buyer_id !== viewer.id && conv.seller_id !== viewer.id) return Promise.reject(new Error('Conversation not found'))
  const msgs = (DEMO_MESSAGES[conv.id] || []).slice().sort((a, b) => new Date(a.created_at) - new Date(b.created_at))
  // stamp last read
  const now = new Date().toISOString()
  if (viewer.id === conv.buyer_id) conv.buyer_last_read_at = now
  if (viewer.id === conv.seller_id) conv.seller_last_read_at = now
  conv.updated_at = now
  return Promise.resolve(msgs)
}

let msgSeq = 13
export function sendMessage(conversationId, { content, attachment } = {}, { role } = {}) {
  const conv = findConv(conversationId)
  if (!conv) return Promise.reject(new Error('Conversation not found'))
  const viewer = viewerFor(role)
  if (conv.buyer_id !== viewer.id && conv.seller_id !== viewer.id) return Promise.reject(new Error('Not a participant'))
  const text = (content || '').trim()
  if (!text && !attachment) return Promise.reject(new Error('Message is empty'))

  const now = new Date().toISOString()
  if (conv.status === 'pending') {
    if (viewer.id === conv.buyer_id) return Promise.reject(new Error('Accept the conversation before sending messages.'))
    // seller: allow first message? keep pending for demo; but do not block
  }
  if (conv.status === 'rejected') {
    const blockMs = 24 * 60 * 60 * 1000
    if (conv.rejection_count >= 3 && conv.rejected_at) {
      const elapsed = Date.now() - new Date(conv.rejected_at).getTime()
      if (elapsed < blockMs) return Promise.reject(new Error('Conversation is temporarily blocked.'))
    }
    conv.status = 'pending'
    conv.rejected_at = null
  }

  const m = {
    id: `demo-message-${msgSeq++}`,
    conversation: conv.id,
    sender_id: viewer.id,
    sender_name: viewer.name,
    content: text,
    attachment: attachment || null,
    created_at: now,
    updated_at: now,
  }
  if (!DEMO_MESSAGES[conv.id]) DEMO_MESSAGES[conv.id] = []
  DEMO_MESSAGES[conv.id].push(m)
  conv.updated_at = now
  if (viewer.id === conv.buyer_id) conv.buyer_last_read_at = now
  if (viewer.id === conv.seller_id) conv.seller_last_read_at = now
  return Promise.resolve(m)
}

export function acceptConversation(id, { role } = {}) {
  const conv = findConv(id)
  if (!conv) return Promise.reject(new Error('Conversation not found'))
  const viewer = viewerFor(role)
  if (viewer.id !== conv.buyer_id) return Promise.reject(new Error('Only buyer can accept'))
  if (conv.status !== 'pending') return Promise.reject(new Error('Conversation not pending'))
  conv.status = 'active'
  conv.updated_at = new Date().toISOString()
  return Promise.resolve(normalizeConversation(conv, role))
}

export function rejectConversation(id, { role } = {}) {
  const conv = findConv(id)
  if (!conv) return Promise.reject(new Error('Conversation not found'))
  const viewer = viewerFor(role)
  if (viewer.id !== conv.buyer_id) return Promise.reject(new Error('Only buyer can reject'))
  if (conv.status !== 'pending') return Promise.reject(new Error('Conversation not pending'))
  const now = new Date().toISOString()
  conv.status = 'rejected'
  conv.rejected_at = now
  conv.rejection_count = (conv.rejection_count || 0) + 1
  conv.updated_at = now
  // append auto message like backend
  const auto = {
    id: `demo-message-${msgSeq++}`,
    conversation: conv.id,
    sender_id: viewer.id,
    sender_name: viewer.name,
    content: 'The buyer is not available at the moment.',
    attachment: null,
    created_at: now,
    updated_at: now,
  }
  if (!DEMO_MESSAGES[conv.id]) DEMO_MESSAGES[conv.id] = []
  DEMO_MESSAGES[conv.id].push(auto)
  conv.buyer_last_read_at = now
  return Promise.resolve(normalizeConversation(conv, role))
}

export function fetchUnreadMessageCount({ role } = {}) {
  const viewer = viewerFor(role)
  const list = DEMO_CONVERSATIONS.filter((c) => c.buyer_id === viewer.id || c.seller_id === viewer.id)
  const count = list.reduce((sum, c) => sum + unreadCount(c, viewer.id), 0)
  return Promise.resolve(count)
}

// Notifications
export function fetchNotifications({ role } = {}) {
  const viewer = viewerFor(role)
  const list = DEMO_NOTIFICATIONS.filter((n) => n.recipient_id === viewer.id)
    .slice()
    .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
  return Promise.resolve(list)
}

export function fetchNotificationById(id) {
  const n = DEMO_NOTIFICATIONS.find((x) => x.id === String(id))
  if (!n) return Promise.reject(new Error('Notification not found'))
  return Promise.resolve(n)
}

export function markNotificationRead(id) {
  const n = DEMO_NOTIFICATIONS.find((x) => x.id === String(id))
  if (n) n.is_read = true
  return Promise.resolve(n || null)
}

export function markAllNotificationsRead({ role } = {}) {
  const viewer = viewerFor(role)
  let count = 0
  DEMO_NOTIFICATIONS.forEach((n) => {
    if (n.recipient_id === viewer.id && !n.is_read) {
      n.is_read = true
      count++
    }
  })
  return Promise.resolve(count)
}

export function deleteNotification(id) {
  const idx = DEMO_NOTIFICATIONS.findIndex((x) => x.id === String(id))
  if (idx >= 0) DEMO_NOTIFICATIONS.splice(idx, 1)
  return Promise.resolve(true)
}

export function fetchUnreadNotificationCount({ role } = {}) {
  const viewer = viewerFor(role)
  const count = DEMO_NOTIFICATIONS.filter((n) => n.recipient_id === viewer.id && !n.is_read).length
  return Promise.resolve(count)
}

// ===== Phase: Wallet, Disputes, Profiles (read-only) =====
export function fetchWallet() {
  return Promise.resolve({ ...DEMO_WALLET })
}

export function fetchWalletTransactions() {
  return Promise.resolve([...DEMO_WALLET_TRANSACTIONS])
}

export function fetchDisputes() {
  return Promise.resolve([...DEMO_DISPUTES])
}

export function fetchDisputeById(id) {
  const d = DEMO_DISPUTES.find((x) => String(x.id) === String(id))
  if (!d) return Promise.reject(new Error('Dispute not found'))
  return Promise.resolve({ ...d })
}

export function fetchSellerProfile(id) {
  const pid = Number(id) || String(id)
  const profile = DEMO_PROFILES[pid] || null
  if (!profile) return Promise.reject(new Error('Profile not found'))
  return Promise.resolve({ ...profile })
}

export function fetchBuyerProfile(id) {
  const pid = Number(id) || String(id)
  const profile = DEMO_PROFILES[pid] || null
  if (!profile) return Promise.reject(new Error('Profile not found'))
  return Promise.resolve({ ...profile })
}

export function fetchProfileReviews(id) {
  const pid = Number(id) || String(id)
  return Promise.resolve([...(DEMO_REVIEWS[pid] || [])])
}
