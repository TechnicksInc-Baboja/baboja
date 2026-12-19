import { useCallback, useEffect, useRef, useState } from 'react'
import { Alert } from 'react-native'

import { useSession } from '../context/SessionContext'
import { fetchContactAccess } from '../services/api/contactAccessHandlers'
import { ensureContactAccess } from '../utils/contactAccess'

export default function useChatContactAccess({
  audience,
  enabled = true,
  conversationId = null,
} = {}) {
  const { isAuthenticated, role } = useSession()
  const accessAudience = audience || role
  const canCheckAccess = isAuthenticated
    && (accessAudience === 'buyer' || accessAudience === 'seller')
  const [accessExpired, setAccessExpired] = useState(false)
  const [accessCheckError, setAccessCheckError] = useState(null)
  const [renewing, setRenewing] = useState(false)
  const [fee, setFee] = useState(null)
  const [durationDays, setDurationDays] = useState(null)
  const requestVersionRef = useRef(0)
  const renewalInFlightRef = useRef(false)

  useEffect(() => {
    if (!enabled || !canCheckAccess) return undefined

    let active = true
    const requestVersion = requestVersionRef.current
    const relationship = conversationId
      ? { conversation_id: conversationId }
      : undefined
    fetchContactAccess(accessAudience, relationship)
      .then((access) => {
        if (!active || requestVersion !== requestVersionRef.current) return
        if (typeof access?.has_access !== 'boolean') {
          setAccessCheckError('The server returned an invalid contact-access response.')
          return
        }
        setAccessExpired(!access.has_access)
        setFee(access.fee ?? null)
        setDurationDays(access.duration_days ?? null)
        setAccessCheckError(null)
      })
      .catch((error) => {
        if (!active || requestVersion !== requestVersionRef.current) return
        setAccessCheckError(error?.message || 'Could not check contact access.')
      })

    return () => {
      active = false
    }
  }, [accessAudience, canCheckAccess, conversationId, enabled])

  const markAccessExpired = useCallback(() => {
    requestVersionRef.current += 1
    setAccessExpired(true)
    setAccessCheckError(null)
  }, [])

  const renewAccess = useCallback(async ({ scope } = {}) => {
    if (!canCheckAccess || renewalInFlightRef.current) return false

    renewalInFlightRef.current = true
    if (scope !== 'call') requestVersionRef.current += 1
    setRenewing(true)
    try {
      const relationship = conversationId
        ? { conversation_id: conversationId }
        : undefined
      const accessParams = scope === 'call'
        ? { ...relationship, scope }
        : relationship
      const hasAccess = await ensureContactAccess(accessAudience, relationship, { scope })
      if (hasAccess) {
        const verifiedAccess = await fetchContactAccess(accessAudience, accessParams)
        if (verifiedAccess?.has_access !== true) {
          throw new Error('Payment was received, but contact access is still inactive. Check access before paying again.')
        }
        if (scope !== 'call') {
          setAccessExpired(false)
          setAccessCheckError(null)
        }
        setFee(verifiedAccess.fee ?? null)
        setDurationDays(verifiedAccess.duration_days ?? null)
      }
      return hasAccess
    } catch (error) {
      if (scope !== 'call') {
        setAccessCheckError(error?.message || 'Could not renew contact access.')
      }
      Alert.alert(
        'Could not renew access',
        error?.message || 'Please try again.',
      )
      return false
    } finally {
      renewalInFlightRef.current = false
      setRenewing(false)
    }
  }, [accessAudience, canCheckAccess, conversationId])

  return {
    accessExpired: canCheckAccess && accessExpired,
    accessCheckError: canCheckAccess ? accessCheckError : null,
    fee,
    durationDays,
    markAccessExpired,
    renewAccess,
    renewing,
  }
}
