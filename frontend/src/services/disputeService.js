import { get, post, patch, del, uploadForm, authToken, API_ORIGIN } from './api'

// Evidence downloads require the caller's JWT, so a plain <img src> / <a href>
// can no longer open them. Fetch the file with the token and hand back a blob.
async function downloadEvidence(fileUrl) {
  const url = new URL(fileUrl, API_ORIGIN).toString()
  const headers = {}
  const token = authToken.get()
  if (token) headers.Authorization = `Bearer ${token}`
  const response = await fetch(url, { headers })
  if (!response.ok) throw new Error('Could not load this evidence file.')
  return response.blob()
}

export const disputeService = {
  list:             (params)       => get('/disputes/', params),
  get:              (id)           => get(`/disputes/${id}/`),
  create:           (payload)      => post('/disputes/', payload),
  assign:           (id)           => post(`/disputes/${id}/assign/`),
  resolve:          (id, payload)  => patch(`/disputes/${id}/`, payload),
  uploadEvidence:   (id, formData) => uploadForm(`/disputes/${id}/evidence/`, formData),
  downloadEvidence,
  deleteEvidence:   (id)           => del(`/dispute-evidence/${id}/`),
}
