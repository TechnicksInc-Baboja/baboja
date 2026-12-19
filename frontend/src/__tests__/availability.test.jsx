// Phase 12 · Area 1 — Seller availability updates
//
// Target: src/pages/Dashboard/AvailabilityQuickCard.jsx (plus the
// authService.updateSellerProfile endpoint it drives).
// The availability switch must call the seller profile service with the
// chosen state and reflect the new active value in the UI.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

const updateSellerProfile = vi.hoisted(() => vi.fn())

vi.mock('../services', () => ({
  authService: { updateSellerProfile },
}))

vi.mock('../context/AppContext', () => ({
  useApp: vi.fn(),
}))

import { useApp } from '../context/AppContext'
import AvailabilityQuickCard from '../pages/Dashboard/AvailabilityQuickCard'

function mockContext(user) {
  useApp.mockReturnValue({
    user,
    setUser: vi.fn(),
  })
}

const SELLER = {
  id: 7,
  is_seller: true,
  seller_profile: {
    availability: 'available',
    max_concurrent_orders: 5,
    capacities: [{ category_id: 3, category_name: 'Electronics', available_qty: 40 }],
  },
}

describe('AvailabilityQuickCard (Area 1 — seller availability updates)', () => {
  beforeEach(() => {
    updateSellerProfile.mockReset()
    useApp.mockReset()
    mockContext(SELLER)
  })

  it('renders the current availability as active', () => {
    render(<AvailabilityQuickCard />)

    expect(screen.getByText('My Availability')).toBeInTheDocument()
    const active = screen.getByRole('button', { name: 'Available' })
    expect(active).toHaveClass('avq-btn--on')
    // Current state is also summarised in the header line.
    expect(screen.getByText(/controls your visibility to new matching opportunities/)).toBeInTheDocument()
  })

  it('calls authService.updateSellerProfile with the new value and reflects it (available → busy)', async () => {
    updateSellerProfile.mockResolvedValue({ availability: 'busy' })
    render(<AvailabilityQuickCard />)

    await userEvent.click(screen.getByRole('button', { name: 'Busy' }))

    await waitFor(() => {
      expect(updateSellerProfile).toHaveBeenCalledTimes(1)
    })
    expect(updateSellerProfile).toHaveBeenCalledWith({ availability: 'busy' })

    // UI reflects the new value: "Busy" becomes the active button.
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Busy' })).toHaveClass('avq-btn--on')
    })
    expect(screen.getByRole('button', { name: 'Available' })).not.toHaveClass('avq-btn--on')
  })

  it('does not call the service when re-selecting the current value', async () => {
    render(<AvailabilityQuickCard />)

    await userEvent.click(screen.getByRole('button', { name: 'Available' }))

    // Give any promise a tick to flush.
    await waitFor(() => expect(screen.getByRole('button', { name: 'Available' })).toHaveClass('avq-btn--on'))
    expect(updateSellerProfile).not.toHaveBeenCalled()
  })

  it('keeps the previous availability when the service call fails', async () => {
    updateSellerProfile.mockRejectedValue(new Error('Network down'))
    render(<AvailabilityQuickCard />)

    await userEvent.click(screen.getByRole('button', { name: 'Unavailable' }))

    expect(updateSellerProfile).toHaveBeenCalledWith({ availability: 'unavailable' })
    await waitFor(() => {
      // Still active: previous state preserved on failure.
      expect(screen.getByRole('button', { name: 'Available' })).toHaveClass('avq-btn--on')
    })
    expect(screen.getByRole('button', { name: 'Unavailable' })).not.toHaveClass('avq-btn--on')
  })

  it('disables the buttons while saving', async () => {
    let resolveSave
    updateSellerProfile.mockImplementation(
      () => new Promise((resolve) => { resolveSave = resolve }))
    render(<AvailabilityQuickCard />)

    await userEvent.click(screen.getByRole('button', { name: 'Busy' }))

    expect(updateSellerProfile).toHaveBeenCalled()
    const busy = screen.getByRole('button', { name: 'Busy' })
    expect(busy).toBeDisabled()

    await waitFor(() => {
      resolveSave?.({ availability: 'busy' })
      // Wait for saving to end.
    })
    await waitFor(() => expect(busy).not.toBeDisabled())
  })

  it('renders nothing for non-seller users', () => {
    mockContext({ ...SELLER, is_seller: false })
    const { container } = render(<AvailabilityQuickCard />)
    expect(container).toBeEmptyDOMElement()
  })
})
