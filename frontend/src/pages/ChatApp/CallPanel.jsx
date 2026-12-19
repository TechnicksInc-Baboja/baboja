import { useCallback, useEffect, useRef, useState } from 'react'
import {
  Camera, CameraOff, Clock3, Mic, MicOff, Phone, PhoneOff, RefreshCw, Video,
} from 'lucide-react'

import { chatService } from '../../services'

const CALL_POLL_MS = 4_000

function sessionDescription(value, expectedType) {
  if (!value || typeof value !== 'object' || typeof value.sdp !== 'string' || !value.sdp.trim()) {
    throw new Error('The call description has not arrived yet. Please try answering again.')
  }
  const type = value.type || expectedType
  if (type !== expectedType) {
    throw new Error('The call description is invalid. Please end the call and try again.')
  }
  return { type, sdp: value.sdp }
}

function getErrorMessage(error) {
  if (error?.name === 'NotAllowedError' || error?.name === 'PermissionDeniedError') {
    return 'Allow microphone access (and camera access for video) in your browser to place this call.'
  }
  if (error?.name === 'NotFoundError' || error?.name === 'DevicesNotFoundError') {
    return 'A required microphone or camera is not available on this device.'
  }
  if (error?.name === 'NotReadableError' || error?.name === 'TrackStartError') {
    return 'The microphone or camera is already being used by another app.'
  }
  if (error?.name === 'OverconstrainedError') {
    return 'The selected camera is unavailable. Choose another camera and try again.'
  }
  if (typeof window !== 'undefined' && !window.isSecureContext) {
    return 'Browser calls require HTTPS (except on localhost).'
  }
  return error?.data?.detail || error?.message || 'Could not connect the call.'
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

export default function CallPanel({
  conversationId,
  otherPartyName,
  otherPartyAvatar,
  otherPartyRole,
  demandTitle,
  contactFee = 500,
  contactDurationDays = 3,
  disabled = false,
  onRequireContactAccess,
}) {
  const [call, setCall] = useState(null)
  const [phase, setPhase] = useState('idle')
  const [localStream, setLocalStream] = useState(null)
  const [remoteStream, setRemoteStream] = useState(null)
  const [cameraInputs, setCameraInputs] = useState([])
  const [audioOutputs, setAudioOutputs] = useState([])
  const [selectedAudioOutput, setSelectedAudioOutput] = useState('default')
  const [audioPlaybackBlocked, setAudioPlaybackBlocked] = useState(false)
  const [muted, setMuted] = useState(false)
  const [cameraOff, setCameraOff] = useState(false)
  const [callDurationSeconds, setCallDurationSeconds] = useState(0)
  const [error, setError] = useState('')
  const [connectionLabel, setConnectionLabel] = useState('')
  const [callingEnabled, setCallingEnabled] = useState(true)
  const [configurationLoaded, setConfigurationLoaded] = useState(false)
  const [canInitiateCall, setCanInitiateCall] = useState(false)
  const [callCapabilityLoaded, setCallCapabilityLoaded] = useState(false)
  const [hasContactAccess, setHasContactAccess] = useState(null)
  const [accessActivated, setAccessActivated] = useState(false)
  const [historyOpen, setHistoryOpen] = useState(false)
  const [callHistory, setCallHistory] = useState([])
  const [historyLoading, setHistoryLoading] = useState(false)
  const [historyError, setHistoryError] = useState('')
  const [avatarFailed, setAvatarFailed] = useState(false)

  const callRef = useRef(null)
  const callIdRef = useRef(null)
  const peerRef = useRef(null)
  const localStreamRef = useRef(null)
  const remoteStreamRef = useRef(null)
  const localVideoRef = useRef(null)
  const remoteVideoRef = useRef(null)
  const remoteAudioRef = useRef(null)
  const signalingRef = useRef(null)
  const pendingLocalCandidatesRef = useRef([])
  const pendingRemoteCandidatesRef = useRef([])
  const lastSignalIdRef = useRef(0)
  const pollBusyRef = useRef(false)
  const answeredCallRef = useRef(null)
  const callOperationRef = useRef(0)
  const startCallRef = useRef(null)
  const answerCallRef = useRef(null)
  const restartInProgressRef = useRef(false)
  const applyingAnswerRef = useRef(false)
  const restartIceRef = useRef(null)
  const restartDelayRef = useRef(null)
  const restartFailureRef = useRef(null)

  const setCurrentCall = useCallback((next) => {
    callRef.current = next
    callIdRef.current = next?.id ?? null
    setCall(next)
  }, [])

  const stopMedia = useCallback(() => {
    callIdRef.current = null
    peerRef.current?.close()
    peerRef.current = null
    localStreamRef.current?.getTracks().forEach((track) => track.stop())
    localStreamRef.current = null
    remoteStreamRef.current = null
    setLocalStream(null)
    setRemoteStream(null)
    setMuted(false)
    setCameraOff(false)
    setAudioPlaybackBlocked(false)
    pendingLocalCandidatesRef.current = []
    pendingRemoteCandidatesRef.current = []
    lastSignalIdRef.current = 0
    answeredCallRef.current = null
    restartInProgressRef.current = false
    applyingAnswerRef.current = false
    if (restartDelayRef.current) window.clearTimeout(restartDelayRef.current)
    if (restartFailureRef.current) window.clearTimeout(restartFailureRef.current)
    restartDelayRef.current = null
    restartFailureRef.current = null
  }, [])

  const refreshMediaDevices = useCallback(async () => {
    if (!navigator.mediaDevices?.enumerateDevices) return
    const devices = await navigator.mediaDevices.enumerateDevices()
    setCameraInputs(devices.filter((device) => device.kind === 'videoinput'))
    setAudioOutputs(devices.filter((device) => device.kind === 'audiooutput'))
  }, [])

  const postCandidate = useCallback(async (callId, candidate) => {
    if (signalingRef.current?.send('call:ice_candidate', { call_id: callId, candidate })) {
      return
    }
    await chatService.sendCallCandidate(callId, { candidate })
  }, [])

  const flushLocalCandidates = useCallback(async (callId) => {
    const candidates = pendingLocalCandidatesRef.current.splice(0)
    const activeCall = callRef.current
    if (
      activeCall?.status !== 'connected'
      && !(activeCall?.status === 'ringing' && activeCall.initiated_by_me)
    ) {
      pendingLocalCandidatesRef.current.unshift(...candidates)
      return
    }
    for (const candidate of candidates) {
      if (callIdRef.current !== callId) return
      await postCandidate(callId, candidate)
    }
  }, [postCandidate])

  const addRemoteCandidate = useCallback(async (candidate, signalId = null) => {
    if (signalId != null && signalId <= lastSignalIdRef.current) return
    if (signalId != null) {
      lastSignalIdRef.current = Math.max(lastSignalIdRef.current, signalId)
    }
    const peer = peerRef.current
    if (!peer?.remoteDescription) {
      pendingRemoteCandidatesRef.current.push(candidate)
      return
    }
    await peer.addIceCandidate(new RTCIceCandidate(candidate))
  }, [])

  const flushRemoteCandidates = useCallback(async () => {
    const candidates = pendingRemoteCandidatesRef.current.splice(0)
    for (const candidate of candidates) {
      await addRemoteCandidate(candidate)
    }
  }, [addRemoteCandidate])

  const applyRemoteAnswer = useCallback(async (peer, callId, answer) => {
    if (
      peerRef.current !== peer
      || callIdRef.current !== callId
      || peer.signalingState !== 'have-local-offer'
      || applyingAnswerRef.current
    ) return
    applyingAnswerRef.current = true
    try {
      await peer.setRemoteDescription(
        new RTCSessionDescription(sessionDescription(answer, 'answer')),
      )
      if (peerRef.current !== peer || callIdRef.current !== callId) return
      answeredCallRef.current = callId
      await flushRemoteCandidates()
      restartInProgressRef.current = false
      if (restartFailureRef.current) window.clearTimeout(restartFailureRef.current)
      restartFailureRef.current = null
    } finally {
      applyingAnswerRef.current = false
    }
  }, [flushRemoteCandidates])

  const requestIceRestart = useCallback(async () => {
    const peer = peerRef.current
    const activeCall = callRef.current
    if (!peer || activeCall?.status !== 'connected') return
    if (!activeCall.initiated_by_me) {
      signalingRef.current?.send('call:reconnect', { call_id: activeCall.id })
      return
    }
    if (restartInProgressRef.current) return

    restartInProgressRef.current = true
    setConnectionLabel('Reconnecting…')
    try {
      const offer = await peer.createOffer({ iceRestart: true })
      if (peerRef.current !== peer || callRef.current?.id !== activeCall.id) return
      await peer.setLocalDescription(offer)
      const sent = signalingRef.current?.send('call:offer', {
        call_id: activeCall.id,
        offer: peer.localDescription.toJSON(),
      })
      if (!sent) throw new Error('Call signaling is reconnecting. Please wait.')
      if (restartFailureRef.current) window.clearTimeout(restartFailureRef.current)
      restartFailureRef.current = window.setTimeout(async () => {
        if (peerRef.current !== peer || peer.connectionState === 'connected') return
        restartInProgressRef.current = false
        setConnectionLabel('Connection failed')
        setError('The media connection could not be restored. Check your network and try again.')
        try {
          await chatService.endCall(activeCall.id, { action: 'failed' })
        } catch (failure) {
          console.error('Could not record the failed media connection.', failure)
        } finally {
          if (callIdRef.current === activeCall.id) {
            stopMedia()
            setCurrentCall(null)
            setPhase('idle')
          }
        }
      }, 15000)
    } catch (failure) {
      restartInProgressRef.current = false
      setError(getErrorMessage(failure))
    }
  }, [setCurrentCall, stopMedia])
  useEffect(() => {
    restartIceRef.current = requestIceRestart
  }, [requestIceRestart])

  const makePeerConnection = useCallback(async (stream, iceServers) => {
    const peer = new RTCPeerConnection({ iceServers })
    peerRef.current = peer
    stream.getTracks().forEach((track) => peer.addTrack(track, stream))
    peer.ontrack = (event) => {
      if (peerRef.current !== peer) return
      const incoming = event.streams?.[0]
      if (incoming) {
        remoteStreamRef.current = incoming
        setRemoteStream(incoming)
      }
    }
    peer.onicecandidate = (event) => {
      if (peerRef.current !== peer || !event.candidate) return
      const candidate = event.candidate.toJSON()
      if (typeof candidate?.candidate !== 'string' || !candidate.candidate.trim()) return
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
      const callId = callIdRef.current
      postCandidate(callId, candidate).catch((candidateError) => {
        if (callIdRef.current === callId) setError(getErrorMessage(candidateError))
      })
    }
    const updateConnectionState = () => {
      if (peerRef.current !== peer) return
      const state = peer.connectionState
      if (
        state === 'connected'
        || (!state && ['connected', 'completed'].includes(peer.iceConnectionState))
      ) {
        setConnectionLabel('Connected')
        restartInProgressRef.current = false
        if (restartDelayRef.current) window.clearTimeout(restartDelayRef.current)
        if (restartFailureRef.current) window.clearTimeout(restartFailureRef.current)
        restartDelayRef.current = null
        restartFailureRef.current = null
      } else if (state === 'connecting') {
        setConnectionLabel('Connecting…')
      } else if (state === 'disconnected' || (!state && peer.iceConnectionState === 'disconnected')) {
        setConnectionLabel('Reconnecting…')
        if (!restartDelayRef.current) {
          restartDelayRef.current = window.setTimeout(() => {
            restartDelayRef.current = null
            restartIceRef.current?.()
          }, 3000)
        }
      } else if (state === 'failed' || peer.iceConnectionState === 'failed') {
        setConnectionLabel('Reconnecting…')
        restartIceRef.current?.()
      }
    }
    peer.onconnectionstatechange = updateConnectionState
    peer.oniceconnectionstatechange = updateConnectionState
    return peer
  }, [postCandidate])

  const reportFailure = useCallback((failure, preserveIncoming = false) => {
    setError(getErrorMessage(failure))
    stopMedia()
    if (
      preserveIncoming
      && callRef.current
      && !callRef.current.initiated_by_me
      && callRef.current.status === 'ringing'
    ) {
      setCurrentCall(callRef.current)
      setPhase('ringing')
      return
    }
    setCurrentCall(null)
    setPhase('idle')
  }, [setCurrentCall, stopMedia])

  const startCall = useCallback(async (mode) => {
    if (disabled || !canInitiateCall || phase !== 'idle' || callRef.current) return
    const operationId = ++callOperationRef.current
    let createdCall = null
    setPhase('starting')
    setError('')
    setConnectionLabel('')
    try {
      const capability = await chatService.getActiveCall(conversationId)
      if (callOperationRef.current !== operationId) return
      setCanInitiateCall(capability.can_initiate === true)
      setHasContactAccess(capability.has_contact_access === true)
      setCallCapabilityLoaded(true)
      if (capability.can_initiate !== true) {
        throw new Error('Only sellers can make the first call. Buyers can call back after the seller has called in this conversation.')
      }
      if (capability.has_contact_access !== true) {
        setPhase('idle')
        if (onRequireContactAccess) {
          setAccessActivated(false)
          onRequireContactAccess(() => {
            setHasContactAccess(true)
            setAccessActivated(true)
            setError('')
          })
        } else {
          setError('Pay or renew contact access to place this call.')
        }
        return
      }
      const config = await chatService.getCallConfiguration()
      if (callOperationRef.current !== operationId) return
      if (config.enabled === false) throw new Error('In-app calling is currently unavailable.')
      if (!navigator.mediaDevices?.getUserMedia || typeof RTCPeerConnection === 'undefined') {
        throw new Error('Voice and video calls require a WebRTC-capable browser on HTTPS.')
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: mode === 'video',
      })
      if (callOperationRef.current !== operationId) {
        stream.getTracks().forEach((track) => track.stop())
        return
      }
      localStreamRef.current = stream
      setLocalStream(stream)
      refreshMediaDevices().catch((deviceError) => {
        console.warn('Could not list call audio and camera devices.', deviceError)
      })
      const peer = await makePeerConnection(stream, config.ice_servers || [])
      if (callOperationRef.current !== operationId) {
        peer.close()
        stream.getTracks().forEach((track) => track.stop())
        return
      }
      const offer = await peer.createOffer()
      if (callOperationRef.current !== operationId) return
      await peer.setLocalDescription(offer)
      if (callOperationRef.current !== operationId) return
      createdCall = await chatService.startCall(conversationId, {
        mode,
        offer: peer.localDescription.toJSON(),
      })
      if (callOperationRef.current !== operationId) {
        await chatService.endCall(createdCall.id, { action: 'cancel' }).catch((failure) => {
          console.error('Could not cancel a call after setup was interrupted.', failure)
        })
        return
      }
      setCurrentCall(createdCall)
      setPhase('in-call')
      await flushLocalCandidates(createdCall.id)
    } catch (failure) {
      if (callOperationRef.current !== operationId) return
      if (createdCall) {
        await chatService.endCall(createdCall.id, { action: 'cancel' }).catch((cleanupFailure) => {
          console.error('Could not cancel a call after setup failed.', cleanupFailure)
        })
      }
      reportFailure(failure)
      if (['contact_access_expired', 'CONTACT_ACCESS_REQUIRED'].includes(failure?.data?.code)) {
        setHasContactAccess(false)
        setAccessActivated(false)
        onRequireContactAccess?.(() => {
          setHasContactAccess(true)
          setAccessActivated(true)
          setError('')
        })
      }
    }
  }, [
    canInitiateCall, conversationId, disabled, flushLocalCandidates,
    makePeerConnection, onRequireContactAccess, phase, reportFailure,
    refreshMediaDevices, setCurrentCall,
  ])
  startCallRef.current = startCall

  const answerCall = useCallback(async () => {
    let incoming = callRef.current
    if (!incoming || incoming.initiated_by_me || incoming.status !== 'ringing') return
    const operationId = ++callOperationRef.current
    let acceptedCall = null
    setPhase('starting')
    setError('')
    try {
      const capability = await chatService.getActiveCall(conversationId)
      if (callOperationRef.current !== operationId) return
      setHasContactAccess(capability.has_contact_access === true)
      setCallCapabilityLoaded(true)
      if (
        !capability.call
        || capability.call.id !== incoming.id
        || capability.call.status !== 'ringing'
      ) {
        throw new Error('This call is no longer waiting for an answer.')
      }
      incoming = { ...incoming, ...capability.call, initiated_by_me: false }
      setCurrentCall(incoming)
      if (capability.has_contact_access !== true) {
        setPhase('idle')
        setAccessActivated(false)
        if (onRequireContactAccess) {
          onRequireContactAccess(() => {
            setHasContactAccess(true)
            setAccessActivated(true)
            setError('')
          })
        } else {
          setError('Pay your contact access fee to answer this call.')
        }
        return
      }

      const config = await chatService.getCallConfiguration()
      if (callOperationRef.current !== operationId) return
      if (config.enabled === false) throw new Error('In-app calling is currently unavailable.')
      if (!navigator.mediaDevices?.getUserMedia || typeof RTCPeerConnection === 'undefined') {
        throw new Error('Voice and video calls require a WebRTC-capable browser on HTTPS.')
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: incoming.mode === 'video',
      })
      if (callOperationRef.current !== operationId) {
        stream.getTracks().forEach((track) => track.stop())
        return
      }
      localStreamRef.current = stream
      setLocalStream(stream)
      refreshMediaDevices().catch((deviceError) => {
        console.warn('Could not list call audio and camera devices.', deviceError)
      })
      const peer = await makePeerConnection(stream, config.ice_servers || [])
      if (callOperationRef.current !== operationId) {
        peer.close()
        stream.getTracks().forEach((track) => track.stop())
        return
      }
      if (!incoming.offer) {
        const latest = await chatService.getActiveCall(conversationId)
        if (callOperationRef.current !== operationId) return
        if (!latest.call || latest.call.id !== incoming.id || latest.call.status !== 'ringing') {
          throw new Error('This call is no longer waiting for an answer.')
        }
        incoming = { ...incoming, ...latest.call, initiated_by_me: false }
        setCurrentCall(incoming)
      }
      const offer = sessionDescription(incoming.offer, 'offer')
      const detail = await chatService.getCall(incoming.id, 0)
      if (callOperationRef.current !== operationId) return
      if (detail.call.status !== 'ringing') {
        throw new Error('This call is no longer waiting for an answer.')
      }
      await peer.setRemoteDescription(new RTCSessionDescription(offer))
      if (callOperationRef.current !== operationId) return
      for (const signal of detail.signals) {
        await addRemoteCandidate(signal.candidate, signal.id)
        if (callOperationRef.current !== operationId) return
      }
      await flushRemoteCandidates()
      if (callOperationRef.current !== operationId) return
      const answer = await peer.createAnswer()
      if (callOperationRef.current !== operationId) return
      await peer.setLocalDescription(answer)
      if (callOperationRef.current !== operationId) return
      acceptedCall = await chatService.answerCall(incoming.id, {
        answer: peer.localDescription.toJSON(),
      })
      if (callOperationRef.current !== operationId) {
        await chatService.endCall(acceptedCall.id, { action: 'end' }).catch((failure) => {
          console.error('Could not end a call after answer setup was interrupted.', failure)
        })
        return
      }
      setCurrentCall(acceptedCall)
      setPhase('in-call')
      await flushLocalCandidates(incoming.id)
    } catch (failure) {
      if (callOperationRef.current !== operationId) return
      if (acceptedCall) {
        await chatService.endCall(acceptedCall.id, { action: 'end' }).catch((cleanupFailure) => {
          console.error('Could not end a call after answer setup failed.', cleanupFailure)
        })
      }
      reportFailure(failure, true)
      if (['contact_access_expired', 'CONTACT_ACCESS_REQUIRED'].includes(failure?.data?.code)) {
        setHasContactAccess(false)
        setAccessActivated(false)
        onRequireContactAccess?.(() => {
          setHasContactAccess(true)
          setAccessActivated(true)
          setError('')
        })
      }
    }
  }, [
    addRemoteCandidate, conversationId, flushLocalCandidates, flushRemoteCandidates,
    makePeerConnection, onRequireContactAccess, refreshMediaDevices,
    reportFailure, setCurrentCall,
  ])
  answerCallRef.current = answerCall

  useEffect(() => {
    let active = true
    const signaling = chatService.subscribeToCallEvents(async ({ event, payload }) => {
      if (!active) return
      if (event === 'call:incoming' && payload.call) {
        if (String(payload.call.conversation_id) !== String(conversationId)) return
        const current = callRef.current
        if (current && current.id !== payload.call.id) return
        setCurrentCall({ ...payload.call, initiated_by_me: false })
        setPhase('ringing')
        return
      }

      const callId = payload.call_id ?? payload.call?.id
      const current = callRef.current
      if (!current || current.id !== callId) {
        if (event === 'call:failed' || event === 'call:unavailable') {
          setError(payload.detail || payload.reason || 'Call signaling failed.')
        }
        return
      }

      if (
        event === 'call:offer'
        && current.status === 'ringing'
        && !current.initiated_by_me
        && payload.offer
      ) {
        setCurrentCall({ ...current, offer: payload.offer })
        return
      }

      if (
        event === 'call:offer'
        && current.status === 'connected'
        && payload.offer
        && peerRef.current
      ) {
        try {
          const peer = peerRef.current
          if (peer.signalingState !== 'stable') return
          await peer.setRemoteDescription(
            new RTCSessionDescription(sessionDescription(payload.offer, 'offer')),
          )
          await flushRemoteCandidates()
          const answer = await peer.createAnswer()
          await peer.setLocalDescription(answer)
          if (!signalingRef.current?.send('call:answer', {
            call_id: current.id,
            answer: peer.localDescription.toJSON(),
          })) {
            throw new Error('Call signaling disconnected during reconnection.')
          }
        } catch (offerError) {
          setError(getErrorMessage(offerError))
        }
        return
      }

      if (event === 'call:offer' && payload.offer) {
        setCurrentCall({ ...current, offer: payload.offer })
      } else if (event === 'call:answer' && payload.answer) {
        setCurrentCall({ ...current, answer: payload.answer })
      } else if (event === 'call:ice_candidate' && payload.candidate) {
        addRemoteCandidate(payload.candidate, payload.signal_id).catch((failure) => {
          if (callIdRef.current === current.id) setError(getErrorMessage(failure))
        })
      } else if (event === 'call:status' && payload.call) {
        setCurrentCall({ ...current, ...payload.call })
      }

      if (
        event === 'call:answer'
        && payload.answer
        && peerRef.current
      ) {
        try {
          await applyRemoteAnswer(peerRef.current, current.id, payload.answer)
        } catch (answerError) {
          setError(getErrorMessage(answerError))
        }
      }

      if (event === 'call:reconnect' && current.initiated_by_me) {
        restartIceRef.current?.()
      }

      const status = payload.status ?? payload.call?.status
      if (
        ['ended', 'declined', 'cancelled', 'missed', 'busy', 'failed'].includes(status)
        || ['call:decline', 'call:busy', 'call:end', 'call:missed', 'call:failed']
          .includes(event)
      ) {
        stopMedia()
        setCurrentCall(null)
        setPhase('idle')
        setConnectionLabel(status === 'missed' || event === 'call:missed' ? 'Missed call' : '')
      }
    }, {
      onOpen: () => {
        const current = callRef.current
        if (current) {
          signaling.send('call:reconnect', { call_id: current.id })
          if (
            current.initiated_by_me
            && ['failed', 'disconnected'].includes(peerRef.current?.iceConnectionState)
          ) {
            restartIceRef.current?.()
          }
        }
      },
      onError: (failure) => {
        if (active && callRef.current) setError(getErrorMessage(failure))
      },
    })
    signalingRef.current = signaling
    return () => {
      active = false
      signaling.close()
      signalingRef.current = null
    }
  }, [
    addRemoteCandidate, applyRemoteAnswer, conversationId, flushRemoteCandidates,
    setCurrentCall, stopMedia,
  ])

  const endCall = useCallback(async () => {
    callOperationRef.current += 1
    const active = callRef.current
    if (!active) {
      stopMedia()
      setPhase('idle')
      return
    }
    const action = active.status === 'connected'
      ? 'end'
      : active.initiated_by_me ? 'cancel' : 'decline'
    try {
      await chatService.endCall(active.id, { action })
    } catch (failure) {
      setError(getErrorMessage(failure))
    } finally {
      stopMedia()
      setCurrentCall(null)
      setPhase('idle')
      setConnectionLabel('')
    }
  }, [setCurrentCall, stopMedia])

  useEffect(() => {
    let active = true
    const poll = async () => {
      if (pollBusyRef.current || !active) return
      pollBusyRef.current = true
      try {
        const current = callRef.current
        if (!current) {
          const response = await chatService.getActiveCall(conversationId)
          if (active) {
            setCanInitiateCall(response.can_initiate === true)
            setHasContactAccess(response.has_contact_access === true)
            setCallCapabilityLoaded(true)
          }
          if (active && response.call) {
            setCurrentCall(response.call)
            setPhase(response.call.status === 'ringing' ? 'ringing' : 'in-call')
          }
          return
        }

        const response = await chatService.getCall(
          current.id,
          lastSignalIdRef.current,
          current.initiated_by_me && answeredCallRef.current !== current.id,
        )
        if (!active || callIdRef.current !== current.id) return
        const snapshot = response.call
        const peer = peerRef.current
        if (
          snapshot.initiated_by_me
          && snapshot.answer
          && peer
          && answeredCallRef.current !== snapshot.id
        ) {
          await applyRemoteAnswer(peer, snapshot.id, snapshot.answer)
          if (!active || callIdRef.current !== current.id) return
          if (answeredCallRef.current === snapshot.id) setPhase('in-call')
        }
        if (peer && (peer.remoteDescription || snapshot.initiated_by_me)) {
          for (const signal of response.signals) {
            await addRemoteCandidate(signal.candidate, signal.id)
            if (!active || callIdRef.current !== current.id) return
          }
        }
        setCurrentCall(snapshot)
        if (snapshot.status === 'connected') setPhase('in-call')
        if (['ended', 'declined', 'cancelled', 'missed', 'busy', 'failed'].includes(snapshot.status)) {
          stopMedia()
          setCurrentCall(null)
          setPhase('idle')
          setConnectionLabel(snapshot.status === 'missed' ? 'Missed call' : '')
        }
      } catch (failure) {
        if (active && callRef.current) setError(getErrorMessage(failure))
      } finally {
        pollBusyRef.current = false
      }
    }
    poll()
    const timer = window.setInterval(poll, CALL_POLL_MS)
    return () => {
      active = false
      window.clearInterval(timer)
    }
  }, [
    addRemoteCandidate, applyRemoteAnswer, conversationId, setCurrentCall, stopMedia,
  ])

  useEffect(() => {
    if (localVideoRef.current) localVideoRef.current.srcObject = localStream
    if (remoteVideoRef.current) remoteVideoRef.current.srcObject = remoteStream
    if (remoteAudioRef.current) remoteAudioRef.current.srcObject = remoteStream
  }, [localStream, remoteStream])

  useEffect(() => {
    let active = true
    chatService.getCallConfiguration()
      .then((config) => {
        if (!active) return
        setCallingEnabled(config.enabled !== false)
        setConfigurationLoaded(true)
      })
      .catch((failure) => {
        if (!active) return
        setCallingEnabled(false)
        setConfigurationLoaded(true)
        setError(getErrorMessage(failure))
      })
    return () => { active = false }
  }, [])

  useEffect(() => () => {
    callOperationRef.current += 1
    const active = callRef.current
    if (active) {
      const action = active.status === 'connected'
        ? 'end'
        : active.initiated_by_me ? 'cancel' : 'decline'
      chatService.endCall(active.id, { action }).catch((failure) => {
        console.error('Could not end the call when leaving the conversation.', failure)
      })
    }
    callIdRef.current = null
    peerRef.current?.close()
    localStreamRef.current?.getTracks().forEach((track) => track.stop())
  }, [])

  const toggleMicrophone = () => {
    const next = !muted
    localStreamRef.current?.getAudioTracks().forEach((track) => { track.enabled = !next })
    setMuted(next)
  }

  const toggleCamera = () => {
    const next = !cameraOff
    localStreamRef.current?.getVideoTracks().forEach((track) => { track.enabled = !next })
    setCameraOff(next)
  }

  const switchCamera = async () => {
    const stream = localStreamRef.current
    const peer = peerRef.current
    const currentTrack = stream?.getVideoTracks()[0]
    if (!stream || !peer || !currentTrack || cameraInputs.length < 2) return
    const currentDeviceId = currentTrack.getSettings().deviceId
    const currentIndex = cameraInputs.findIndex(
      (device) => device.deviceId === currentDeviceId,
    )
    const nextDevice = cameraInputs[(currentIndex + 1 + cameraInputs.length) % cameraInputs.length]
    let replacementStream = null
    let attached = false
    try {
      replacementStream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { deviceId: { exact: nextDevice.deviceId } },
      })
      if (peerRef.current !== peer || localStreamRef.current !== stream) {
        replacementStream.getTracks().forEach((track) => track.stop())
        return
      }
      const nextTrack = replacementStream.getVideoTracks()[0]
      const sender = peer.getSenders().find((item) => item.track?.kind === 'video')
      if (!nextTrack || !sender) {
        replacementStream.getTracks().forEach((track) => track.stop())
        throw new Error('The selected camera could not be attached to this call.')
      }
      await sender.replaceTrack(nextTrack)
      if (peerRef.current !== peer || localStreamRef.current !== stream) {
        nextTrack.stop()
        return
      }
      attached = true
      const updatedStream = new MediaStream([
        ...stream.getAudioTracks(),
        nextTrack,
      ])
      localStreamRef.current = updatedStream
      setLocalStream(updatedStream)
      currentTrack.stop()
      refreshMediaDevices().catch((deviceError) => {
        console.warn('Could not refresh call camera devices.', deviceError)
      })
    } catch (failure) {
      if (!attached) replacementStream?.getTracks().forEach((track) => track.stop())
      setError(getErrorMessage(failure))
    }
  }

  const enableCallAudio = () => {
    const playback = remoteAudioRef.current?.play()
    if (playback?.then) {
      playback.then(() => setAudioPlaybackBlocked(false))
        .catch(() => setAudioPlaybackBlocked(true))
    }
  }

  const supportsAudioOutputSelection = (
    typeof HTMLMediaElement !== 'undefined'
    && typeof HTMLMediaElement.prototype.setSinkId === 'function'
  )

  const loadCallHistory = useCallback(async () => {
    setHistoryLoading(true)
    setHistoryError('')
    try {
      const response = await chatService.getCallHistory(conversationId)
      const rows = Array.isArray(response) ? response : response?.results
      if (!Array.isArray(rows)) {
        throw new Error('The server returned an invalid call-history response.')
      }
      setCallHistory(rows.filter(
        (item) => String(item.conversation_id) === String(conversationId),
      ))
    } catch (failure) {
      setHistoryError(failure?.data?.detail || failure?.message || 'Could not load call history.')
    } finally {
      setHistoryLoading(false)
    }
  }, [conversationId])

  const requestContactRenewal = () => {
    setAccessActivated(false)
    onRequireContactAccess?.(() => {
      setHasContactAccess(true)
      setAccessActivated(true)
      setError('')
    })
  }

  useEffect(() => {
    if (call?.status !== 'connected') {
      setCallDurationSeconds(Math.max(0, call?.duration_seconds || 0))
      return undefined
    }
    const answeredAt = Date.parse(call.answered_at || '')
    const startedAt = Number.isFinite(answeredAt) ? answeredAt : Date.now()
    const updateDuration = () => {
      setCallDurationSeconds(Math.max(0, Math.floor((Date.now() - startedAt) / 1000)))
    }
    const firstUpdate = window.setTimeout(updateDuration, 0)
    const timer = window.setInterval(updateDuration, 1000)
    return () => {
      window.clearTimeout(firstUpdate)
      window.clearInterval(timer)
    }
  }, [call?.answered_at, call?.duration_seconds, call?.status])

  useEffect(() => {
    if (!remoteStream || !remoteAudioRef.current) return undefined
    remoteAudioRef.current.srcObject = remoteStream
    const playback = remoteAudioRef.current.play()
    if (playback?.then) {
      playback.then(() => setAudioPlaybackBlocked(false))
        .catch(() => setAudioPlaybackBlocked(true))
    }
    return undefined
  }, [remoteStream])

  useEffect(() => {
    const audio = remoteAudioRef.current
    if (
      !remoteStream
      || !audio
      || !supportsAudioOutputSelection
      || !selectedAudioOutput
    ) return undefined
    audio.setSinkId(selectedAudioOutput).catch((failure) => {
      setError(getErrorMessage(failure))
    })
    return undefined
  }, [remoteStream, selectedAudioOutput, supportsAudioOutputSelection])

  useEffect(() => {
    if (!navigator.mediaDevices?.addEventListener) return undefined
    navigator.mediaDevices.addEventListener('devicechange', refreshMediaDevices)
    return () => navigator.mediaDevices.removeEventListener('devicechange', refreshMediaDevices)
  }, [refreshMediaDevices])

  const isIncoming = call && !call.initiated_by_me && call.status === 'ringing'
  const isVisible = phase !== 'idle' || call

  return (
    <>
      <div className="chat-call-actions">
        <div
          className={`chat-call-buttons${canInitiateCall ? '' : ' chat-call-buttons--history-only'}`}
          role="group"
          aria-label="Call actions"
        >
          {canInitiateCall && (
            <>
              <button
                type="button"
                className="chat-icon-btn chat-call-action"
                aria-label="Start voice call"
                title="Voice call"
                disabled={disabled || !callingEnabled || !configurationLoaded || phase !== 'idle' || !!call}
                onClick={() => startCall('audio')}
              >
                <Phone size={17} />
                <span>Voice</span>
              </button>
              <button
                type="button"
                className="chat-icon-btn chat-call-action"
                aria-label="Start video call"
                title="Video call"
                disabled={disabled || !callingEnabled || !configurationLoaded || phase !== 'idle' || !!call}
                onClick={() => startCall('video')}
              >
                <Video size={18} />
                <span>Video</span>
              </button>
            </>
          )}
          <button
            type="button"
            className="chat-icon-btn chat-call-history-toggle"
            aria-label={historyOpen ? 'Hide call history' : 'Show call history'}
            title="Call history"
            aria-expanded={historyOpen}
            onClick={() => {
              const nextOpen = !historyOpen
              setHistoryOpen(nextOpen)
              if (nextOpen) loadCallHistory()
            }}
          >
            <Clock3 size={17} />
            <span>History</span>
          </button>
        </div>
        {phase === 'idle' && !call && (
          <div className="chat-call-access-state" role="status">
            <span>
              {!callCapabilityLoaded
                ? 'Checking call availability…'
                : !canInitiateCall
                  ? 'Sellers can start the first call. Buyers can call back after the seller calls in this conversation.'
                  : hasContactAccess
                    ? 'Calling available · contact access active'
                    : hasContactAccess === false
                      ? `Contact access expired · renew ₦${contactFee} for ${contactDurationDays} days (72 hours)`
                      : 'Checking contact access…'}
            </span>
            {canInitiateCall && hasContactAccess === false && (
              <button type="button" onClick={requestContactRenewal}>
                Renew contact access
              </button>
            )}
          </div>
        )}
        {accessActivated && (
          <div className="chat-call-access-success" role="status">
            {isIncoming
              ? 'Contact access activated. Tap Answer to join while the call is still ringing.'
              : 'Contact access activated for 72 hours. Retry the call when you are ready.'}
          </div>
        )}
        {historyOpen && (
          <section className="chat-call-history" aria-label="Call history">
            <strong>Call history</strong>
            {historyLoading ? (
              <span>Loading call history…</span>
            ) : historyError ? (
              <span className="chat-call-history-error" role="alert">{historyError}</span>
            ) : callHistory.length ? (
              <ul>
                {callHistory.map((entry) => (
                  <li key={entry.id}>
                    <span className="chat-call-history-main">
                      <strong>
                        {entry.initiator_name || 'Unknown caller'}
                        {entry.initiator_role ? ` (${entry.initiator_role})` : ''}
                        {' → '}
                        {entry.recipient_name || 'Unknown recipient'}
                        {entry.recipient_role ? ` (${entry.recipient_role})` : ''}
                      </strong>
                      <span>
                        {entry.mode === 'video' ? 'Video' : 'Voice'}
                        {' · '}
                        {entry.status}
                        {' · '}
                        {formatCallDuration(entry.duration_seconds || 0)}
                      </span>
                      {entry.buyer_request_title && (
                        <span>{entry.buyer_request_title}</span>
                      )}
                    </span>
                    <time dateTime={entry.created_at}>
                      {entry.created_at
                        ? new Date(entry.created_at).toLocaleString()
                        : ''}
                    </time>
                  </li>
                ))}
              </ul>
            ) : (
              <span>No calls in this conversation yet.</span>
            )}
          </section>
        )}
      </div>
      {error && <span className="chat-call-error" role="alert">{error}</span>}
      {isVisible && (
        <div className="chat-call-backdrop" role="dialog" aria-modal="true" aria-label={`${call?.mode || 'voice'} call`}>
          <section className={`chat-call-window${call?.mode === 'video' ? ' chat-call-window--video' : ''}`}>
            <header className="chat-call-heading">
              <span className="chat-call-avatar">
                {otherPartyAvatar && !avatarFailed
                  ? <img src={otherPartyAvatar} alt="" onError={() => setAvatarFailed(true)} />
                  : otherPartyName?.charAt(0)?.toUpperCase() || '?'}
              </span>
              <div>
                <strong>{otherPartyName || 'Your contact'}</strong>
                <span>
                  {isIncoming
                    ? `Incoming ${call.mode} call · ${otherPartyRole || 'Contact'}`
                    : call?.status === 'connected'
                      ? `${connectionLabel || 'Connected'} · ${formatCallDuration(callDurationSeconds)}`
                      : phase === 'starting'
                        ? 'Connecting…'
                        : 'Calling…'}
                </span>
                {demandTitle && <span className="chat-call-context">{demandTitle}</span>}
              </div>
              {call?.mode === 'video' && <span className="chat-call-video-tag">Video</span>}
            </header>
            <div className="chat-call-media">
              {call?.mode === 'video' ? (
                <>
                  <video ref={remoteVideoRef} autoPlay muted playsInline className="chat-call-remote-video" />
                  <video ref={localVideoRef} autoPlay muted playsInline className="chat-call-local-video" />
                  {!remoteStream && <div className="chat-call-video-placeholder">Waiting for {otherPartyName}…</div>}
                </>
              ) : (
                <div className="chat-call-audio-placeholder">
                  <span className="chat-call-avatar chat-call-avatar--large">
                    {otherPartyAvatar && !avatarFailed
                      ? <img src={otherPartyAvatar} alt="" onError={() => setAvatarFailed(true)} />
                      : otherPartyName?.charAt(0)?.toUpperCase() || '?'}
                  </span>
                  <span>{connectionLabel || (isIncoming ? 'Incoming call' : 'Audio call')}</span>
                </div>
              )}
            </div>
            <audio ref={remoteAudioRef} autoPlay playsInline hidden />
            {audioPlaybackBlocked && remoteStream && (
              <button type="button" className="chat-call-audio-enable" onClick={enableCallAudio}>
                Enable call audio
              </button>
            )}
            {error && <p className="chat-call-error chat-call-error--dialog" role="alert">{error}</p>}
            {!isIncoming && supportsAudioOutputSelection && audioOutputs.length > 1 && (
              <label className="chat-call-output">
                Speaker output
                <select
                  aria-label="Speaker output"
                  value={selectedAudioOutput}
                  onChange={(event) => setSelectedAudioOutput(event.target.value)}
                >
                  {audioOutputs.map((device, index) => (
                    <option key={device.deviceId || `audio-output-${index}`} value={device.deviceId}>
                      {device.label || `Speaker ${index + 1}`}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <footer className="chat-call-controls">
              {isIncoming ? (
                <>
                  <button type="button" className="chat-call-control chat-call-control--decline" onClick={endCall} aria-label="Decline call">
                    <PhoneOff size={20} />
                  </button>
                  <button type="button" className="chat-call-control chat-call-control--answer" onClick={answerCall} aria-label="Answer call">
                    <Phone size={20} />
                  </button>
                </>
              ) : (
                <>
                  <button type="button" className={`chat-call-control${muted ? ' chat-call-control--muted' : ''}`} onClick={toggleMicrophone} aria-label={muted ? 'Unmute microphone' : 'Mute microphone'}>
                    {muted ? <MicOff size={19} /> : <Mic size={19} />}
                  </button>
                  {call?.mode === 'video' && (
                    <>
                      <button type="button" className={`chat-call-control${cameraOff ? ' chat-call-control--muted' : ''}`} onClick={toggleCamera} aria-label={cameraOff ? 'Turn camera on' : 'Turn camera off'}>
                        {cameraOff ? <CameraOff size={19} /> : <Camera size={19} />}
                      </button>
                      {cameraInputs.length > 1 && (
                        <button type="button" className="chat-call-control" onClick={switchCamera} aria-label="Switch camera">
                          <RefreshCw size={19} />
                        </button>
                      )}
                    </>
                  )}
                  <button type="button" className="chat-call-control chat-call-control--decline" onClick={endCall} aria-label="End call">
                    <PhoneOff size={20} />
                  </button>
                </>
              )}
            </footer>
          </section>
        </div>
      )}
    </>
  )
}
