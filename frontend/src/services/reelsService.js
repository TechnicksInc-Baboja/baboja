import { get, post, del, uploadForm } from './api'

/**
 * Buyer Reels. The feed endpoint already excludes Reels whose linked demand
 * is no longer an active opportunity, suspended Reels, blocked creators and
 * the viewer's own Reels.
 */
export const reelsService = {
  feed: (params) => get('/reels/', params),
  /** The caller's own Reel history, including expired and closed-demand Reels. */
  mine: () => get('/reels/mine/'),
  create: (formData) => uploadForm('/reels/', formData),
  thumbnail: (id, formData) => uploadForm(`/reels/${id}/thumbnail/`, formData),
  /**
   * List comments on a Reel.
   * @param {number|string} id Reel identifier
   * @returns {Promise<{count: number, results: object[]}>}
   */
  comments: (id) => get(`/reels/${id}/comments/`),
  /**
   * Add a comment to a Reel.
   * @param {number|string} id Reel identifier
   * @param {{content: string}} payload Comment content
   * @returns {Promise<object>}
   */
  comment: (id, payload) => post(`/reels/${id}/comments/`, payload),
  /**
   * Read the caller's 24-hour buyer-Reel comment pass.
   * @returns {Promise<{has_access: boolean, fee: string, duration_hours: number}>}
   */
  commentAccess: () => get('/reels/comment-access/'),
  /**
   * Buy the caller's 24-hour buyer-Reel comment pass from their wallet.
   * @returns {Promise<object>}
   */
  purchaseCommentAccess: () => post('/reels/comment-access/', {}),
  view: (id, payload) => post(`/reels/${id}/view/`, payload),
  like: (id) => post(`/reels/${id}/like/`, {}),
  unlike: (id) => del(`/reels/${id}/like/`),
  save: (id) => post(`/reels/${id}/save/`, {}),
  unsave: (id) => del(`/reels/${id}/save/`),
  share: (id) => post(`/reels/${id}/share/`, {}),
  report: (id, payload) => post(`/reels/${id}/report/`, payload),
  remove: (id) => del(`/reels/${id}/`),
}
