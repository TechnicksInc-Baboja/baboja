

// Demo sample images (frontend-only placeholder media)
export const DEMO_SAMPLE_IMAGES = [
  'https://images.unsplash.com/photo-1518770660439-4636190af475?w=800',
  'https://images.unsplash.com/photo-1523275335684-37898b6baf30?w=800',
  'https://images.unsplash.com/photo-1461749280684-dccba630e2f6?w=800',
  'https://images.unsplash.com/photo-1519389950473-47ba0277781c?w=800',
  'https://images.unsplash.com/photo-1555529669-e69e7aa0ba9a?w=800',
]

// Demo viewers for messaging (mimic current demo identities)
export const DEMO_VIEWERS = {
  buyer:  { id: 101, name: 'Chidinma Okafor' },
  seller: { id: 201, name: 'Musa Ibrahim' },
}

// Demo conversations (frontend-only)
export const DEMO_CONVERSATIONS = [
  {
    id: 'demo-conv-1',
    buyer_id: 101,
    buyer_name: 'Chidinma Okafor',
    seller_id: 302,
    seller_name: 'Kano Industrial Supplies',
    order: 'demo-order-1',
    buyer_request: 'demo-request-1',
    buyer_request_title: 'Need HDMI Cables',
    buyer_request_image: DEMO_SAMPLE_IMAGES[0],
    status: 'active',
    rejected_at: null,
    rejection_count: 0,
    buyer_last_read_at: '2026-10-10T12:00:00Z',
    seller_last_read_at: '2026-10-11T09:45:00Z',
    created_at: '2026-10-09T10:00:00Z',
    updated_at: '2026-10-11T09:45:00Z',
  },
  {
    id: 'demo-conv-2',
    buyer_id: 101,
    buyer_name: 'Chidinma Okafor',
    seller_id: 316,
    seller_name: 'Ikeja Foodware Co.',
    order: null,
    buyer_request: 'demo-request-13',
    buyer_request_title: 'Need 50kg Rice Bags',
    buyer_request_image: DEMO_SAMPLE_IMAGES[1],
    status: 'pending',
    rejected_at: null,
    rejection_count: 0,
    buyer_last_read_at: null,
    seller_last_read_at: '2026-10-11T14:15:00Z',
    created_at: '2026-10-11T14:15:00Z',
    updated_at: '2026-10-11T14:15:00Z',
  },
  {
    id: 'demo-conv-3',
    buyer_id: 109,
    buyer_name: 'Aisha Mohammed',
    seller_id: 201,
    seller_name: 'Lagos Digital Hub',
    order: null,
    buyer_request: 'demo-request-9',
    buyer_request_title: 'Need Laptops',
    buyer_request_image: DEMO_SAMPLE_IMAGES[2],
    status: 'active',
    rejected_at: null,
    rejection_count: 0,
    buyer_last_read_at: '2026-10-10T20:00:00Z',
    seller_last_read_at: null,
    created_at: '2026-10-10T16:30:00Z',
    updated_at: '2026-10-11T08:30:00Z',
  },
  {
    id: 'demo-conv-4',
    buyer_id: 103,
    buyer_name: 'Adaeze Nwosu',
    seller_id: 201,
    seller_name: 'Lagos Digital Hub',
    order: 'demo-order-2',
    buyer_request: 'demo-request-3',
    buyer_request_title: 'Need Security Cameras',
    buyer_request_image: DEMO_SAMPLE_IMAGES[3],
    status: 'active',
    rejected_at: null,
    rejection_count: 0,
    buyer_last_read_at: '2026-10-11T07:30:00Z',
    seller_last_read_at: null,
    created_at: '2026-10-09T12:00:00Z',
    updated_at: '2026-10-11T07:45:00Z',
  },
  {
    id: 'demo-conv-5',
    buyer_id: 101,
    buyer_name: 'Chidinma Okafor',
    seller_id: 314,
    seller_name: 'Kano Cooling Supplies',
    order: null,
    buyer_request: 'demo-request-15',
    buyer_request_title: 'Need Office Desk Fans',
    buyer_request_image: DEMO_SAMPLE_IMAGES[4],
    status: 'rejected',
    rejected_at: '2026-10-10T23:59:00Z',
    rejection_count: 1,
    buyer_last_read_at: null,
    seller_last_read_at: '2026-10-10T19:20:00Z',
    created_at: '2026-10-10T19:20:00Z',
    updated_at: '2026-10-10T23:59:00Z',
  },
]

