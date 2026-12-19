import { useEffect, useRef, useState } from 'react'
import { Phone, PhoneOff, Video } from 'lucide-react'
import { useLocation, useNavigate } from 'react-router-dom'

import { useApp } from '../context/AppContext'
import { chatService } from '../services'
import './IncomingCallAlert.css'

const INCOMING_CALL_POLL_MS = 3_000

export default function IncomingCallAlert() {
  const { isAuthenticated } = useApp()
  const location = useLocation()
  const navigate = useNavigate()
  const [call, setCall] = useState(null)
  const [error, setError] = useState('')
  const requestInFlightRef = useRef(false)

  useEffect(() => {
    if (!isAuthenticated) {
      setCall(null)
      setError('')
      return undefined
    }

    let active = true
    const signaling = chatService.subscribeToCallEvents(({ event, payload }) => {
      if (event === 'call:incoming' && payload.call) {
        setCall({
          ...payload.call,
          initiator_name: payload.initiator_name,
          initiated_by_me: false,
        })
        setError('')
        return
      }

      const callId = payload.call_id ?? payload.call?.id
      if (
        callId
        && ['call:decline', 'call:busy', 'call:end', 'call:missed', 'call:failed']
          .includes(event)
      ) {
        setCall((current) => current?.id === callId ? null : current)
      }
    })

    const refresh = async () => {
      if (!active || requestInFlightRef.current || document.visibilityState !== 'visible') return
      requestInFlightRef.current = true
      try {
        const response = await chatService.getIncomingCalls()
        if (!active) return
        setCall(response.calls?.[0] || null)
        setError('')
      } catch (failure) {
        if (active) {
          setError(failure?.message || 'Could not check for incoming calls.')
        }
      } finally {
        requestInFlightRef.current = false
      }
    }

    refresh()
    const timer = window.setInterval(refresh, INCOMING_CALL_POLL_MS)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      active = false
      signaling.close()
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [isAuthenticated])

  if (!isAuthenticated) return null

  const selectedConversation = new URLSearchParams(location.search).get('conversation')
  const isViewingCall = location.pathname === '/chat'
    && String(selectedConversation || '') === String(call?.conversation_id || '')
  if (!call && !error) return null
  if (call && isViewingCall) return null

  const openCall = () => {
    navigate(`/chat?conversation=${call.conversation_id}`)
  }

  const declineCall = async () => {
    try {
      await chatService.endCall(call.id, { action: 'decline' })
      setCall(null)
      setError('')
    } catch (failure) {
      setError(failure?.message || 'Could not decline the call.')
    }
  }

  return (
    <aside className="incoming-call-alert" role="status" aria-live="polite">
      {call ? (
        <>
          <span className="incoming-call-alert__icon">
            {call.mode === 'video' ? <Video size={20} /> : <Phone size={19} />}
          </span>
          <div className="incoming-call-alert__copy">
            <strong>Incoming {call.mode} call</strong>
            <span>{call.initiator_name}</span>
          </div>
          <button type="button" className="incoming-call-alert__open" onClick={openCall}>
            Open call
          </button>
          <button
            type="button"
            className="incoming-call-alert__decline"
            aria-label="Decline incoming call"
            onClick={declineCall}
          >
            <PhoneOff size={17} />
          </button>
        </>
      ) : (
        <span className="incoming-call-alert__error">{error}</span>
      )}
    </aside>
  )
}
