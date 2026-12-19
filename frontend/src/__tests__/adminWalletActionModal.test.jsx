import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import ActionModal from '../pages/AdminWallets/ActionModal'

function renderModal(overrides = {}) {
  const props = {
    action: 'debit',
    label: 'Debit Wallet',
    currentBalance: '100.10',
    isDanger: true,
    requiresAmount: true,
    onSubmit: vi.fn().mockResolvedValue(undefined),
    onClose: vi.fn(),
    ...overrides,
  }
  render(<ActionModal {...props} />)
  return props
}

const REASON = 'Manual correction for support ticket'

describe('Admin wallet ActionModal', () => {
  it('shows the current balance in naira', () => {
    renderModal()
    expect(screen.getByText('₦100.10')).toBeInTheDocument()
    expect(screen.getByText('Amount (₦)')).toBeInTheDocument()
  })

  it('rejects amounts with more than two decimal places', async () => {
    const { onSubmit } = renderModal()
    fireEvent.change(screen.getByPlaceholderText('0.00'), { target: { value: '10.999' } })
    fireEvent.change(screen.getByPlaceholderText('Explain why this action is being taken...'), { target: { value: REASON } })
    fireEvent.click(screen.getByText('Confirm Debit Wallet'))

    expect(await screen.findByText('Enter a valid amount with up to 2 decimal places.')).toBeInTheDocument()
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it('blocks a debit larger than the balance, even by one kobo', async () => {
    const { onSubmit } = renderModal()
    fireEvent.change(screen.getByPlaceholderText('0.00'), { target: { value: '100.11' } })
    fireEvent.change(screen.getByPlaceholderText('Explain why this action is being taken...'), { target: { value: REASON } })
    fireEvent.click(screen.getByText('Confirm Debit Wallet'))

    expect(await screen.findByText('Insufficient balance. Current: ₦100.10')).toBeInTheDocument()
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it('previews the resulting balance and submits a valid debit', async () => {
    const { onSubmit } = renderModal()
    fireEvent.change(screen.getByPlaceholderText('0.00'), { target: { value: '0.05' } })
    expect(screen.getByText('₦100.05')).toBeInTheDocument()

    fireEvent.change(screen.getByPlaceholderText('Explain why this action is being taken...'), { target: { value: REASON } })
    fireEvent.click(screen.getByText('Confirm Debit Wallet'))

    expect(onSubmit).toHaveBeenCalledWith(REASON, '0.05', expect.any(String))
    expect(screen.queryByText('Insufficient balance. Current: ₦100.10')).not.toBeInTheDocument()
  })

  it('does not close when the overlay is clicked', () => {
    const { onClose } = renderModal()
    fireEvent.click(document.querySelector('.ad-wl-modal-overlay'))
    expect(onClose).not.toHaveBeenCalled()
  })
})
