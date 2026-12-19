import { get } from './api'

export const searchService = {
  search: (params) => get('/demands/search/', params),
  suggestions: (q) => get('/demands/search/suggestions/', { q }),
}
