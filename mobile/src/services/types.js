/**
 * @fileoverview Shared JSDoc type contracts for the service layer.
 * These are documentation-only in JS; used to clarify canonical shapes.
 */

/**
 * @typedef {Object} PaginatedResponse
 * @property {number} count
 * @property {string|null} next
 * @property {string|null} previous
 * @property {Array<*>} results
 */

/**
 * @typedef {Object} User
 * @property {number|string} id
 * @property {string} email
 * @property {string} [username]
 * @property {string} [first_name]
 * @property {string} [last_name]
 * @property {boolean} [is_buyer]
 * @property {boolean} [is_seller]
 * @property {boolean} [is_verified]
 * @property {string} [date_joined]
 * @property {Object} [buyer_profile]
 * @property {Object} [seller_profile]
 */

/**
 * @typedef {Object} AuthTokens
 * @property {string} refresh
 * @property {string} access
 */

/**
 * @typedef {Object} AuthResponse
 * @property {User} user
 * @property {AuthTokens} [tokens]
 * @property {string} [refresh]
 * @property {string} [access]
 */

/**
 * @typedef {Object} BuyerRequest
 * @property {number|string} id
 * @property {number|string} buyer_id
 * @property {string} [buyer_name]
 * @property {string} title
 * @property {string} [description]
 * @property {string|number} [category]
 * @property {string} [category_name]
 * @property {Record<string, unknown>} [category_attribute_values]
 * @property {string} budget
 * @property {number|string} [quantity]
 * @property {string} [location]
 * @property {string} [urgency]
 * @property {Array<Object>} [images]
 * @property {number} [offers_count]
 * @property {boolean} [has_new_offers]
 * @property {number} [active_offers]
 * @property {number} [pending_offers]
 * @property {number} [converted_offers]
 * @property {number} [total_views]
 * @property {string} status
 * @property {boolean} [is_public]
 * @property {string} [negotiation_status]
 * @property {string} [moderation_status]
 * @property {string} [created_at]
 * @property {string} [updated_at]
 */

/**
 * @typedef {Object} Offer
 * @property {number|string} id
 * @property {number|string} buyer_request
 * @property {number|string} seller_id
 * @property {string} [seller_name]
 * @property {string} offered_price
 * @property {number} [delivery_days]
 * @property {string} [warranty_info]
 * @property {string} [message]
 * @property {string} status
 * @property {string} [moderation_status]
 * @property {string} [created_at]
 * @property {string} [updated_at]
 * @property {string} [buyer_request_title]
 * @property {string|null} [buyer_request_image]
 */

/**
 * @typedef {Object} Order
 * @property {number|string} id
 * @property {string} [order_number]
 * @property {Object} buyer
 * @property {Object} seller
 * @property {string|number} request_id
 * @property {string|number} offer_id
 * @property {string} status
 * @property {string} [escrow_status]
 * @property {string} total_amount
 * @property {number} [delivery_days]
 * @property {string} [created_at]
 * @property {string} [updated_at]
 * @property {string} [viewer_role]
 */
