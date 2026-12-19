import { useCallback, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { walletService } from '../../services'
import { useApp } from '../../context/AppContext'

/**
 * Shared contact-access gate.
 *
 * The backend charges ₦500 for 3 days of contact access — sellers to offer and
 * message buyers, buyers to negotiate with and message sellers. This hook
 * checks the access state *before* navigating, so the charge always happens
 * from an explicit confirmation instead of silently inside a request.
 *
 * The audience follows the signed-in role: buyers use the buyer endpoints,
 * everyone else uses the seller ones.
 *
 * Usage:
 *
 *   const gate = useContactFeeGate()
 *   gate.ensureAccess(() => nav('/messages', { state: { ... } }))
 *   ...
 *   <ContactFeeModal gate={gate} />
 */
export function useContactFeeGate({ audience: audienceOverride } = {}) {
  const nav = useNavigate()
  const { user, refreshUser } = useApp()
  const audience = audienceOverride ?? (user?.is_buyer === true ? 'buyer' : 'seller')
  const pendingActionRef = useRef(null)
  const pendingSuccessRef = useRef(null)
  const pendingScopeRef = useRef('relationship')
  const relationshipRef = useRef(null)
  const payingRef = useRef(false)
  const [access, setAccess] = useState(null)
  const [modal, setModal] = useState(null)
  const [paying, setPaying] = useState(false)
  const [errorMessage, setErrorMessage] = useState('')

  const openModal = useCallback((result, action, relationship, scope) => {
    setAccess(result ? { ...result, scope } : null)
    pendingActionRef.current = action ?? null
    pendingSuccessRef.current = null
    pendingScopeRef.current = scope
    relationshipRef.current = relationship ?? null
    setModal('confirm')
  }, [])

  /**
   * Run `action` immediately when the account already has contact access,
   * otherwise open the confirmation modal and run it after payment.
   */
  const ensureAccess = useCallback(async (
    action,
    relationship,
    { onSuccess, scope = 'relationship' } = {},
  ) => {
    if (!['relationship', 'call'].includes(scope)) {
      throw new Error(`Unsupported contact-access scope: ${scope}`)
    }
    const accessParams = scope === 'call'
      ? { ...relationship, scope }
      : relationship
    let result
    try {
      result = audience === 'buyer'
        ? await walletService.getBuyerContactAccess(accessParams)
        : await walletService.getContactAccess(accessParams)
    } catch {
      pendingActionRef.current = null
      pendingSuccessRef.current = null
      pendingScopeRef.current = 'relationship'
      relationshipRef.current = null
      setErrorMessage('Could not load the current contact-access fee. Please try again.')
      setModal('error')
      return false
    }

    if (result?.has_access) {
      await action?.()
      return true
    }

    openModal(result, action, relationship, scope)
    pendingSuccessRef.current = onSuccess ?? null
    return false
  }, [openModal, audience])

  const closeModal = useCallback(() => {
    if (paying) return
    setModal(null)
    pendingActionRef.current = null
    pendingSuccessRef.current = null
    pendingScopeRef.current = 'relationship'
    relationshipRef.current = null
  }, [paying])

  const confirmPay = useCallback(async () => {
    if (payingRef.current) return false
    payingRef.current = true
    setPaying(true)
    const relationship = relationshipRef.current ?? {}
    const scope = pendingScopeRef.current
    const accessParams = scope === 'call'
      ? { ...relationship, scope }
      : relationship
    let verifiedAccess
    try {
      const payment = audience === 'buyer'
        ? await walletService.payBuyerContactFee(accessParams)
        : await walletService.payContactFee(accessParams)
      if (payment?.has_access !== true) {
        throw new Error('The server could not activate contact access. Please check your access before trying to pay again.')
      }

      verifiedAccess = audience === 'buyer'
        ? await walletService.getBuyerContactAccess(accessParams)
        : await walletService.getContactAccess(accessParams)
      if (verifiedAccess?.has_access !== true) {
        throw new Error('Payment was received, but contact access could not be verified. Check access before paying again.')
      }
    } catch (err) {
      const data = err?.data ?? {}
      if (!data.has_access && data.error?.includes('No wallet')) {
        setModal('noWallet')
      } else if (
        !data.has_access
        && data.balance !== undefined
        && Number(data.balance) < Number(data.fee ?? 0)
      ) {
        setModal('fund')
      } else {
        setErrorMessage(data?.error ?? 'Failed to process payment. Please try again.')
        setModal('error')
      }
      if (!data.error && err?.message) setErrorMessage(err.message)
      return false
    } finally {
      payingRef.current = false
      setPaying(false)
    }

    setAccess({ ...verifiedAccess, scope })
    setModal(null)
    const action = pendingActionRef.current
    const onSuccess = pendingSuccessRef.current
    pendingActionRef.current = null
    pendingSuccessRef.current = null
    pendingScopeRef.current = 'relationship'
    relationshipRef.current = null
    try {
      await refreshUser?.()
      await action?.()
      await onSuccess?.(verifiedAccess)
    } catch (actionError) {
      setErrorMessage(
        `Contact access is active, but the account or requested action could not refresh: ${actionError?.message || 'Please try again.'}`,
      )
      setModal('actionError')
    }
    return true
  }, [refreshUser, audience])

  const goToWallet = useCallback(() => {
    setModal(null)
    pendingActionRef.current = null
    pendingSuccessRef.current = null
    pendingScopeRef.current = 'relationship'
    relationshipRef.current = null
    nav('/wallet')
  }, [nav])

  return {
    audience,
    access,
    modal,
    paying,
    errorMessage,
    ensureAccess,
    closeModal,
    confirmPay,
    goToWallet,
  }
}
