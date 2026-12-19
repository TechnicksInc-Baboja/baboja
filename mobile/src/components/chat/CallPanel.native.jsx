import { Feather } from '@expo/vector-icons'
import { router } from 'expo-router'
import { useCallback, useEffect, useRef, useState } from 'react'
import { NativeModules, Platform, Pressable, StyleSheet, Text, View } from 'react-native'

import Avatar from '../common/Avatar'
import { colors, radii, spacing, typography } from '../../theme'
import {
  answerCall as answerCallRequest,
  endCall as endCallRequest,
  fetchCallConfiguration,
  fetchCallSession,
  fetchConversationCall,
  sendCallCandidate,
  startConversationCall,
} from '../../services/api/callHandlers'
import { openCallSocket } from '../../services/callSignaling'
import { isContactAccessError } from '../../utils/contactAccess'

const nativeCallModulesAvailable = Boolean(NativeModules.WebRTCModule)
const inCallManagerAvailable = Boolean(NativeModules.InCallManager)
const webRtc = nativeCallModulesAvailable ? require('react-native-webrtc') : {}
const {
  mediaDevices,
  RTCPeerConnection,
  RTCSessionDescription,
  RTCView,
} = webRtc
const InCallManager = inCallManagerAvailable
  ? require('react-native-incall-manager').default
  : null

const { fontFamily, sizes, weights } = typography
const POLL_INTERVAL_MS = 4000
const NATIVE_CALL_MODULES_MESSAGE =
  `WebRTC support is not installed in this ${Platform.OS} app. Expo Go does not include WebRTC; install a development or production build with the configured WebRTC plugin.`
const SPEAKER_ROUTING_MESSAGE = 'Speaker output selection is unavailable in this build.'
const ACTIVE_CALL_STATUSES = new Set(['ringing', 'connected'])
const STATUS_LABELS = {
  ringing: 'Ringing',
  connected: 'Connected',
  declined: 'Declined',
  missed: 'Missed',
  busy: 'Busy',
  failed: 'Call failed',
  ended: 'Call ended',
  cancelled: 'Call cancelled',
}

function description(value, expectedType) {
  if (!value || typeof value !== 'object' || typeof value.sdp !== 'string' || !value.sdp.trim()) {
    throw new Error('The call description is missing or invalid. Please try again.')
  }
  const type = value.type || expectedType
  if (type !== expectedType) {
    throw new Error('The call description is invalid. Please end the call and try again.')
  }
  return { type, sdp: value.sdp }
}

function formatCallDuration(seconds) {
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)
  const remainingSeconds = seconds % 60
  const time = [minutes, remainingSeconds]
    .map((part) => String(part).padStart(2, '0'))
    .join(':')
  return hours ? `${String(hours).padStart(2, '0')}:${time}` : time
}

function getMediaErrorMessage(error) {
  if (['NotAllowedError', 'PermissionDeniedError', 'NotAuthorizedError'].includes(error?.name)) {
    return 'Allow the requested microphone or camera permission in your device settings to place this call.'
  }
  if (['NotFoundError', 'DevicesNotFoundError'].includes(error?.name)) {
    return 'A required microphone or camera is not available on this device.'
  }
  if (['NotReadableError', 'TrackStartError'].includes(error?.name)) {
    return 'The microphone or camera is already being used by another app.'
  }
  return error?.message || 'The call could not access your microphone or camera.'
}

