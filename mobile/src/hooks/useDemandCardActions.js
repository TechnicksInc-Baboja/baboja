import { useCallback } from 'react'
import { Alert } from 'react-native'

import { useSession } from '../context/SessionContext'
import { createChatConversation } from '../services/api/chatHandlers'
import { toggleFollowUser } from '../services/api/handlers'
import { ensureContactAccess } from '../utils/contactAccess'

const COMING_SOON_MESSAGE =
  'This feature is currently under development and will be available in a future update.'

export function updateDemandFollowing(demands, buyerId, following) {
  return demands.map((demand) => (
    String(demand.buyer_id) === String(buyerId)
      ? { ...demand, buyer_is_following: following }
      : demand
  ))
}

export default function useDemandCardActions({ router, onFollowResult }) {
  const { isSeller, user } = useSession()

  const followBuyer = useCallback(async (demand) => {
    const buyerId = demand?.buyer_id
    if (
      !isSeller
      || buyerId == null
      || String(buyerId) === String(user?.id)
    ) return

    try {
      const result = await toggleFollowUser(buyerId)
      if (typeof result?.following !== 'boolean') {
        throw new Error('The server returned an invalid follow status.')
      }
      onFollowResult?.(buyerId, result.following)
    } catch (error) {
      Alert.alert(
        'Could not update follow',
        error?.message || 'Please try again.'
      )
    }
  }, [isSeller, onFollowResult, user?.id])

  const messageBuyer = useCallback(async (demand) => {
    if (!isSeller || demand?.id == null) return
    try {
      const hasContactAccess = await ensureContactAccess(
        'seller',
        { buyer_request_id: demand.id },
      )
      if (!hasContactAccess) return
      const conversation = await createChatConversation(demand.id)
      router.push(`/chat/${conversation.id}`)
    } catch (error) {
      Alert.alert(
        'Could not start a conversation',
        error?.message || 'Please try again.'
      )
    }
  }, [isSeller, router])

  const viewBuyerReviews = useCallback((buyerId) => {
    if (buyerId == null) return
    router.push(`/buyers/${buyerId}`)
  }, [router])

  const showSocialComingSoon = useCallback(() => {
    Alert.alert('Coming Soon', COMING_SOON_MESSAGE)
  }, [])

  return {
    followBuyer,
    messageBuyer,
    viewBuyerReviews,
    showSocialComingSoon,
  }
}
