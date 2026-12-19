import { get, post } from './api'

export const reviewService = {
  getSellerProfile: (sellerId) => get(`/sellers/${sellerId}/profile/`),
  getSellerReviews: (sellerId) => get(`/sellers/${sellerId}/reviews/`),
  create: (payload) => post('/reviews/', payload),
  getById: (id) => get(`/reviews/${id}/`),
  report: (id, payload) => post(`/reviews/${id}/report/`, payload),

  getBuyerProfile: (buyerId) => get(`/buyers/${buyerId}/profile/`),
  getBuyerReviews: (buyerId) => get(`/buyers/${buyerId}/reviews/`),
  createBuyerReview: (payload) => post('/buyer-reviews/', payload),
}