// Demo messages grouped by conversation
export const DEMO_MESSAGES = {
  'demo-conv-1': [
    { id: 'demo-message-1', conversation: 'demo-conv-1', sender_id: 302, sender_name: 'Kano Industrial Supplies', content: 'Good afternoon. I can supply the requested HDMI cables in 2 days.', attachment: null, created_at: '2026-10-10T13:15:00Z', updated_at: '2026-10-10T13:15:00Z' },
    { id: 'demo-message-2', conversation: 'demo-conv-1', sender_id: 101, sender_name: 'Chidinma Okafor', content: 'Okay, send your offer details so I can review.', attachment: null, created_at: '2026-10-10T14:20:00Z', updated_at: '2026-10-10T14:20:00Z' },
    { id: 'demo-message-3', conversation: 'demo-conv-1', sender_id: 302, sender_name: 'Kano Industrial Supplies', content: 'Here is the offer preview for your review.', attachment: { url: DEMO_SAMPLE_IMAGES[0], name: 'hdmi-offer.jpg', type: 'image' }, created_at: '2026-10-11T09:45:00Z', updated_at: '2026-10-11T09:45:00Z' },
  ],
  'demo-conv-2': [
    { id: 'demo-message-4', conversation: 'demo-conv-2', sender_id: 316, sender_name: 'Ikeja Foodware Co.', content: 'Hi, I can supply 50kg rice bags at competitive price. Do you want to proceed?', attachment: null, created_at: '2026-10-11T14:15:00Z', updated_at: '2026-10-11T14:15:00Z' },
  ],
  'demo-conv-3': [
    { id: 'demo-message-5', conversation: 'demo-conv-3', sender_id: 201, sender_name: 'Lagos Digital Hub', content: 'Hi Aisha, we have matching laptops in stock.', attachment: null, created_at: '2026-10-10T17:10:00Z', updated_at: '2026-10-10T17:10:00Z' },
    { id: 'demo-message-6', conversation: 'demo-conv-3', sender_id: 109, sender_name: 'Aisha Mohammed', content: 'Can you share the specifications?', attachment: null, created_at: '2026-10-10T20:05:00Z', updated_at: '2026-10-10T20:05:00Z' },
    { id: 'demo-message-7', conversation: 'demo-conv-3', sender_id: 201, sender_name: 'Lagos Digital Hub', content: 'Yes, sending the spec sheet now.', attachment: { url: DEMO_SAMPLE_IMAGES[2], name: 'laptop-spec.pdf', type: 'file' }, created_at: '2026-10-11T08:30:00Z', updated_at: '2026-10-11T08:30:00Z' },
  ],
  'demo-conv-4': [
    { id: 'demo-message-8', conversation: 'demo-conv-4', sender_id: 103, sender_name: 'Adaeze Nwosu', content: 'Hello, when will the order be shipped?', attachment: null, created_at: '2026-10-10T09:00:00Z', updated_at: '2026-10-10T09:00:00Z' },
    { id: 'demo-message-9', conversation: 'demo-conv-4', sender_id: 201, sender_name: 'Lagos Digital Hub', content: 'We shipped this morning. Tracking will be updated shortly.', attachment: null, created_at: '2026-10-10T10:40:00Z', updated_at: '2026-10-10T10:40:00Z' },
    { id: 'demo-message-10', conversation: 'demo-conv-4', sender_id: 103, sender_name: 'Adaeze Nwosu', content: 'Thanks. Please share delivery update.', attachment: null, created_at: '2026-10-11T07:30:00Z', updated_at: '2026-10-11T07:30:00Z' },
    { id: 'demo-message-11', conversation: 'demo-conv-4', sender_id: 201, sender_name: 'Lagos Digital Hub', content: 'Delivery update attached.', attachment: { url: DEMO_SAMPLE_IMAGES[3], name: 'delivery-update.jpg', type: 'image' }, created_at: '2026-10-11T07:45:00Z', updated_at: '2026-10-11T07:45:00Z' },
  ],
  'demo-conv-5': [
    { id: 'demo-message-12', conversation: 'demo-conv-5', sender_id: 314, sender_name: 'Kano Cooling Supplies', content: 'Hi Chidinma, I have fans available. Interested?', attachment: null, created_at: '2026-10-10T19:20:00Z', updated_at: '2026-10-10T19:20:00Z' },
    { id: 'demo-message-13', conversation: 'demo-conv-5', sender_id: 101, sender_name: 'Chidinma Okafor', content: 'The buyer is not available at the moment.', attachment: null, created_at: '2026-10-10T23:59:00Z', updated_at: '2026-10-10T23:59:00Z' },
  ],
}

