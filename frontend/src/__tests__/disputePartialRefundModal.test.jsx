// Admin dispute partial-refund modal — input validation regression tests.
//
// The modal used to accept any split within 0.005 of the escrow, but the
// backend parses Decimal(2dp) and demands an exact match, so e.g.
// 40.001 + 59.999 passed the browser and failed on the server. The modal now
// works in kobo and rejects more than two decimal places up front.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'

import DisputeActionModal from '../pages/AdminDisputes/DisputeActionModal'

const NOTE = 'Resolved after reviewing the evidence.'

function setup(escrowAmount = '100.00') {
  const onSubmit = vi.fn().mockResolvedValue(undefined)
  render(
    <DisputeActionModal
      action="partial_refund"
      label="Partial Refund"
      escrowAmount={escrowAmount}
      onSubmit={onSubmit}
      onClose={() => {}}
    />,
  )
  const [buyerInput, sellerInput] = screen.getAllByPlaceholderText('0.00')
  return { onSubmit, buyerInput, sellerInput }
}

function fill({ buyerInput, sellerInput }, buyer, seller) {
  if (buyer) fireEvent.change(buyerInput, { target: { value: buyer } })
  if (seller) fireEvent.change(sellerInput, { target: { value: seller } })
  fireEvent.change(screen.getByPlaceholderText('Explain the reasoning for this resolution...'), { target: { value: NOTE } })
  fireEvent.click(screen.getByRole('button', { name: 'Confirm Partial Refund' }))
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('DisputeActionModal partial refund', () => {
  it('labels the inputs as naira and discloses the seller commission', () => {
    setup()
    expect(screen.getByText('Buyer Refund (₦)')).toBeInTheDocument()
    expect(screen.getByText('Seller Release (₦)')).toBeInTheDocument()
    expect(screen.getByText(/minus the platform commission/i)).toBeInTheDocument()
    expect(screen.queryByText(/\(\$\)/)).not.toBeInTheDocument()
  })

  it('rejects amounts with more than 2 decimal places even when they sum exactly', async () => {
    const ctx = setup()
    fill(ctx, '40.001', '59.999')

    expect(screen.getByText(/at most 2 decimal places/i)).toBeInTheDocument()
    expect(ctx.onSubmit).not.toHaveBeenCalled()
  })

  it('rejects a split that does not exactly equal the escrow', async () => {
    const ctx = setup()
    fill(ctx, '40.00', '59.99')

    expect(screen.getByText(/must equal the escrow amount \(₦100\.00\)/i)).toBeInTheDocument()
    expect(ctx.onSubmit).not.toHaveBeenCalled()
  })

  it('submits an exact split', async () => {
    const ctx = setup()
    fill(ctx, '40.00', '60.00')

    expect(ctx.onSubmit).toHaveBeenCalledWith(NOTE, {
      partial_refund_buyer: '40.00',
      partial_refund_seller: '60.00',
    })
  })
})
