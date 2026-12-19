import { get, post, patch, del, uploadForm } from './api'

const BASE = '/buyer-requests'

export const buyerRequestService = {
  list:    (params)         => get(BASE, params),
  getById: (id)             => get(`${BASE}/${id}/`),
  create:  (payload)        => post(`${BASE}/`, payload),
  update:  (id, payload)    => patch(`${BASE}/${id}/`, payload),
  delete:  (id)             => del(`${BASE}/${id}/`),
  uploadImage: (id, formData) => uploadForm(`${BASE}/${id}/images/`, formData),
  deleteImage: (id)         => del(`/buyer-request-images/${id}/`),
  returnToMarketplace: (id) => post(`${BASE}/${id}/return-to-marketplace/`),
  getNewOffersCount: ()     => get(`${BASE}/new-offers-count/`),
  markOffersViewed: (payload) => post(`${BASE}/mark-offers-viewed/`, payload),
}
