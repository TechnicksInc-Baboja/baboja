import { get, post } from './api'

export const subscriptionService = {
  listPlans:        (params) => get('/plans/', params),
  listSubscriptions: (params) => get('/subscriptions/', params),
  subscribe:        (payload) => post('/subscriptions/', payload),
}