export default function CallPanel({ conversation, contactAccess }) {
  const conversationId = String(conversation.id)
  const renewAccess = contactAccess.renewAccess
  const renewingAccess = contactAccess.renewing
  const contactFee = contactAccess.fee ?? '500'
  const contactDurationDays = contactAccess.durationDays ?? 3
  const [callInfo, setCallInfo] = useState(null)
  const [call, setCall] = useState(null)
  const [localStream, setLocalStream] = useState(null)
  const [remoteStream, setRemoteStream] = useState(null)
  const [busy, setBusy] = useState(false)
  const [muted, setMuted] = useState(false)
  const [cameraEnabled, setCameraEnabled] = useState(true)
  const [speakerEnabled, setSpeakerEnabled] = useState(false)
  const [mediaConnectionStatus, setMediaConnectionStatus] = useState('Connecting…')
  const [durationSeconds, setDurationSeconds] = useState(0)
  const [socketState, setSocketState] = useState('connecting')
  const [error, setError] = useState(null)
  const [accessActivated, setAccessActivated] = useState(false)

  const callRef = useRef(null)
  const peerRef = useRef(null)
  const socketRef = useRef(null)
  const localStreamRef = useRef(null)
  const pendingLocalCandidatesRef = useRef([])
  const pendingRemoteCandidatesRef = useRef([])
  const lastSignalIdRef = useRef(0)
  const handlingRef = useRef(false)
  const restartInProgressRef = useRef(false)
  const applyingAnswerRef = useRef(false)
  const restartIceRef = useRef(null)
  const restartDelayRef = useRef(null)
  const restartFailureRef = useRef(null)

  const setCurrentCall = useCallback((nextCall) => {
    callRef.current = nextCall
    setCall(nextCall)
  }, [])

  const markCallAccessRequired = useCallback(() => {
    setCallInfo((current) => ({ ...(current || {}), has_contact_access: false }))
    setAccessActivated(false)
  }, [])

  const cleanupMedia = useCallback(() => {
    peerRef.current?.close()
    peerRef.current = null
    localStreamRef.current?.getTracks().forEach((track) => track.stop())
    localStreamRef.current = null
    InCallManager?.stop()
    setLocalStream(null)
    setRemoteStream(null)
    pendingLocalCandidatesRef.current = []
    pendingRemoteCandidatesRef.current = []
    lastSignalIdRef.current = 0
    setMuted(false)
    setCameraEnabled(true)
    setSpeakerEnabled(false)
    setMediaConnectionStatus('Connecting…')
    restartInProgressRef.current = false
    applyingAnswerRef.current = false
    if (restartDelayRef.current) clearTimeout(restartDelayRef.current)
    if (restartFailureRef.current) clearTimeout(restartFailureRef.current)
    restartDelayRef.current = null
    restartFailureRef.current = null
  }, [])

  const failActiveCall = useCallback(async () => {
    const activeCall = callRef.current
    if (!activeCall?.id || !ACTIVE_CALL_STATUSES.has(activeCall.status) || handlingRef.current) return
    handlingRef.current = true
    try {
      const failedCall = await endCallRequest(activeCall.id, 'failed')
      setCurrentCall(failedCall)
    } catch (failureError) {
      setError(failureError?.message || 'The failed call could not be updated.')
    } finally {
      cleanupMedia()
      handlingRef.current = false
    }
  }, [cleanupMedia, setCurrentCall])

  const showError = useCallback((nextError) => {
    if (isContactAccessError(nextError)) {
      markCallAccessRequired()
      setError('Your own contact-access fee is required to place or answer calls.')
      return
    }
    setError(getMediaErrorMessage(nextError))
  }, [markCallAccessRequired])

  const requestIceRestart = useCallback(async () => {
    const peer = peerRef.current
    const activeCall = callRef.current
    if (!peer || activeCall?.status !== 'connected') return
    if (!activeCall.initiated_by_me) {
      socketRef.current?.send('call:reconnect', { call_id: activeCall.id })
      return
    }
    if (restartInProgressRef.current) return
    restartInProgressRef.current = true
    setMediaConnectionStatus('Reconnecting…')
    try {
      const offer = await peer.createOffer({ iceRestart: true })
      if (peerRef.current !== peer || callRef.current?.id !== activeCall.id) return
      await peer.setLocalDescription(offer)
      const sent = socketRef.current?.send('call:offer', {
        call_id: activeCall.id,
        offer: description(peer.localDescription, 'offer'),
      })
      if (!sent) throw new Error('Call signaling is reconnecting. Please wait.')
      if (restartFailureRef.current) clearTimeout(restartFailureRef.current)
      restartFailureRef.current = setTimeout(() => {
        if (peerRef.current === peer && peer.connectionState !== 'connected') {
          restartInProgressRef.current = false
          setMediaConnectionStatus('Connection failed')
          failActiveCall()
        }
      }, 15000)
    } catch (restartError) {
      restartInProgressRef.current = false
      showError(restartError)
    }
  }, [failActiveCall, showError])
  useEffect(() => {
    restartIceRef.current = requestIceRestart
  }, [requestIceRestart])

  const flushRemoteCandidates = useCallback(async () => {
    const peer = peerRef.current
    if (!peer?.remoteDescription) return
    const candidates = pendingRemoteCandidatesRef.current.splice(0)
    for (const candidate of candidates) {
      await peer.addIceCandidate(candidate)
    }
  }, [])

  const applyRemoteAnswer = useCallback(async (peer, callId, answer) => {
    if (
      peerRef.current !== peer
      || String(callRef.current?.id) !== String(callId)
      || peer.signalingState !== 'have-local-offer'
      || applyingAnswerRef.current
    ) return
    applyingAnswerRef.current = true
    try {
      await peer.setRemoteDescription(
        new RTCSessionDescription(description(answer, 'answer')),
      )
      if (
        peerRef.current !== peer
        || String(callRef.current?.id) !== String(callId)
      ) return
      await flushRemoteCandidates()
      restartInProgressRef.current = false
      if (restartFailureRef.current) clearTimeout(restartFailureRef.current)
      restartFailureRef.current = null
    } finally {
      applyingAnswerRef.current = false
    }
  }, [flushRemoteCandidates])

  const addRemoteCandidate = useCallback(async (candidate, signalId = null) => {
    if (signalId != null && signalId <= lastSignalIdRef.current) return
    if (signalId != null) lastSignalIdRef.current = signalId
    const peer = peerRef.current
    if (!peer?.remoteDescription) {
      pendingRemoteCandidatesRef.current.push(candidate)
      return
    }
    await peer.addIceCandidate(candidate)
  }, [])

  const sendLocalCandidate = useCallback(async (candidate) => {
    const activeCall = callRef.current
    if (
      !activeCall?.id
      || (
        activeCall.status !== 'connected'
        && !(activeCall.status === 'ringing' && activeCall.initiated_by_me)
      )
    ) {
      pendingLocalCandidatesRef.current.push(candidate)
      return
    }
    try {
      if (socketRef.current?.send('call:ice_candidate', {
        call_id: activeCall.id,
        candidate,
      })) return
      await sendCallCandidate(activeCall.id, candidate)
    } catch (sendError) {
      showError(sendError)
    }
  }, [showError])

  const flushLocalCandidates = useCallback(() => {
    const candidates = pendingLocalCandidatesRef.current.splice(0)
    candidates.forEach((candidate) => {
      sendLocalCandidate(candidate)
    })
  }, [sendLocalCandidate])

  const createPeer = useCallback(async (mode) => {
    if (!nativeCallModulesAvailable) {
      throw new Error(NATIVE_CALL_MODULES_MESSAGE)
    }
    const configuration = await fetchCallConfiguration()
    if (!configuration.enabled) {
      throw new Error('In-app calling is currently unavailable.')
    }

    if (!mediaDevices?.getUserMedia) {
      throw new Error('Voice and video calls are not supported in this mobile build.')
    }
    const stream = await mediaDevices.getUserMedia({
      audio: true,
      video: mode === 'video' ? { facingMode: 'user' } : false,
    })
    localStreamRef.current = stream
    setLocalStream(stream)
    const useSpeaker = mode === 'video'
    if (InCallManager) {
      InCallManager.start({ media: mode })
      InCallManager.setForceSpeakerphoneOn(useSpeaker)
      setSpeakerEnabled(useSpeaker)
    }

    const peer = new RTCPeerConnection({
      iceServers: configuration.ice_servers || [],
    })
    peerRef.current = peer
    stream.getTracks().forEach((track) => peer.addTrack(track, stream))
    peer.addEventListener('icecandidate', (event) => {
      if (event.candidate) {
        const candidate = event.candidate.toJSON()
        if (typeof candidate?.candidate === 'string' && candidate.candidate.trim()) {
          sendLocalCandidate(candidate)
        }
      }
    })
    peer.addEventListener('track', (event) => {
      const incomingStream = event.streams?.[0]
      if (incomingStream) setRemoteStream(incomingStream)
    })
    peer.addEventListener('connectionstatechange', () => {
      if (peer.connectionState === 'connected') {
        setMediaConnectionStatus('Connected')
        restartInProgressRef.current = false
        if (restartDelayRef.current) clearTimeout(restartDelayRef.current)
        if (restartFailureRef.current) clearTimeout(restartFailureRef.current)
        restartDelayRef.current = null
        restartFailureRef.current = null
      } else if (peer.connectionState === 'connecting') {
        setMediaConnectionStatus('Connecting…')
      } else if (peer.connectionState === 'disconnected') {
        setMediaConnectionStatus('Reconnecting…')
        if (!restartDelayRef.current) {
          restartDelayRef.current = setTimeout(() => {
            restartDelayRef.current = null
            restartIceRef.current?.()
          }, 3000)
        }
      } else if (peer.connectionState === 'failed') {
        setMediaConnectionStatus('Reconnecting…')
        restartIceRef.current?.()
      }
    })
    return peer
  }, [sendLocalCandidate])

  const refreshConversationCall = useCallback(async () => {
    const result = await fetchConversationCall(conversationId)
    setCallInfo(result)
    if (result.call) {
      setCurrentCall(result.call)
    } else {
      if (ACTIVE_CALL_STATUSES.has(callRef.current?.status)) cleanupMedia()
      setCurrentCall(null)
    }
    return result
  }, [cleanupMedia, conversationId, setCurrentCall])

  const syncCallDetails = useCallback(async (activeCall) => {
    if (!activeCall?.id) return
    const result = await fetchCallSession(activeCall.id, {
      afterId: lastSignalIdRef.current,
    })
    const syncedCall = {
      ...activeCall,
      ...result.call,
      offer: activeCall.offer ?? result.call?.offer,
    }
    setCurrentCall(syncedCall)
    if (!ACTIVE_CALL_STATUSES.has(syncedCall?.status)) cleanupMedia()
    for (const signal of result.signals || []) {
      await addRemoteCandidate(signal.candidate, signal.id)
    }
    if (
      syncedCall?.initiated_by_me
      && syncedCall.status === 'connected'
      && syncedCall.answer
      && !peerRef.current?.remoteDescription
    ) {
      const peer = peerRef.current
      await applyRemoteAnswer(peer, syncedCall.id, syncedCall.answer)
    }
  }, [
    addRemoteCandidate,
    applyRemoteAnswer,
    cleanupMedia,
    setCurrentCall,
  ])

  const handleSocketEvent = useCallback(async (envelope) => {
    const { event, payload } = envelope
    if (event === 'call:unavailable' || event === 'call:failed') {
      if (payload.code === 'contact_access_expired' || payload.code === 'CONTACT_ACCESS_REQUIRED') {
        markCallAccessRequired()
      }
      setError(payload.detail || 'Call signaling failed.')
      return
    }

    if (
      event === 'call:offer'
      && payload.call_id === callRef.current?.id
      && callRef.current?.status === 'connected'
      && payload.offer
      && peerRef.current
    ) {
      try {
        const peer = peerRef.current
        await peer.setRemoteDescription(
          new RTCSessionDescription(description(payload.offer, 'offer')),
        )
        await flushRemoteCandidates()
        const answer = await peer.createAnswer()
        await peer.setLocalDescription(answer)
        const sent = socketRef.current?.send('call:answer', {
          call_id: payload.call_id,
          answer: description(peer.localDescription, 'answer'),
        })
        if (!sent) throw new Error('Call signaling disconnected during reconnection.')
      } catch (offerError) {
        showError(offerError)
      }
      return
    }

    if (event === 'call:ice_candidate') {
      if (payload.call_id === callRef.current?.id && payload.candidate) {
        try {
          await addRemoteCandidate(payload.candidate, payload.signal_id)
        } catch (candidateError) {
          showError(candidateError)
        }
      }
      return
    }

    if (
      event === 'call:answer'
      && payload.call_id === callRef.current?.id
      && payload.answer
      && peerRef.current
    ) {
      try {
        await applyRemoteAnswer(peerRef.current, payload.call_id, payload.answer)
      } catch (answerError) {
        showError(answerError)
      }
    }

    if (
      event === 'call:reconnect'
      && payload.call_id === callRef.current?.id
      && callRef.current?.initiated_by_me
    ) {
      restartIceRef.current?.()
    }

    const eventCall = payload.call
    if (
      eventCall
      && String(eventCall.conversation_id) === conversationId
      && ACTIVE_CALL_STATUSES.has(eventCall.status)
    ) {
      setCurrentCall(eventCall)
    }

    const matchingCall = !payload.call_id
      || String(payload.call_id) === String(callRef.current?.id)
    if (
      event === 'call:incoming'
      || event === 'call:offer'
      || event === 'call:answer'
      || event === 'call:accept'
      || event === 'call:reconnect'
      || (matchingCall && ['call:end', 'call:decline', 'call:busy', 'call:missed'].includes(event))
    ) {
      try {
        await refreshConversationCall()
      } catch (refreshError) {
        if (__DEV__) console.warn('[calls] Signaling state refresh failed:', refreshError)
      }
    }
  }, [
    addRemoteCandidate,
    applyRemoteAnswer,
    markCallAccessRequired,
    conversationId,
    flushRemoteCandidates,
    refreshConversationCall,
    setCurrentCall,
    showError,
  ])

  useEffect(() => {
    let active = true
    const socket = openCallSocket({
      onEvent: (envelope) => {
        if (active) handleSocketEvent(envelope)
      },
      onState: (state) => {
        if (!active) return
        setSocketState(state)
        if (state === 'connected' && callRef.current?.id) {
          socket.send('call:reconnect', { call_id: callRef.current.id })
          if (
            callRef.current.initiated_by_me
            && ['failed', 'disconnected'].includes(peerRef.current?.iceConnectionState)
          ) {
            restartIceRef.current?.()
          }
        }
      },
      onError: (socketError) => {
        if (active) setError(socketError?.message || 'Call signaling is reconnecting.')
      },
    })
    socketRef.current = socket
    return () => {
      active = false
      socket.close()
      socketRef.current = null
    }
  }, [handleSocketEvent])

  useEffect(() => {
    let cancelled = false
    let timer
    const poll = async () => {
      try {
        const activeCall = callRef.current
        if (ACTIVE_CALL_STATUSES.has(activeCall?.status)) {
          await syncCallDetails(activeCall)
        } else {
          await refreshConversationCall()
        }
      } catch (pollError) {
        if (!cancelled) {
          if (isContactAccessError(pollError)) {
            markCallAccessRequired()
          } else if (__DEV__) {
            console.warn('[calls] Call status poll failed:', pollError)
          }
        }
      }
      if (!cancelled) timer = setTimeout(poll, POLL_INTERVAL_MS)
    }
    poll()
    return () => {
      cancelled = true
      if (timer) clearTimeout(timer)
    }
  }, [markCallAccessRequired, refreshConversationCall, syncCallDetails])

  useEffect(() => () => {
    const activeCall = callRef.current
    if (activeCall?.id && ACTIVE_CALL_STATUSES.has(activeCall.status)) {
      const action = activeCall.status === 'ringing'
        ? activeCall.initiated_by_me ? 'cancel' : 'decline'
        : 'end'
      endCallRequest(activeCall.id, action).catch((cleanupError) => {
        if (__DEV__) console.warn('[calls] Could not close call after leaving conversation:', cleanupError)
      })
    }
    cleanupMedia()
  }, [cleanupMedia])

  const start = useCallback(async (mode) => {
    if (busy || handlingRef.current) return
    handlingRef.current = true
    setBusy(true)
    setError(null)
    setAccessActivated(false)
    try {
      let access = await refreshConversationCall()
      if (ACTIVE_CALL_STATUSES.has(access.call?.status)) {
        throw new Error('There is already an active call in this conversation.')
      }
      if (!access.can_initiate) {
        throw new Error('A seller must call first. Buyers can only call back after receiving a seller call.')
      }
      if (access.has_contact_access !== true) {
        const renewed = await renewAccess({ scope: 'call' })
        if (!renewed) return
        access = await refreshConversationCall()
        if (access.has_contact_access !== true) {
          throw new Error('Your call access is still unavailable. Pay the platform contact fee and try again.')
        }
        setAccessActivated(true)
        return
      }

      const peer = await createPeer(mode)
      const offer = await peer.createOffer()
      await peer.setLocalDescription(offer)
      const created = await startConversationCall(conversationId, {
        mode,
        offer: description(offer, 'offer'),
      })
      setCurrentCall(created)
      flushLocalCandidates()
    } catch (startError) {
      showError(startError)
      if (!callRef.current) cleanupMedia()
    } finally {
      handlingRef.current = false
      setBusy(false)
    }
  }, [
    busy,
    cleanupMedia,
    renewAccess,
    conversationId,
    createPeer,
    flushLocalCandidates,
    refreshConversationCall,
    setCurrentCall,
    showError,
  ])

  const answer = useCallback(async () => {
    let incoming = callRef.current
    if (
      !incoming?.id
      || incoming.initiated_by_me
      || incoming.status !== 'ringing'
      || handlingRef.current
    ) return
    handlingRef.current = true
    setBusy(true)
    setError(null)
    try {
      let access = await refreshConversationCall()
      incoming = callRef.current
      if (!incoming?.id || incoming.status !== 'ringing') {
        throw new Error('This call is no longer waiting for an answer.')
      }
      if (access.has_contact_access !== true) {
        const renewed = await renewAccess({ scope: 'call' })
        if (!renewed) return
        access = await refreshConversationCall()
        incoming = callRef.current
        if (access.has_contact_access !== true) {
          throw new Error('Your call access is still unavailable. Pay the platform contact fee and try again.')
        }
        setAccessActivated(true)
        setError(null)
        return
      }
      if (!incoming.offer) {
        await refreshConversationCall()
        incoming = callRef.current
      }
      if (!incoming?.offer) {
        throw new Error('The call offer is no longer available.')
      }
      const peer = await createPeer(incoming.mode)
      await peer.setRemoteDescription(
        new RTCSessionDescription(description(incoming.offer, 'offer')),
      )
      await flushRemoteCandidates()
      const localAnswer = await peer.createAnswer()
      await peer.setLocalDescription(localAnswer)
      const updated = await answerCallRequest(
        incoming.id,
        description(localAnswer, 'answer'),
      )
      setCurrentCall(updated)
      flushLocalCandidates()
    } catch (answerError) {
      showError(answerError)
      if (callRef.current?.status === 'ringing') cleanupMedia()
    } finally {
      handlingRef.current = false
      setBusy(false)
    }
  }, [
    cleanupMedia,
    createPeer,
    flushLocalCandidates,
    flushRemoteCandidates,
    renewAccess,
    refreshConversationCall,
    setCurrentCall,
    showError,
  ])

  const handleRenewCallAccess = useCallback(async () => {
    setError(null)
    setAccessActivated(false)
    const renewed = await renewAccess({ scope: 'call' })
    if (!renewed) return

    try {
      const access = await refreshConversationCall()
      if (access.has_contact_access !== true) {
        throw new Error('Payment was received, but call access is not active. Check access before paying again.')
      }
      setAccessActivated(true)
    } catch (accessError) {
      showError(accessError)
    }
  }, [refreshConversationCall, renewAccess, showError])

  const finish = useCallback(async (action) => {
    const activeCall = callRef.current
    if (!activeCall?.id || handlingRef.current) return
    handlingRef.current = true
    setBusy(true)
    setError(null)
    try {
      const updated = await endCallRequest(activeCall.id, action)
      setCurrentCall(updated)
      cleanupMedia()
    } catch (endError) {
      showError(endError)
    } finally {
      handlingRef.current = false
      setBusy(false)
    }
  }, [cleanupMedia, setCurrentCall, showError])

  const toggleMicrophone = () => {
    const track = localStreamRef.current?.getAudioTracks()[0]
    if (!track) return
    track.enabled = !track.enabled
    setMuted(!track.enabled)
  }

  const toggleCamera = () => {
    const track = localStreamRef.current?.getVideoTracks()[0]
    if (!track) return
    track.enabled = !track.enabled
    setCameraEnabled(track.enabled)
  }

  const toggleSpeaker = () => {
    if (!InCallManager) {
      setError(SPEAKER_ROUTING_MESSAGE)
      return
    }
    const nextEnabled = !speakerEnabled
    try {
      InCallManager.setForceSpeakerphoneOn(nextEnabled)
      setSpeakerEnabled(nextEnabled)
    } catch (speakerError) {
      setError(speakerError?.message || 'Speaker output could not be changed.')
    }
  }

  const switchCamera = () => {
    const track = localStreamRef.current?.getVideoTracks()[0]
    if (typeof track?._switchCamera !== 'function') {
      setError('Camera switching is not supported on this device.')
      return
    }
    try {
      track._switchCamera()
    } catch (cameraError) {
      showError(cameraError)
    }
  }

  useEffect(() => {
    if (call?.status !== 'connected') return undefined
    const answeredAt = Date.parse(call.answered_at || '')
    const startedAt = Number.isFinite(answeredAt) ? answeredAt : Date.now()
    const updateDuration = () => {
      setDurationSeconds(Math.max(0, Math.floor((Date.now() - startedAt) / 1000)))
    }
    const firstUpdate = setTimeout(updateDuration, 0)
    const timer = setInterval(updateDuration, 1000)
    return () => {
      clearTimeout(firstUpdate)
      clearInterval(timer)
    }
  }, [call?.answered_at, call?.duration_seconds, call?.status])

  const active = ACTIVE_CALL_STATUSES.has(call?.status)
  const incoming = active && !call.initiated_by_me
  const canInitiate = callInfo?.can_initiate === true
  const hasContactAccess = callInfo?.has_contact_access === true
  const contactAccessRequired = callInfo?.has_contact_access === false
  const canSwitchCamera = Boolean(localStream?.getVideoTracks()[0]?._switchCamera)

  return (
    <View style={styles.card}>
      <View style={styles.actions}>
        {active ? (
          incoming ? (
            <>
              <ActionButton
                label="Answer"
                icon="phone"
                disabled={!nativeCallModulesAvailable || busy || renewingAccess}
                onPress={answer}
                primary
                accessibilityLabel="Answer incoming call"
              />
              <ActionButton
                label="Decline"
                icon="phone-off"
                disabled={busy}
                onPress={() => finish('decline')}
              />
            </>
          ) : call.status === 'ringing' ? (
            <ActionButton
              label="Cancel"
              icon="phone-off"
              disabled={busy}
              onPress={() => finish('cancel')}
            />
          ) : (
            <>
              <ActionButton
                label={muted ? 'Unmute' : 'Mute'}
                icon={muted ? 'mic-off' : 'mic'}
                disabled={!nativeCallModulesAvailable}
                onPress={toggleMicrophone}
              />
              {call.mode === 'video' ? (
                <>
                  <ActionButton
                    label={cameraEnabled ? 'Camera off' : 'Camera on'}
                    icon={cameraEnabled ? 'video' : 'video-off'}
                    disabled={!nativeCallModulesAvailable}
                    onPress={toggleCamera}
                  />
                  {canSwitchCamera ? (
                    <ActionButton
                      label="Switch camera"
                      icon="refresh-cw"
                      onPress={switchCamera}
                    />
                  ) : null}
                </>
              ) : null}
              <ActionButton
                label={speakerEnabled ? 'Use earpiece' : 'Use speaker'}
                icon={speakerEnabled ? 'volume-2' : 'volume-1'}
                disabled={!inCallManagerAvailable}
                onPress={toggleSpeaker}
              />
              <ActionButton
                label="End"
                icon="phone-off"
                disabled={busy}
                onPress={() => finish('end')}
                danger
              />
            </>
          )
        ) : (
          <>
            <ActionButton
              label={busy ? 'Starting…' : 'Voice'}
              icon="phone"
              disabled={!nativeCallModulesAvailable || busy || renewingAccess || !canInitiate}
              onPress={() => start('audio')}
              accent
              accessibilityLabel="Start voice call"
            />
            <ActionButton
              label={busy ? 'Starting…' : 'Video'}
              icon="video"
              disabled={!nativeCallModulesAvailable || busy || renewingAccess || !canInitiate}
              onPress={() => start('video')}
              accent
              accessibilityLabel="Start video call"
            />
          </>
        )}
        <ActionButton
          label="History"
          icon="clock"
          disabled={active}
          onPress={() => router.push('/calls/history')}
          accent
          accessibilityLabel="Call history"
        />
      </View>

      <Text style={styles.subtitle}>
        {call
          ? `${call.mode === 'video' ? 'Video' : 'Voice'} call · ${call.status === 'connected' ? `${mediaConnectionStatus} · ${formatCallDuration(durationSeconds)}` : STATUS_LABELS[call.status] || call.status}`
          : callInfo?.can_initiate === false
            ? 'A seller must call first. Buyers can call back only after receiving a seller call.'
            : hasContactAccess
              ? 'Call access active for your account.'
              : callInfo?.has_contact_access === false
                ? `Your own ₦${contactFee} contact-access fee is required to place or answer calls.`
                : 'Checking your call access…'}
      </Text>

      {active ? (
        <View style={styles.callIdentity}>
          <Avatar
            name={conversation.other?.name || 'Your contact'}
            uri={conversation.other?.avatar}
            size={54}
          />
          <View style={styles.callIdentityCopy}>
            <Text style={styles.callIdentityName}>
              {conversation.other?.name || 'Your contact'}
            </Text>
            <Text style={styles.callIdentityMeta}>
              {conversation.other?.role === 'buyer' ? 'Buyer' : 'Seller'}
              {' · '}
              {call.mode === 'video' ? 'Video call' : 'Voice call'}
            </Text>
            {conversation.buyer_request_title ? (
              <Text style={styles.callIdentityMeta} numberOfLines={1}>
                {conversation.buyer_request_title}
              </Text>
            ) : null}
          </View>
        </View>
      ) : null}

      {call?.status === 'connected' ? (
        <View style={styles.media}>
          {call.mode === 'video' && remoteStream ? (
            <RTCView
              streamURL={remoteStream.toURL()}
              style={styles.remoteVideo}
              objectFit="cover"
            />
          ) : (
            <View style={styles.audioPlaceholder}>
              <Feather
                name={call.mode === 'video' ? 'video' : 'phone'}
                size={30}
                color={colors.primary}
              />
              <Text style={styles.audioLabel}>
                {call.mode === 'video' ? 'Connecting video…' : 'Voice call connected'}
              </Text>
            </View>
          )}
          {call.mode === 'video' && localStream ? (
            <RTCView
              streamURL={localStream.toURL()}
              style={styles.localVideo}
              objectFit="cover"
              mirror
            />
          ) : null}
        </View>
      ) : null}

      {call?.status === 'ringing' ? (
        <Text style={styles.callMessage}>
          {incoming
            ? `${call.mode === 'video' ? 'Video' : 'Voice'} call from ${conversation.other?.name || 'your contact'}.`
            : 'Waiting for the other person to answer…'}
        </Text>
      ) : null}

      {error ? <Text style={styles.error} accessibilityRole="alert">{error}</Text> : null}

      {contactAccessRequired ? (
        <Pressable
          onPress={handleRenewCallAccess}
          disabled={renewingAccess || busy}
          accessibilityRole="button"
          accessibilityLabel={`Pay ₦${contactFee} call access`}
          style={styles.renewButton}
        >
          <Feather name="credit-card" size={15} color={colors.primary} />
          <Text style={styles.renewText}>
            {renewingAccess
              ? 'Checking contact access…'
              : `Pay ₦${contactFee} call access · ${contactDurationDays} days`}
          </Text>
        </Pressable>
      ) : null}

      {accessActivated ? (
        <Text style={styles.accessSuccess} accessibilityRole="text">
          {call?.status === 'ringing'
            ? 'Call access is active. Tap Answer to join if the call is still ringing.'
            : 'Call access is active. You can now place or answer calls.'}
        </Text>
      ) : null}

      {!nativeCallModulesAvailable ? (
        <Text style={styles.error} accessibilityRole="alert">
          {NATIVE_CALL_MODULES_MESSAGE}
        </Text>
      ) : null}

      {socketState !== 'connected' && active ? (
        <Text style={styles.connectionHint}>Reconnecting call signaling…</Text>
      ) : null}
    </View>
  )
}

