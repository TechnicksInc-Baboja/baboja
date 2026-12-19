import { get, post, patch, del } from './api'

export const categoryService = {
  list:  (params) => get('/categories/', params),
  get:   (slug)   => get(`/categories/${slug}/`),
  create: (data) => post('/categories/', data),
  update: (slug, data) => patch(`/categories/${slug}/`, data),
  delete: (slug) => del(`/categories/${slug}/`),
  listAttributes: (slug) => get(`/categories/${slug}/attributes/`),
  createAttribute: (slug, data) => post(`/categories/${slug}/attributes/`, data),
  updateAttribute: (slug, id, data) => patch(`/categories/${slug}/attributes/${id}/`, data),
  deleteAttribute: (slug, id) => del(`/categories/${slug}/attributes/${id}/`),
}
