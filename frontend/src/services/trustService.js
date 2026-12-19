import { get } from './api'

export const trustService = {
  getMyScore:  ()              => get('/trust-score/'),
  getUserScore: (userId)       => get(`/trust-score/${userId}/`),
}
