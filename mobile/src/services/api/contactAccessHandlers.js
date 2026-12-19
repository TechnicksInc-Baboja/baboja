import { apiClient } from './client'

const CONTACT_ACCESS_PATHS = {
  buyer: '/buyer/contact-access/',
  seller: '/seller/contact-access/',
}

const CONTACT_PAYMENT_PATHS = {
  buyer: '/buyer/pay-contact-fee/',
  seller: '/seller/pay-contact-fee/',
}

export function fetchContactAccess(audience, params) {
  const query = new URLSearchParams(
    Object.entries(params ?? {})
      .filter(([, value]) => value !== null && value !== undefined && value !== ''),
  ).toString()
  const path = CONTACT_ACCESS_PATHS[audience]
  return apiClient.get(query ? `${path}?${query}` : path)
}

export function payContactAccessFee(audience, payload = {}) {
  return apiClient.post(CONTACT_PAYMENT_PATHS[audience], payload)
}
