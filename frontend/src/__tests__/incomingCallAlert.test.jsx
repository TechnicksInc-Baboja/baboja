import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'

const getIncomingCalls = vi.hoisted(() => vi.fn())
const endCall = vi.hoisted(() => vi.fn())
const subscribeToCallEvents = vi.hoisted(() => vi.fn())

vi.mock('../services', () => ({
  chatService: { getIncomingCalls, endCall, subscribeToCallEvents },
}))

vi.mock('../context/AppContext', () => ({
  useApp: () => ({ isAuthenticated: true }),
}))

import IncomingCallAlert from '../components/IncomingCallAlert'

function LocationProbe() {
  const location = useLocation()
  return <output data-testid="location">{`${location.pathname}${location.search}`}</output>
}

function renderAlert() {
  return render(
    <MemoryRouter initialEntries={['/browse']}>
      <IncomingCallAlert />
      <LocationProbe />
    </MemoryRouter>,
  )
}

beforeEach(() => {
  getIncomingCalls.mockReset()
  endCall.mockReset()
  subscribeToCallEvents.mockReset()
  subscribeToCallEvents.mockReturnValue({ close: vi.fn() })
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    value: 'visible',
  })
})

describe('IncomingCallAlert', () => {
  it('opens the linked conversation for an incoming call', async () => {
    getIncomingCalls.mockResolvedValue({
      calls: [{
        id: 17,
        conversation_id: 9,
        mode: 'video',
        initiator_name: 'Seller Name',
      }],
    })
    renderAlert()

    await screen.findByText('Incoming video call')
    fireEvent.click(screen.getByRole('button', { name: 'Open call' }))

    expect(screen.getByTestId('location')).toHaveTextContent('/chat?conversation=9')
  })

  it('shows incoming calls received over the signaling socket', async () => {
    let receiveEvent
    subscribeToCallEvents.mockImplementation((handler) => {
      receiveEvent = handler
      return { close: vi.fn() }
    })
    getIncomingCalls.mockResolvedValue({ calls: [] })
    renderAlert()

    await waitFor(() => expect(subscribeToCallEvents).toHaveBeenCalled())
    act(() => receiveEvent({
      event: 'call:incoming',
      payload: {
        call: { id: 21, conversation_id: 12, mode: 'audio', status: 'ringing' },
        initiator_name: 'Seller Name',
      },
    }))

    expect(await screen.findByText('Incoming audio call')).toBeInTheDocument()
    expect(screen.getByText('Seller Name')).toBeInTheDocument()
  })

  it('declines incoming calls through the authenticated call endpoint', async () => {
    getIncomingCalls.mockResolvedValue({
      calls: [{
        id: 17,
        conversation_id: 9,
        mode: 'audio',
        initiator_name: 'Seller Name',
      }],
    })
    endCall.mockResolvedValue({ status: 'declined' })
    renderAlert()

    await screen.findByText('Incoming audio call')
    fireEvent.click(screen.getByRole('button', { name: 'Decline incoming call' }))

    await waitFor(() => {
      expect(endCall).toHaveBeenCalledWith(17, { action: 'decline' })
      expect(screen.queryByText('Incoming audio call')).not.toBeInTheDocument()
    })
  })
})
