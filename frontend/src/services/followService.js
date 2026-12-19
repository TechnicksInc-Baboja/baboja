import { get, post } from './api'

const BASE = '/follows'

export const followService = {
  /** Toggle following a user. Returns { following: boolean }. */
  toggle: (userId) => post(`${BASE}/toggle/`, { user_id: userId }),
  /** Users who follow the authenticated user (paginated). */
  followers: (params) => get(`${BASE}/followers/`, params),
  /** Users the authenticated user follows (paginated). */
  following: (params) => get(`${BASE}/following/`, params),
  /** Sellers following a buyer, with is_following for the viewer (paginated). */
  buyerFollowers: (buyerId, params) => get(`/buyers/${buyerId}/followers/`, params),
  /** Buyers following a seller (paginated). */
  sellerFollowers: (sellerId, params) => get(`/sellers/${sellerId}/followers/`, params),
}
