import { get, post, patch, del } from './api'

export const procurementService = {
  list:          (params)  => get('/procurement-requests/', params),
  get:           (id)      => get(`/procurement-requests/${id}/`),
  create:        (payload) => post('/procurement-requests/', payload),
  update:        (id, payload) => patch(`/procurement-requests/${id}/`, payload),
  delete:        (id)      => del(`/procurement-requests/${id}/`),
  listOffers:    (id, params) => get(`/procurement-requests/${id}/offers/`, params),
  createOffer:   (id, payload) => post(`/procurement-requests/${id}/offers/`, payload),
}
