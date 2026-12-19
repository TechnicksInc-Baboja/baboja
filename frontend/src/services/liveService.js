import { get, post } from './api'

export const liveService = {
  list:  (params) => get('/live-sessions/', params),
  get:   (id)     => get(`/live-sessions/${id}/`),
  create: (payload) => post('/live-sessions/', payload),
}
