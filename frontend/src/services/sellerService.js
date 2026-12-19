import { get } from './api'

const BASE = '/seller'

export const sellerService = {
  getMyCategories: () => get(`${BASE}/my-categories/`),
}
