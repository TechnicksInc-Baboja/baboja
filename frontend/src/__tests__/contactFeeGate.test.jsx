import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

const getContactAccess = vi.hoisted(() => vi.fn())
const payContactFee = vi.hoisted(() => vi.fn())
const refreshUser = vi.hoisted(() => vi.fn())

vi.mock('../services', () => ({
  walletService: {
    getContactAccess,
    payContactFee,
  },
}))

vi.mock('../context/AppContext', () => ({
  useApp: () => ({
    user: { is_seller: true },
    refreshUser,
  }),
}))

import ContactFeeModal from '../components/ContactFeeGate'
import { useContactFeeGate } from '../components/ContactFeeGate/useContactFeeGate'

function ContactGateHarness({ onRetry, onActivated }) {
  const gate = useContactFeeGate()
  return (
    <>
      <button
        type="button"
        onClick={() => gate.ensureAccess(
          null,
          { conversation_id: 7 },
          { scope: 'call', onSuccess: onActivated },
        )}
      >
        Start call
      </button>
      <button type="button" onClick={onRetry}>Retry call</button>
      <ContactFeeModal gate={gate} />
    </>
  )
}

describe('contact-fee renewal gate', () => {
  beforeEach(() => {
    getContactAccess.mockReset()
    getContactAccess
      .mockResolvedValueOnce({
        has_access: false,
        fee: '500.00',
        duration_days: 3,
      })
      .mockResolvedValueOnce({
        has_access: true,
        fee: '500.00',
        duration_days: 3,
      })
    payContactFee.mockReset().mockResolvedValue({ has_access: true })
    refreshUser.mockReset()
  })

  it('verifies renewal and waits for a separate call retry', async () => {
    const retryCall = vi.fn()
    const activated = vi.fn()
    render(
      <MemoryRouter>
        <ContactGateHarness onRetry={retryCall} onActivated={activated} />
      </MemoryRouter>,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Start call' }))
    const dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveTextContent('your own')
    expect(dialog).toHaveTextContent('Incoming calls will keep ringing')

    fireEvent.click(screen.getByRole('button', { name: 'Pay ₦500.00' }))

    await waitFor(() => expect(activated).toHaveBeenCalledOnce())
    expect(payContactFee).toHaveBeenCalledWith({
      conversation_id: 7,
      scope: 'call',
    })
    expect(getContactAccess).toHaveBeenCalledTimes(2)
    expect(getContactAccess).toHaveBeenLastCalledWith({
      conversation_id: 7,
      scope: 'call',
    })
    expect(retryCall).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Retry call' }))
    expect(retryCall).toHaveBeenCalledOnce()
  })
})