export const DEMO_MESSAGES_BY_CONVERSATION = DEMO_MESSAGES

// Demo notifications
export const DEMO_NOTIFICATIONS = [
  { id: 'demo-notification-1', recipient_id: 101, type: 'offer_received', title: 'New offer received', message: 'You have a new offer on HDMI Cables.', reference_id: 'demo-request-1', is_read: false, created_at: '2026-10-11T08:00:00Z' },
  { id: 'demo-notification-2', recipient_id: 101, type: 'offer_accepted', title: 'Need Office Desk Fans', message: 'Your offer for Office Desk Fans was accepted.', reference_id: 'demo-order-5', is_read: false, created_at: '2026-10-11T09:10:00Z' },
  { id: 'demo-notification-3', recipient_id: 101, type: 'new_message', title: 'New message', message: 'You have a new message from Kano Industrial Supplies.', reference_id: 'demo-conv-1', is_read: false, created_at: '2026-10-11T09:50:00Z' },
  { id: 'demo-notification-4', recipient_id: 101, type: 'escrow_funded', title: 'Need HDMI Cables', message: 'Escrow has been funded for your order.', reference_id: 'demo-order-1', is_read: true, created_at: '2026-10-10T15:30:00Z' },
  { id: 'demo-notification-5', recipient_id: 101, type: 'order_shipped', title: 'Need Security Cameras', message: 'Your order has been shipped.', reference_id: 'demo-order-2', is_read: true, created_at: '2026-10-10T12:00:00Z' },
  { id: 'demo-notification-6', recipient_id: 101, type: 'order_delivered', title: 'Need 50kg Rice Bags', message: 'Your order has been delivered.', reference_id: 'demo-order-3', is_read: false, created_at: '2026-10-11T10:15:00Z' },
  { id: 'demo-notification-7', recipient_id: 101, type: 'dispute_opened', title: 'Need Office Desk Fans', message: 'A dispute has been opened for your order.', reference_id: 'demo-order-5', is_read: true, created_at: '2026-10-09T18:40:00Z' },
  { id: 'demo-notification-8', recipient_id: 101, type: 'wallet_deposit', title: 'Wallet deposit', message: 'Wallet deposit completed.', reference_id: null, is_read: true, created_at: '2026-10-08T16:20:00Z' },
  { id: 'demo-notification-9', recipient_id: 201, type: 'match_found', title: 'Match found', message: 'A buyer request matches your category.', reference_id: 'demo-request-9', is_read: false, created_at: '2026-10-11T07:00:00Z' },
  { id: 'demo-notification-10', recipient_id: 201, type: 'new_message', title: 'New message request', message: 'Buyer sent you a message.', reference_id: 'demo-conv-3', is_read: false, created_at: '2026-10-11T08:40:00Z' },
  { id: 'demo-notification-11', recipient_id: 201, type: 'order_completed', title: 'Need Security Cameras', message: 'Order has been completed successfully.', reference_id: 'demo-order-6', is_read: true, created_at: '2026-10-08T17:20:00Z' },
  { id: 'demo-notification-12', recipient_id: 201, type: 'signup_welcome', title: 'Welcome', message: 'Welcome to Reverse E-Commerce.', reference_id: null, is_read: true, created_at: '2026-10-01T09:00:00Z' },
]

