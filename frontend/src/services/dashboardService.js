import { get } from './api'

export const dashboardService = {
  getStats: () => get('/dashboard/stats/'),
}
