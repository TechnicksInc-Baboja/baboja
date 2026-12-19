// OrderActionModal — button must never be stuck on "Processing…".
//
// The modal used to clear `submitting` only on the success path, so a handler
// that threw (or resolved without closing) left the action unusable.
import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import OrderActionModal from '../pages/AdminOrders/OrderActionModal'

function renderModal(onConfirm: (reason: string) => Promise<void> | void) {
  render(
    <OrderActionModal
      title="Cancel Order"
      description="This order will be cancelled."
      actionColor="#ef4444"
      confirmLabel="Cancel Order"
      onConfirm={onConfirm}
      onClose={() => {}}
    />,
  )
  fireEvent.change(screen.getByPlaceholderText(/enter reason/i), {
    target: { value: 'Buyer did not respond for two weeks' },
  })
  fireEvent.click(screen.getByRole('button', { name: 'Cancel Order' }))
}

describe('OrderActionModal failure handling', () => {
  it('shows the error and re-enables the button when the handler throws', async () => {
    const onConfirm = vi.fn().mockRejectedValue(new Error('Escrow already released'))
    renderModal(onConfirm)

    expect(await screen.findByText('Escrow already released')).toBeInTheDocument()
    const button = screen.getByRole('button', { name: 'Cancel Order' })
    expect(button).toBeEnabled()
    expect(screen.queryByText('Processing…')).toBeNull()
  })

  it('re-enables the button when the handler resolves without closing', async () => {
    const onConfirm = vi.fn().mockResolvedValue(undefined)
    renderModal(onConfirm)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Cancel Order' })).toBeEnabled()
    })
    expect(onConfirm).toHaveBeenCalledWith('Buyer did not respond for two weeks')
  })
})
