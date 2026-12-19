import { Alert, Platform } from 'react-native'

import {
  fetchContactAccess,
  payContactAccessFee,
} from '../services/api/contactAccessHandlers'

export function isContactAccessError(error) {
  const message = `${error?.data?.detail ?? ''} ${error?.message ?? ''}`
  return error?.data?.code === 'contact_access_expired'
    || error?.data?.detail?.code === 'contact_access_expired'
    || error?.data?.code === 'CONTACT_ACCESS_REQUIRED'
    || error?.data?.detail?.code === 'CONTACT_ACCESS_REQUIRED'
    || /contact access.{0,40}(?:expired|renew)/i.test(message)
}

function requestConfirmation(title, message, confirmLabel) {
  if (Platform.OS === 'web') {
    return Promise.resolve(window.confirm(`${title}\n\n${message}`))
  }

  return new Promise((resolve) => {
    Alert.alert(title, message, [
      { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
      { text: confirmLabel, onPress: () => resolve(true) },
    ], { cancelable: true, onDismiss: () => resolve(false) })
  })
}

function showPaymentError(message) {
  if (Platform.OS === 'web') {
    window.alert(message)
    return
  }
  Alert.alert('Contact access payment failed', message)
}

export async function ensureContactAccess(audience, relationship, { scope } = {}) {
  const accessParams = scope === 'call'
    ? { ...relationship, scope }
    : relationship
  const access = await fetchContactAccess(audience, accessParams)
  if (access?.has_access) return true

  if (access?.fee == null || access?.duration_days == null) {
    throw new Error('Current contact-access pricing is unavailable.')
  }

  const roleLabel = audience === 'buyer' ? 'seller' : 'buyer'
  const confirmed = await requestConfirmation(
    scope === 'call' ? 'Call access required' : 'Contact access expired',
    scope === 'call'
      ? `Your own ₦${access.fee} platform contact fee must be active to place or answer calls. It provides ${access.duration_days} days of call access. Incoming calls will keep ringing while the caller remains on the call; you can answer after payment.`
      : `Your contact access is not active. The existing ₦${access.fee} fee provides ${access.duration_days} days (72 hours) of contact access to ${roleLabel}s. If the other participant already has valid access, you will not be charged again.`,
    `Pay ₦${access.fee}`,
  )
  if (!confirmed) return false

  try {
    const payment = await payContactAccessFee(audience, accessParams)
    if (payment?.has_access !== true) {
      throw new Error('The server could not activate contact access. Please try again.')
    }
    const verifiedAccess = await fetchContactAccess(audience, accessParams)
    if (verifiedAccess?.has_access !== true) {
      throw new Error('Payment was received, but contact access could not be verified. Check access before paying again.')
    }
    const durationHours = Number(verifiedAccess.duration_days || access.duration_days) * 24
    const message = scope === 'call'
      ? `Your call access is now active for ${durationHours} hours. You can now place or answer calls.`
      : `Your contact access is now active for ${durationHours} hours. You can continue using available messaging and calling features.`
    if (Platform.OS === 'web') {
      window.alert(`Contact access activated\n\n${message}`)
    } else {
      Alert.alert('Contact access activated', message)
    }
    return true
  } catch (error) {
    showPaymentError(error?.message ?? 'Could not process the contact-access payment.')
    return false
  }
}