// ===== Core Demo Data (restored for screens) =====
export const CURRENT_DEMO_BUYER = { id: 101, name: 'Chidinma Okafor' }
export const CURRENT_DEMO_SELLER = { id: 201, name: 'Lagos Digital Hub' }

export const DEMO_CATEGORIES = [
  { id: 1, name: 'Electronics' },
  { id: 2, name: 'Home & Office' },
  { id: 3, name: 'Food & Groceries' },
  { id: 4, name: 'Fashion & Accessories' },
  { id: 5, name: 'Industrial & Supplies' },
]

export const DEMO_REQUESTS = [
  { id: 'demo-request-1', title: 'Need HDMI Cables', category: 'Electronics', quantity: 50, budget_min: '15000.00', budget_max: '25000.00', location: 'Lagos', urgency: 'medium', buyer_id: 101, buyer_name: 'Chidinma Okafor', image: DEMO_SAMPLE_IMAGES[0], created_at: '2026-10-09T10:00:00Z', status: 'open' },
  { id: 'demo-request-3', title: 'Need Security Cameras', category: 'Electronics', quantity: 20, budget_min: '150000.00', budget_max: '200000.00', location: 'Lagos', urgency: 'high', buyer_id: 103, buyer_name: 'Adaeze Nwosu', image: DEMO_SAMPLE_IMAGES[3], created_at: '2026-10-09T12:00:00Z', status: 'open' },
  { id: 'demo-request-9', title: 'Need Laptops', category: 'Electronics', quantity: 10, budget_min: '400000.00', budget_max: '600000.00', location: 'Lagos', urgency: 'high', buyer_id: 109, buyer_name: 'Aisha Mohammed', image: DEMO_SAMPLE_IMAGES[2], created_at: '2026-10-10T16:30:00Z', status: 'open' },
  { id: 'demo-request-13', title: 'Need 50kg Rice Bags', category: 'Food & Groceries', quantity: 100, budget_min: '50000.00', budget_max: '75000.00', location: 'Lagos', urgency: 'medium', buyer_id: 101, buyer_name: 'Chidinma Okafor', image: DEMO_SAMPLE_IMAGES[1], created_at: '2026-10-11T14:15:00Z', status: 'open' },
  { id: 'demo-request-15', title: 'Need Office Desk Fans', category: 'Home & Office', quantity: 30, budget_min: '30000.00', budget_max: '45000.00', location: 'Lagos', urgency: 'low', buyer_id: 101, buyer_name: 'Chidinma Okafor', image: DEMO_SAMPLE_IMAGES[4], created_at: '2026-10-10T19:20:00Z', status: 'open' },
]

