/**
 * Normalize mock handler outputs to canonical shapes.
 * - Ensures offers have canonical fields
 * - Normalizes requests to include expected fields
 */
export function normalizeOffer(offer = {}) {
  return {
    ...offer,
    buyer_request: offer.buyer_request ?? offer.request_id ?? offer.buyerRequestId,
    offered_price: offer.offered_price ?? offer.price ?? '',
    delivery_days: offer.delivery_days ?? offer.deliveryDays ?? null,
    warranty_info: offer.warranty_info ?? offer.warrantyInfo ?? '',
    message: offer.message ?? offer.notes ?? '',
    status: offer.status ?? 'pending',
    created_at: offer.created_at ?? offer.createdAt,
    updated_at: offer.updated_at ?? offer.updatedAt,
    seller_id: offer.seller_id ?? offer.sellerId,
    seller_name: offer.seller_name ?? offer.sellerName,
  }
}

export function normalizeRequest(request = {}) {
  // Requests may carry `images` (array of `{ id, image }`) or a single legacy
  // `image` URL string. Normalize both into one `images` array so consumers
  // (OwnerPostCard, request detail, create/edit) can rely on a stable shape.
  const images = Array.isArray(request.images) && request.images.length
    ? request.images.map((img, index) => (
        typeof img === 'string'
          ? { id: `${request.id ?? 'img'}-${index}`, image: img }
          : { id: img.id ?? `${request.id ?? 'img'}-${index}`, ...img }
      ))
    : request.image
      ? [{ id: `${request.id ?? 'img'}-0`, image: request.image }]
      : []

  return {
    ...request,
    buyer_id: request.buyer_id ?? request.buyerId,
    buyer_name: request.buyer_name ?? request.buyerName,
    category_name: request.category_name ?? request.category,
    budget: request.budget ?? request.budget_min ?? request.budgetMin ?? '',
    quantity: request.quantity ?? 1,
    location: request.location ?? '',
    urgency: request.urgency ?? 'medium',
    image: request.image ?? images[0]?.image ?? null,
    images,
    status: request.status ?? 'open',
    is_public: request.is_public !== false,
    offers_count: request.offers_count ?? request.offer_count ?? 0,
    created_at: request.created_at ?? request.createdAt,
    updated_at: request.updated_at ?? request.updatedAt,
  }
}

export function normalizeOrder(order = {}) {
  return {
    ...order,
    buyer: order.buyer ?? (order.buyer_id ? { id: order.buyer_id, name: order.buyer_name } : {}),
    seller: order.seller ?? (order.seller_id ? { id: order.seller_id, name: order.seller_name } : {}),
    total_amount: order.total_amount ?? order.amount ?? '',
    created_at: order.created_at ?? order.createdAt,
    updated_at: order.updated_at ?? order.updatedAt,
  }
}