function ActionButton({
  label,
  icon,
  onPress,
  disabled = false,
  primary = false,
  danger = false,
  accent = false,
  accessibilityLabel,
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel || label}
      accessibilityState={{ disabled }}
      style={[
        styles.actionButton,
        primary && styles.primaryButton,
        danger && styles.dangerButton,
        disabled && styles.disabledButton,
      ]}
    >
      <Feather
        name={icon}
        size={16}
        color={primary || danger ? colors.white : accent ? colors.primary : colors.secondary}
      />
      <Text style={[
        styles.actionText,
        accent && styles.actionTextAccent,
        (primary || danger) && styles.actionTextLight,
      ]}>
        {label}
      </Text>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  card: {
    gap: spacing[1],
    paddingVertical: spacing[2],
    paddingHorizontal: spacing[2],
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    backgroundColor: colors.white,
  },
  callIdentity: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[2],
    paddingVertical: spacing[1],
  },
  callIdentityCopy: { flex: 1, gap: 2 },
  callIdentityName: {
    fontFamily,
    fontSize: sizes.sm,
    fontWeight: weights.bold,
    color: colors.secondary,
  },
  callIdentityMeta: {
    fontFamily,
    fontSize: sizes.xs,
    color: colors.gray[600],
  },
  subtitle: {
    fontFamily,
    fontSize: sizes.xs,
    color: colors.gray[600],
  },
  media: {
    height: 180,
    position: 'relative',
    overflow: 'hidden',
    borderRadius: radii.md,
    backgroundColor: colors.gray[900],
  },
  remoteVideo: { width: '100%', height: '100%' },
  localVideo: {
    position: 'absolute',
    right: 8,
    top: 8,
    width: 82,
    height: 112,
    borderRadius: radii.sm,
    overflow: 'hidden',
  },
  audioPlaceholder: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing[1],
    backgroundColor: colors.gray[100],
  },
  audioLabel: {
    fontFamily,
    fontSize: sizes.sm,
    fontWeight: weights.semibold,
    color: colors.secondary,
  },
  callMessage: {
    fontFamily,
    fontSize: sizes.xs,
    color: colors.gray[600],
  },
  error: {
    fontFamily,
    fontSize: sizes.xs,
    color: colors.dangerDark,
  },
  renewButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[1],
    alignSelf: 'flex-start',
    paddingVertical: 6,
  },
  renewText: {
    fontFamily,
    fontSize: sizes.xs,
    fontWeight: weights.semibold,
    color: colors.primary,
  },
  accessSuccess: {
    fontFamily,
    fontSize: sizes.xs,
    color: colors.successDark,
  },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing[1],
  },
  actionButton: {
    flexGrow: 1,
    flexBasis: 0,
    minWidth: 76,
    minHeight: 38,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: spacing[1],
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    backgroundColor: colors.white,
  },
  primaryButton: { backgroundColor: colors.primary, borderColor: colors.primary },
  dangerButton: { backgroundColor: colors.danger, borderColor: colors.danger },
  disabledButton: { opacity: 0.5 },
  actionText: {
    fontFamily,
    fontSize: sizes.xs,
    fontWeight: weights.semibold,
    color: colors.secondary,
  },
  actionTextAccent: { color: colors.primary },
  actionTextLight: { color: colors.white },
  connectionHint: {
    fontFamily,
    fontSize: sizes.xs - 1,
    color: colors.gray[500],
  },
})