export const DEMO_OFFERS = [
  { id: 'demo-offer-1', request_id: 'demo-request-1', request_title: 'Need HDMI Cables', seller_id: 302, seller_name: 'Kano Industrial Supplies', price: '20000.00', delivery_days: 2, delivery_terms: 'Pickup Lagos or delivery', notes: 'High quality HDMI cables', status: 'accepted', created_at: '2026-10-10T13:00:00Z' },
  { id: 'demo-offer-2', request_id: 'demo-request-3', request_title: 'Need Security Cameras', seller_id: 201, seller_name: 'Lagos Digital Hub', price: '175000.00', delivery_days: 3, delivery_terms: 'Delivery', notes: '4K cameras', status: 'accepted', created_at: '2026-10-10T09:00:00Z' },
  { id: 'demo-offer-3', request_id: 'demo-request-9', request_title: 'Need Laptops', seller_id: 201, seller_name: 'Lagos Digital Hub', price: '500000.00', delivery_days: 5, delivery_terms: 'Delivery', notes: 'Business laptops', status: 'pending', created_at: '2026-10-10T17:00:00Z' },
  { id: 'demo-offer-4', request_id: 'demo-request-13', request_title: 'Need 50kg Rice Bags', seller_id: 316, seller_name: 'Ikeja Foodware Co.', price: '65000.00', delivery_days: 7, delivery_terms: 'Delivery', notes: 'Clean bagged rice', status: 'pending', created_at: '2026-10-11T14:00:00Z' },
  { id: 'demo-offer-5', request_id: 'demo-request-15', request_title: 'Need Office Desk Fans', seller_id: 314, seller_name: 'Kano Cooling Supplies', price: '37500.00', delivery_days: 10, delivery_terms: 'Delivery', notes: 'Energy efficient fans', status: 'rejected', created_at: '2026-10-10T19:00:00Z' },
  { id: 'demo-offer-19', request_id: 'demo-request-1', request_title: 'Need HDMI Cables', seller_id: 314, seller_name: 'Kano Cooling Supplies', price: '18000.00', delivery_days: 5, delivery_terms: 'Delivery', notes: 'Bulk supply', status: 'pending', created_at: '2026-10-10T08:00:00Z' },
  { id: 'demo-offer-20', request_id: 'demo-request-3', request_title: 'Need Security Cameras', seller_id: 302, seller_name: 'Kano Industrial Supplies', price: '185000.00', delivery_days: 2, delivery_terms: 'Pickup', notes: 'Quick delivery', status: 'pending', created_at: '2026-10-10T08:30:00Z' },
  { id: 'demo-offer-21', request_id: 'demo-request-15', request_title: 'Need Office Desk Fans', seller_id: 316, seller_name: 'Ikeja Foodware Co.', price: '35000.00', delivery_days: 7, delivery_terms: 'Delivery', notes: 'Wholesale rate', status: 'pending', created_at: '2026-10-10T18:00:00Z' },
]

export const DEMO_OFFERS_BY_REQUEST = {
  'demo-request-1': [DEMO_OFFERS.find(o => o.id === 'demo-offer-1'), DEMO_OFFERS.find(o => o.id === 'demo-offer-19')].filter(Boolean),
  'demo-request-3': [DEMO_OFFERS.find(o => o.id === 'demo-offer-2'), DEMO_OFFERS.find(o => o.id === 'demo-offer-20')].filter(Boolean),
  'demo-request-9': [DEMO_OFFERS.find(o => o.id === 'demo-offer-3')].filter(Boolean),
  'demo-request-13': [DEMO_OFFERS.find(o => o.id === 'demo-offer-4')].filter(Boolean),
  'demo-request-15': [DEMO_OFFERS.find(o => o.id === 'demo-offer-5'), DEMO_OFFERS.find(o => o.id === 'demo-offer-21')].filter(Boolean),
}

