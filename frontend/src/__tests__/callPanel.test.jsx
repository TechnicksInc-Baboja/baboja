import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'

const getCallConfiguration = vi.hoisted(() => vi.fn())
const getActiveCall = vi.hoisted(() => vi.fn())
const getCall = vi.hoisted(() => vi.fn())
const startCall = vi.hoisted(() => vi.fn())
const answerCall = vi.hoisted(() => vi.fn())
const endCall = vi.hoisted(() => vi.fn())
const getCallHistory = vi.hoisted(() => vi.fn())
const subscribeToCallEvents = vi.hoisted(() => vi.fn())

vi.mock('../services', () => ({
  chatService: {
    getCallConfiguration,
    getActiveCall,
    getCall,
    startCall,
    answerCall,
    endCall,
    getCallHistory,
    subscribeToCallEvents,
  },
}))

import CallPanel from '../pages/ChatApp/CallPanel'

beforeEach(() => {
  getCallConfiguration.mockReset()
  getCallConfiguration.mockResolvedValue({ enabled: true, ice_servers: [] })
  getActiveCall.mockReset()
  getActiveCall.mockResolvedValue({
    call: null,
    can_initiate: true,
    has_contact_access: true,
  })
  getCall.mockReset().mockResolvedValue({ call: null, signals: [] })
  startCall.mockReset()
  answerCall.mockReset().mockResolvedValue({})
  endCall.mockReset().mockResolvedValue({})
  getCallHistory.mockReset().mockResolvedValue({ results: [] })
  subscribeToCallEvents.mockReset()
  subscribeToCallEvents.mockReturnValue({ close: vi.fn(), send: vi.fn() })
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: { getUserMedia: vi.fn() },
  })
  vi.stubGlobal('RTCPeerConnection', class {})
  vi.stubGlobal('RTCSessionDescription', class {
    constructor(value) {
      return value
    }
  })
})

