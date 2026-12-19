import { get, patch, post } from './api'

export const discoveryService = {
  /** Role-aware demand feed: for-you | following | nearby | latest. */
  feed: (params) => get('/discovery/feed/', params),
  /** Public availability flags for discovery surfaces (booleans only). */
  status: () => get('/discovery/status/'),
  /** Explore landing payload: all sections, categories and locations. */
  explore: (params) => get('/discovery/explore/', params),
  /** One paginated section: trending | near-you | recommended | recent | diverse. */
  section: (section, params) => get(`/discovery/explore/${section}/`, params),
  categories: () => get('/discovery/categories/'),
  locations: () => get('/discovery/locations/'),
  /** Record a save/share/enquiry; detail views and offers are tracked server-side. */
  track: (payload) => post('/discovery/interactions/', payload),
  /**
   * Client-visible signals the server cannot see: demand/Story/Reel
   * impressions, Story completion and Reel replay. Accepts one event or an
   * array; the backend dedupes each one per actor/day.
   */
  trackEvents: (events) => post(
    '/discovery/events/',
    Array.isArray(events) ? { events } : events,
  ),
  /** Learned interests, personalisation switch and reset control. */
  preferences: () => get('/discovery/preferences/'),
  updatePreferences: (payload) => patch('/discovery/preferences/', payload),
  resetPreferences: () => post('/discovery/preferences/reset/'),
}