export const DEMO_ORDERS = [
  { id: 'demo-order-1', order_number: 'ORD-001', buyer_request_title: 'Need HDMI Cables', buyer_id: 101, buyer_name: 'Chidinma Okafor', seller_id: 302, seller_name: 'Kano Industrial Supplies', request_id: 'demo-request-1', offer_id: 'demo-offer-1', status: 'escrow_funded', escrow_status: 'funded', total_amount: '20000.00', delivery_days: 2, created_at: '2026-10-10T14:00:00Z', updated_at: '2026-10-10T15:30:00Z' },
  { id: 'demo-order-2', order_number: 'ORD-002', buyer_request_title: 'Need Security Cameras', buyer_id: 103, buyer_name: 'Adaeze Nwosu', seller_id: 201, seller_name: 'Lagos Digital Hub', request_id: 'demo-request-3', offer_id: 'demo-offer-2', status: 'shipped', escrow_status: 'funded', total_amount: '175000.00', delivery_days: 3, created_at: '2026-10-09T13:00:00Z', updated_at: '2026-10-10T12:00:00Z' },
  { id: 'demo-order-3', order_number: 'ORD-003', buyer_request_title: 'Need 50kg Rice Bags', buyer_id: 101, buyer_name: 'Chidinma Okafor', seller_id: 316, seller_name: 'Ikeja Foodware Co.', request_id: 'demo-request-13', offer_id: 'demo-offer-4', status: 'delivered', escrow_status: 'funded', total_amount: '65000.00', delivery_days: 7, created_at: '2026-10-10T10:00:00Z', updated_at: '2026-10-11T10:15:00Z' },
  { id: 'demo-order-4', order_number: 'ORD-004', buyer_request_title: 'Need Laptops', buyer_id: 109, buyer_name: 'Aisha Mohammed', seller_id: 201, seller_name: 'Lagos Digital Hub', request_id: 'demo-request-9', offer_id: 'demo-offer-3', status: 'pending', escrow_status: 'not_funded', total_amount: '500000.00', delivery_days: 5, created_at: '2026-10-10T18:00:00Z', updated_at: '2026-10-10T18:00:00Z' },
  { id: 'demo-order-5', order_number: 'ORD-005', buyer_request_title: 'Need Office Desk Fans', buyer_id: 101, buyer_name: 'Chidinma Okafor', seller_id: 314, seller_name: 'Kano Cooling Supplies', request_id: 'demo-request-15', offer_id: 'demo-offer-5', status: 'disputed', escrow_status: 'held', total_amount: '37500.00', delivery_days: 10, created_at: '2026-10-10T20:00:00Z', updated_at: '2026-10-09T18:40:00Z' },
  { id: 'demo-order-6', order_number: 'ORD-006', buyer_request_title: 'Need Security Cameras', buyer_id: 101, buyer_name: 'Chidinma Okafor', seller_id: 201, seller_name: 'Lagos Digital Hub', request_id: 'demo-request-3', offer_id: 'demo-offer-2', status: 'completed', escrow_status: 'released', total_amount: '175000.00', delivery_days: 3, created_at: '2026-10-08T14:00:00Z', updated_at: '2026-10-08T17:20:00Z' },
]

// ===== Phase Data: Wallet, Disputes, Profiles, Reviews =====
export const DEMO_WALLET = { balance: '1250.00' }

export const DEMO_WALLET_TRANSACTIONS = [
  { id: 'demo-tx-1', type: 'deposit', amount: '5000.00', description: 'Wallet deposit', created_at: '2026-10-08T16:20:00Z', status: 'completed', reference: 'DEMO_WD_001' },
  { id: 'demo-tx-2', type: 'escrow_lock', amount: '-20000.00', description: 'Escrow locked for ORD-001', created_at: '2026-10-10T15:30:00Z', status: 'completed', reference: 'DEMO_ESC_001' },
  { id: 'demo-tx-3', type: 'escrow_lock', amount: '-175000.00', description: 'Escrow locked for ORD-002', created_at: '2026-10-09T13:30:00Z', status: 'completed', reference: 'DEMO_ESC_002' },
  { id: 'demo-tx-4', type: 'escrow_release', amount: '175000.00', description: 'Escrow released for ORD-006', created_at: '2026-10-08T17:20:00Z', status: 'completed', reference: 'DEMO_REL_001' },
  { id: 'demo-tx-5', type: 'withdrawal', amount: '-25000.00', description: 'Withdrawal to bank', created_at: '2026-10-07T10:00:00Z', status: 'pending', reference: 'DEMO_WTH_001' },
  { id: 'demo-tx-6', type: 'refund', amount: '15000.00', description: 'Partial refund (demo)', created_at: '2026-10-09T19:00:00Z', status: 'completed', reference: 'DEMO_REF_001' },
]

