import { useCallback, useEffect, useState } from 'react'

import { walletService } from '../../services'
import { useApp } from '../../context/AppContext'

const ACCESS_ERROR_CODE = 'contact_access_expired'

/**
 * True when an API error means the seller's paid contact access has expired.
 *
 * The backend returns `403` with `{ detail, code: "contact_access_expired" }`.
 * Older/mocked responses may only carry the human-readable message, so the
 * text is checked as a fallback.
 */
export function isContactAccessError(error) {
  if (!error) return false
  const data = error.data ?? {}
  if ([ACCESS_ERROR_CODE, 'CONTACT_ACCESS_REQUIRED'].includes(data.code)) return true
  const message = typeof data.detail === 'string' ? data.detail : error.message
  return typeof message === 'string' && /contact access (?:has )?expired/i.test(message)
}

/**
 * Tracks whether the signed-in account can currently contact the other side.
 *
 * Sellers pay to contact buyers and buyers pay to negotiate with and message
 * sellers, so the probe follows the role (buyer endpoints for buyers). Reading
 * chats is never blocked. Knowing the access state up front lets the chat
 * surfaces show a "Renew access" action instead of a dead-end retry.
 */
export function useChatContactAccess({ enabled = true, conversationId = null } = {}) {
  const { user } = useApp()
  const isSeller = user?.is_seller === true
  const isBuyer = user?.is_buyer === true
  const audience = isBuyer ? 'buyer' : 'seller'
  const isGatedAccount = isBuyer || isSeller
  const [accessExpired, setAccessExpired] = useState(false)
  const [fee, setFee] = useState(null)
  const [durationDays, setDurationDays] = useState(null)

  const refresh = useCallback(async () => {
    if (!enabled || !isGatedAccount) {
      setAccessExpired(false)
      return false
    }
    // Tests and legacy integrations may not provide the wallet service.
    const probe = audience === 'buyer'
      ? walletService?.getBuyerContactAccess
      : walletService?.getContactAccess
    if (typeof probe !== 'function') return false
    try {
      const relationship = conversationId
        ? { conversation_id: conversationId }
        : undefined
      const result = await probe(relationship)
      if (result && typeof result.has_access === 'boolean') {
        setAccessExpired(!result.has_access)
        setFee(result.fee ?? null)
        setDurationDays(result.duration_days ?? null)
        return !result.has_access
      }
    } catch {
      // The probe is advisory: reads still work if it fails.
    }
    return false
  }, [enabled, isGatedAccount, audience, conversationId])

  useEffect(() => {
    refresh()
  }, [refresh])

  const markAccessExpired = useCallback(() => setAccessExpired(true), [])

  return {
    accessExpired,
    fee,
    durationDays,
    isSeller,
    isBuyer,
    isGatedAccount,
    audience,
    refresh,
    markAccessExpired,
  }
}