describe('CallPanel', () => {
  it('hides call controls when the backend does not permit initiation', async () => {
    getActiveCall.mockResolvedValue({
      call: null,
      can_initiate: false,
      has_contact_access: true,
    })

    render(<CallPanel conversationId={9} otherPartyName="Seller" />)

    await waitFor(() => expect(getActiveCall).toHaveBeenCalled())
    expect(screen.queryByRole('button', { name: 'Start voice call' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Start video call' })).not.toBeInTheDocument()
  })

  it('stops media granted after the user cancels call setup', async () => {
    let resolveMedia
    const mediaPromise = new Promise((resolve) => {
      resolveMedia = resolve
    })
    const track = { stop: vi.fn() }
    const stream = { getTracks: () => [track] }
    navigator.mediaDevices.getUserMedia.mockReturnValue(mediaPromise)

    render(<CallPanel conversationId={9} otherPartyName="Buyer" />)
    const startButton = await screen.findByRole('button', { name: 'Start voice call' })
    await waitFor(() => expect(startButton).toBeEnabled())
    fireEvent.click(startButton)
    await waitFor(() => {
      expect(navigator.mediaDevices.getUserMedia).toHaveBeenCalled()
    })
    fireEvent.click(screen.getByRole('button', { name: 'End call' }))
    resolveMedia(stream)

    await waitFor(() => {
      expect(track.stop).toHaveBeenCalled()
    })
    expect(startCall).not.toHaveBeenCalled()
  })

  it('ignores empty end-of-candidates markers and sends valid candidates over signaling', async () => {
    const send = vi.fn(() => true)
    subscribeToCallEvents.mockReturnValue({ close: vi.fn(), send })
    startCall.mockResolvedValue({
      id: 33,
      conversation_id: 9,
      status: 'ringing',
      initiated_by_me: true,
    })

    const track = { kind: 'audio', enabled: true, stop: vi.fn() }
    const stream = {
      getTracks: () => [track],
      getAudioTracks: () => [track],
      getVideoTracks: () => [],
    }
    navigator.mediaDevices.getUserMedia.mockResolvedValue(stream)

    const peer = {
      addTrack: vi.fn(),
      createOffer: vi.fn().mockResolvedValue({ type: 'offer', sdp: 'v=0 offer' }),
      setLocalDescription: vi.fn(async (value) => {
        peer.localDescription = { ...value, toJSON: () => value }
      }),
      close: vi.fn(),
    }
    vi.stubGlobal('RTCPeerConnection', class {
      constructor() {
        return peer
      }
    })

    render(<CallPanel conversationId={9} otherPartyName="Buyer" />)
    fireEvent.click(await screen.findByRole('button', { name: 'Start voice call' }))
    await waitFor(() => expect(startCall).toHaveBeenCalledOnce())

    act(() => peer.onicecandidate({
      candidate: { toJSON: () => ({ candidate: '', sdpMid: null, sdpMLineIndex: null }) },
    }))
    expect(send).not.toHaveBeenCalledWith('call:ice_candidate', expect.anything())

    const candidate = {
      candidate: 'candidate:1 1 UDP 1 192.0.2.1 50000 typ host',
      sdpMid: '0',
      sdpMLineIndex: 0,
    }
    act(() => peer.onicecandidate({ candidate: { toJSON: () => candidate } }))
    expect(send).toHaveBeenCalledWith('call:ice_candidate', {
      call_id: 33,
      candidate,
    })
  })

  it('explains when the browser does not support WebRTC calls', async () => {
    vi.stubGlobal('RTCPeerConnection', undefined)
    Object.defineProperty(window, 'isSecureContext', {
      configurable: true,
      value: true,
    })

    render(<CallPanel conversationId={9} otherPartyName="Buyer" />)
    fireEvent.click(await screen.findByRole('button', { name: 'Start voice call' }))

    expect(await screen.findByText(/require a WebRTC-capable browser/)).toBeInTheDocument()
    expect(navigator.mediaDevices.getUserMedia).not.toHaveBeenCalled()
    expect(startCall).not.toHaveBeenCalled()
  })

  it('shows a permission-specific message when microphone access is denied', async () => {
    navigator.mediaDevices.getUserMedia.mockRejectedValue(
      Object.assign(new Error('Permission denied'), { name: 'NotAllowedError' }),
    )

    render(<CallPanel conversationId={9} otherPartyName="Buyer" />)
    fireEvent.click(await screen.findByRole('button', { name: 'Start voice call' }))

    expect(await screen.findByText(/Allow microphone access/)).toBeInTheDocument()
    expect(startCall).not.toHaveBeenCalled()
  })

  it('requests camera access for video calls and handles camera denial', async () => {
    navigator.mediaDevices.getUserMedia.mockRejectedValue(
      Object.assign(new Error('Permission denied'), { name: 'NotAllowedError' }),
    )

    render(<CallPanel conversationId={9} otherPartyName="Buyer" />)
    fireEvent.click(await screen.findByRole('button', { name: 'Start video call' }))

    expect(await screen.findByText(/Allow microphone access/)).toBeInTheDocument()
    expect(navigator.mediaDevices.getUserMedia).toHaveBeenCalledWith({
      audio: true,
      video: true,
    })
    expect(startCall).not.toHaveBeenCalled()
  })

  it('shows the incoming video-call context and answer controls', async () => {
    getActiveCall.mockResolvedValue({
      call: {
        id: 27,
        conversation_id: 9,
        mode: 'video',
        status: 'ringing',
        initiated_by_me: false,
        offer: { type: 'offer', sdp: 'v=0' },
      },
      can_initiate: false,
      has_contact_access: true,
    })

    render(
      <CallPanel
        conversationId={9}
        otherPartyName="Seller"
        otherPartyRole="Seller"
        demandTitle="Office chairs"
      />,
    )

    expect(await screen.findByRole('button', { name: 'Answer call' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Decline call' })).toBeInTheDocument()
    expect(screen.getByText('Incoming video call · Seller')).toBeInTheDocument()
    expect(screen.getByText('Office chairs')).toBeInTheDocument()
    expect(navigator.mediaDevices.getUserMedia).not.toHaveBeenCalled()
  })

  it('keeps an incoming call ringing and requests payment before answering', async () => {
    const incomingCall = {
      id: 29,
      conversation_id: 9,
      mode: 'audio',
      status: 'ringing',
      initiated_by_me: false,
      offer: { type: 'offer', sdp: 'v=0' },
    }
    getActiveCall.mockResolvedValue({
      call: incomingCall,
      can_initiate: false,
      has_contact_access: false,
    })
    let onActivated
    const onRequireContactAccess = vi.fn((callback) => {
      onActivated = callback
    })

    render(
      <CallPanel
        conversationId={9}
        otherPartyName="Seller"
        otherPartyRole="Seller"
        onRequireContactAccess={onRequireContactAccess}
      />,
    )

    const answerButton = await screen.findByRole('button', { name: 'Answer call' })
    fireEvent.click(answerButton)

    await waitFor(() => expect(onRequireContactAccess).toHaveBeenCalledOnce())
    expect(screen.getByText('Incoming audio call · Seller')).toBeInTheDocument()
    expect(answerButton).toBeInTheDocument()
    expect(navigator.mediaDevices.getUserMedia).not.toHaveBeenCalled()
    expect(answerCall).not.toHaveBeenCalled()

    act(() => onActivated())

    expect(screen.getByText(/Tap Answer to join while the call is still ringing/)).toBeInTheDocument()
    expect(answerButton).toBeInTheDocument()
  })

  it('loads a late incoming offer before applying the remote description', async () => {
    const signalingOrder = []
    const send = vi.fn((event) => {
      if (event === 'call:ice_candidate') signalingOrder.push('candidate')
      return true
    })
    subscribeToCallEvents.mockReturnValue({ close: vi.fn(), send })

    const incomingCall = {
      id: 27,
      conversation_id: 9,
      mode: 'audio',
      status: 'ringing',
      initiated_by_me: false,
    }
    getActiveCall
      .mockResolvedValueOnce({
        call: incomingCall,
        can_initiate: false,
        has_contact_access: true,
      })
      .mockResolvedValueOnce({
        call: { ...incomingCall, offer: { sdp: 'v=0' } },
        has_contact_access: true,
      })
    getCall.mockResolvedValue({ call: incomingCall, signals: [] })

    const track = { kind: 'audio', enabled: true, stop: vi.fn() }
    const stream = {
      getTracks: () => [track],
      getAudioTracks: () => [track],
      getVideoTracks: () => [],
    }
    navigator.mediaDevices.getUserMedia.mockResolvedValue(stream)

    const peer = {
      addTrack: vi.fn(),
      createAnswer: vi.fn().mockResolvedValue({ type: 'answer', sdp: 'v=0 answer' }),
      setLocalDescription: vi.fn(async (value) => {
        peer.localDescription = { ...value, toJSON: () => value }
        peer.onicecandidate({
          candidate: {
            toJSON: () => ({
              candidate: 'candidate:1 1 UDP 1 192.0.2.1 50000 typ host',
              sdpMid: '0',
              sdpMLineIndex: 0,
            }),
          },
        })
      }),
      setRemoteDescription: vi.fn(),
      addIceCandidate: vi.fn(),
      getSenders: vi.fn(() => []),
      close: vi.fn(),
      signalingState: 'stable',
    }
    vi.stubGlobal('RTCPeerConnection', class {
      constructor() {
        return peer
      }
    })
    answerCall.mockImplementation(async () => {
      signalingOrder.push('answer')
      return { ...incomingCall, status: 'connected' }
    })

    render(<CallPanel conversationId={9} otherPartyName="Seller" />)
    fireEvent.click(await screen.findByRole('button', { name: 'Answer call' }))

    await waitFor(() => {
      expect(peer.setRemoteDescription).toHaveBeenCalledWith({
        type: 'offer',
        sdp: 'v=0',
      })
    })
    expect(answerCall).toHaveBeenCalledWith(27, {
      answer: { type: 'answer', sdp: 'v=0 answer' },
    })
    expect(signalingOrder).toEqual(['answer', 'candidate'])
  })

  it('exposes microphone and camera controls during an active video call', async () => {
    const activeCall = {
      id: 28,
      conversation_id: 9,
      mode: 'video',
      status: 'connected',
      initiated_by_me: true,
      answered_at: new Date().toISOString(),
    }
    getActiveCall.mockResolvedValue({
      call: activeCall,
      can_initiate: true,
      has_contact_access: true,
    })
    getCall.mockResolvedValue({ call: activeCall, signals: [] })

    render(<CallPanel conversationId={9} otherPartyName="Buyer" />)

    fireEvent.click(await screen.findByRole('button', { name: 'Mute microphone' }))
    expect(screen.getByRole('button', { name: 'Unmute microphone' })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Turn camera off' }))
    expect(screen.getByRole('button', { name: 'Turn camera on' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'End call' })).toBeInTheDocument()
  })

  it('requires a separate call action after contact access is renewed', async () => {
    getActiveCall.mockResolvedValue({
      call: null,
      can_initiate: true,
      has_contact_access: false,
    })
    let onActivated
    const onRequireContactAccess = vi.fn((callback) => {
      onActivated = callback
    })

    render(
      <CallPanel
        conversationId={9}
        otherPartyName="Buyer"
        onRequireContactAccess={onRequireContactAccess}
      />,
    )
    fireEvent.click(await screen.findByRole('button', { name: 'Start voice call' }))

    await waitFor(() => expect(onRequireContactAccess).toHaveBeenCalledOnce())
    expect(navigator.mediaDevices.getUserMedia).not.toHaveBeenCalled()
    expect(startCall).not.toHaveBeenCalled()

    act(() => onActivated())

    expect(screen.getByText(/Contact access activated for 72 hours/)).toBeInTheDocument()
    expect(navigator.mediaDevices.getUserMedia).not.toHaveBeenCalled()
    expect(startCall).not.toHaveBeenCalled()
  })

  it('shows only this conversation’s authorized call history', async () => {
    getCallHistory.mockResolvedValue({
      results: [
        {
          id: 21,
          conversation_id: 9,
          initiator_name: 'Seller',
          initiator_role: 'seller',
          recipient_name: 'Buyer',
          recipient_role: 'buyer',
          buyer_request_title: 'Used laptop',
          mode: 'video',
          status: 'ended',
          duration_seconds: 45,
          created_at: '2025-01-01T10:00:00Z',
        },
        {
          id: 22,
          conversation_id: 10,
          initiator_name: 'Other caller',
          recipient_name: 'Other recipient',
          mode: 'audio',
          status: 'ended',
          duration_seconds: 10,
          created_at: '2025-01-01T11:00:00Z',
        },
      ],
    })

    render(<CallPanel conversationId={9} otherPartyName="Buyer" />)
    fireEvent.click(await screen.findByRole('button', { name: 'Show call history' }))

    expect(await screen.findByText(/Seller \(seller\) → Buyer \(buyer\)/)).toBeInTheDocument()
    expect(screen.getByText('Used laptop')).toBeInTheDocument()
    expect(screen.queryByText(/Other caller/)).not.toBeInTheDocument()
    expect(getCallHistory).toHaveBeenCalledWith(9)
  })

  it('shows call-history loading and empty states', async () => {
    let finishHistory
    getCallHistory.mockReturnValue(new Promise((resolve) => {
      finishHistory = resolve
    }))

    render(<CallPanel conversationId={9} otherPartyName="Buyer" />)
    fireEvent.click(await screen.findByRole('button', { name: 'Show call history' }))

    expect(screen.getByText('Loading call history…')).toBeInTheDocument()
    await act(async () => finishHistory({ results: [] }))
    expect(await screen.findByText('No calls in this conversation yet.')).toBeInTheDocument()
  })
})