export const DEMO_DISPUTES = [
  { id: 'demo-dispute-1', order: 'demo-order-5', order_number: 'ORD-005', reason: 'Order not received', description: 'Buyer claims item not delivered as agreed.', status: 'open', raised_by: 101, created_at: '2026-10-09T18:40:00Z', resolved_at: null, reviewed_by: null, resolution_type: null, settled_amount_buyer: null, settled_amount_seller: null, evidence: [] },
  { id: 'demo-dispute-2', order: 'demo-order-3', order_number: 'ORD-003', reason: 'Item damaged', description: 'Item received damaged (sample).', status: 'reviewing', raised_by: 101, created_at: '2026-10-08T09:00:00Z', resolved_at: null, reviewed_by: 201, resolution_type: null, settled_amount_buyer: null, settled_amount_seller: null, evidence: [] },
  { id: 'demo-dispute-3', order: 'demo-order-6', order_number: 'ORD-006', reason: 'Quality issue', description: 'Resolved in favour of seller (sample).', status: 'resolved', raised_by: 101, created_at: '2026-10-07T14:00:00Z', resolved_at: '2026-10-08T12:00:00Z', reviewed_by: 201, resolution_type: 'seller_favored', settled_amount_buyer: '0.00', settled_amount_seller: '175000.00', evidence: [] },
  { id: 'demo-dispute-4', order: 'demo-order-2', order_number: 'ORD-002', reason: 'Delivery delay', description: 'Sample rejected dispute.', status: 'rejected', raised_by: 103, created_at: '2026-10-06T08:00:00Z', resolved_at: '2026-10-07T10:00:00Z', reviewed_by: 201, resolution_type: 'rejected', settled_amount_buyer: '0.00', settled_amount_seller: '0.00', evidence: [] },
]

