import { get, post, patch, uploadForm } from './api'

export const offersService = {
  list: (params) => get('/offers/', params),

  listForRequest: (buyerRequestId, params) =>
    get(`/buyer-requests/${buyerRequestId}/offers/`, params),

  create: (buyerRequestId, payload) =>
    post(`/buyer-requests/${buyerRequestId}/offers/`, payload),

  uploadAttachment: (offerId, file) => {
    const form = new FormData()
    form.append('file', file)
    return uploadForm(`/offers/${offerId}/attachments/`, form)
  },

  getById: (id) => get(`/offers/${id}/`),

  update: (id, payload) => patch(`/offers/${id}/`, payload),

  accept: (id) => post(`/offers/${id}/accept/`),

  reject: (id) => post(`/offers/${id}/reject/`),

  report: (id, payload) => post(`/offers/${id}/report/`, payload),

  withdraw: (id) => post(`/offers/${id}/withdraw/`),
}
