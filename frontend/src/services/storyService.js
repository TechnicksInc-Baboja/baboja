import { get, post, del, uploadForm } from './api'

export const storyService = {
  /** Ranked Story feed for the signed-in viewer (unviewed only). */
  feed: (params) => get('/stories/', params),
  /** The viewer's own Story history, including expired Stories. */
  mine: () => get('/stories/mine/'),
  /** Create a buyer Story; `formData` carries demand, body and media files. */
  create: (formData) => uploadForm('/stories/', formData),
  view: (id) => post(`/stories/${id}/view/`, {}),
  react: (id, reaction) => post(`/stories/${id}/react/`, { reaction }),
  unreact: (id) => del(`/stories/${id}/react/`),
  hide: (id) => post(`/stories/${id}/hide/`, {}),
  unhide: (id) => del(`/stories/${id}/hide/`),
  report: (id, payload) => post(`/stories/${id}/report/`, payload),
  remove: (id) => del(`/stories/${id}/`),
}