export const DEMO_PROFILES = {
  101: { id: 101, first_name: 'Chidinma', last_name: 'Okafor', email: 'chidinma@example.com', avatar: null, business_name: null, business_description: null, verification_status: 'verified', is_verified: true, date_joined: '2025-01-15T00:00:00Z', overall_rating: 4.7, honesty_score: 4.8, transparency_score: 4.6, reliability_score: 4.7, trust_score: 92, total_completed_orders: 12, total_successful_escrows: 11, total_disputes: 2, total_orders_placed: 15, total_reviews: 8, positive_review_pct: 88 },
  103: { id: 103, first_name: 'Adaeze', last_name: 'Nwosu', email: 'adaeze@example.com', avatar: null, business_name: null, business_description: null, verification_status: 'verified', is_verified: true, date_joined: '2025-02-10T00:00:00Z', overall_rating: 4.5, honesty_score: 4.5, transparency_score: 4.5, reliability_score: 4.6, trust_score: 90, total_completed_orders: 8, total_successful_escrows: 8, total_disputes: 0, total_orders_placed: 10, total_reviews: 5, positive_review_pct: 90 },
  109: { id: 109, first_name: 'Aisha', last_name: 'Mohammed', email: 'aisha@example.com', avatar: null, business_name: null, business_description: null, verification_status: 'pending', is_verified: false, date_joined: '2025-03-20T00:00:00Z', overall_rating: 4.3, honesty_score: 4.2, transparency_score: 4.4, reliability_score: 4.3, trust_score: 86, total_completed_orders: 5, total_successful_escrows: 5, total_disputes: 0, total_orders_placed: 7, total_reviews: 3, positive_review_pct: 85 },
  201: { id: 201, first_name: 'Musa', last_name: 'Ibrahim', email: 'musa@example.com', avatar: null, business_name: 'Lagos Digital Hub', business_description: 'Electronics supplier in Lagos.', verification_status: 'verified', is_verified: true, date_joined: '2024-06-01T00:00:00Z', overall_rating: 4.8, honesty_score: 4.9, transparency_score: 4.8, reliability_score: 4.8, trust_score: 95, total_completed_orders: 45, total_successful_escrows: 44, total_disputes: 1, total_orders_placed: 0, total_reviews: 20, positive_review_pct: 92 },
  302: { id: 302, first_name: 'Kano', last_name: 'Supplies', email: 'kano@example.com', avatar: null, business_name: 'Kano Industrial Supplies', business_description: 'Industrial and cables supplier.', verification_status: 'verified', is_verified: true, date_joined: '2024-08-15T00:00:00Z', overall_rating: 4.6, honesty_score: 4.6, transparency_score: 4.7, reliability_score: 4.6, trust_score: 92, total_completed_orders: 30, total_successful_escrows: 29, total_disputes: 1, total_orders_placed: 0, total_reviews: 14, positive_review_pct: 90 },
  314: { id: 314, first_name: 'Kano', last_name: 'Cooling', email: 'cooling@example.com', avatar: null, business_name: 'Kano Cooling Supplies', business_description: 'Fans and cooling equipment.', verification_status: 'pending', is_verified: false, date_joined: '2025-04-05T00:00:00Z', overall_rating: 4.2, honesty_score: 4.3, transparency_score: 4.1, reliability_score: 4.2, trust_score: 84, total_completed_orders: 6, total_successful_escrows: 5, total_disputes: 1, total_orders_placed: 0, total_reviews: 4, positive_review_pct: 80 },
  316: { id: 316, first_name: 'Ikeja', last_name: 'Foodware', email: 'ikeja@example.com', avatar: null, business_name: 'Ikeja Foodware Co.', business_description: 'Groceries and food supplies.', verification_status: 'verified', is_verified: true, date_joined: '2024-09-10T00:00:00Z', overall_rating: 4.7, honesty_score: 4.8, transparency_score: 4.7, reliability_score: 4.7, trust_score: 94, total_completed_orders: 38, total_successful_escrows: 38, total_disputes: 0, total_orders_placed: 0, total_reviews: 17, positive_review_pct: 95 },
}

export const DEMO_REVIEWS = {
  101: [
    { id: 'r1', reviewer_id: 201, reviewer_name: 'Lagos Digital Hub', rating: 5, comment: 'Great buyer, clear requirements.', created_at: '2026-10-01T10:00:00Z' },
    { id: 'r2', reviewer_id: 302, reviewer_name: 'Kano Industrial Supplies', rating: 4, comment: 'Responsive and professional.', created_at: '2026-09-20T10:00:00Z' },
  ],
  201: [
    { id: 'r3', reviewer_id: 101, reviewer_name: 'Chidinma Okafor', rating: 5, comment: 'Fast delivery and quality items.', created_at: '2026-10-02T10:00:00Z' },
    { id: 'r4', reviewer_id: 103, reviewer_name: 'Adaeze Nwosu', rating: 5, comment: 'Reliable seller.', created_at: '2026-09-15T10:00:00Z' },
  ],
  302: [
    { id: 'r5', reviewer_id: 101, reviewer_name: 'Chidinma Okafor', rating: 4, comment: 'Good quality cables.', created_at: '2026-10-05T10:00:00Z' },
  ],
  316: [
    { id: 'r6', reviewer_id: 101, reviewer_name: 'Chidinma Okafor', rating: 5, comment: 'Fresh rice bags as described.', created_at: '2026-10-06T10:00:00Z' },
  ],
}
