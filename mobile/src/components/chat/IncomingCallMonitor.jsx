import { usePathname, router } from 'expo-router'
import { useEffect, useRef } from 'react'
import { Alert, AppState, Platform } from 'react-native'

import { useSession } from '../../context/SessionContext'
import { endCall, fetchIncomingCalls } from '../../services/api/callHandlers'

const POLL_INTERVAL_MS = 4000

export default function IncomingCallMonitor() {
  const { isAuthenticated } = useSession()
  const pathname = usePathname()
  const announcedCallsRef = useRef(new Set())

  useEffect(() => {
    if (!isAuthenticated || Platform.OS === 'web') return undefined

    let active = true
    let timer
    const poll = async () => {
      try {
        const response = await fetchIncomingCalls()
        const calls = Array.isArray(response?.calls) ? response.calls : []
        const currentConversationId = pathname.match(/^\/(?:chat|messages)\/(\d+)/)?.[1]

        calls.forEach((call) => {
          if (announcedCallsRef.current.has(call.id)) return
          if (String(call.conversation_id) === currentConversationId) return
          announcedCallsRef.current.add(call.id)
          Alert.alert(
            `Incoming ${call.mode === 'video' ? 'video' : 'voice'} call`,
            `${call.initiator_name || 'A contact'} is calling.`,
            [
              {
                text: 'Decline',
                style: 'cancel',
                onPress: () => endCall(call.id, 'decline').catch((error) => {
                  Alert.alert(
                    'Could not decline call',
                    error?.message || 'The call could not be declined. Open the conversation to respond.',
                  )
                }),
              },
              {
                text: 'Open conversation',
                onPress: () => router.push(`/chat/${call.conversation_id}`),
              },
            ],
            { cancelable: false },
          )
        })
      } catch (error) {
        if (__DEV__) console.warn('[calls] Incoming call poll failed:', error)
      }

      if (active && AppState.currentState === 'active') {
        timer = setTimeout(poll, POLL_INTERVAL_MS)
      }
    }

    const appStateSubscription = AppState.addEventListener('change', (state) => {
      if (state === 'active' && active) {
        if (timer) clearTimeout(timer)
        poll()
      } else if (timer) {
        clearTimeout(timer)
      }
    })

    poll()
    return () => {
      active = false
      if (timer) clearTimeout(timer)
      appStateSubscription.remove()
    }
  }, [isAuthenticated, pathname])

  return null
}
