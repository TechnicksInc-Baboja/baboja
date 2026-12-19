// Phase 12 (B): seller availability updates.
// The quick card is the seller-facing availability switch: picking a
// state persists it through authService.updateSellerProfile, updates
// the auth context and mirrors the user into localStorage; a failed
// save keeps the previous state (no context or storage mutation).
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

const h = vi.hoisted(() => ({
  updateSellerProfile: vi.fn(),
  setUser: vi.fn(),
  userRef: { current: null },
}))

vi.mock('../../services', () => ({
  authService: { updateSellerProfile: h.updateSellerProfile },
}))

vi.mock('../../context/AppContext', () => ({
  useApp: () => ({ user: h.userRef.current, setUser: h.setUser }),
}))

import AvailabilityQuickCard from './AvailabilityQuickCard'

const SELLER_USER = {
  id: 7,
  is_seller: true,
  seller_profile: {
    availability: 'available',
    max_concurrent_orders: 5,
    capacities: [{ category_id: 3, category_name: 'Office Furniture', available_qty: 12 }],
  },
}

describe('AvailabilityQuickCard', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    localStorage.clear()
    h.userRef.current = SELLER_USER
  })

  it('renders nothing for non-sellers', () => {
    h.userRef.current = { id: 8, is_seller: false }
    const { container } = render(<AvailabilityQuickCard />)
    expect(container.querySelector('.avq-card')).toBeNull()
    expect(screen.queryByText('My Availability')).not.toBeInTheDocument()
  })

  it('shows the active availability state and capacity chips', () => {
    render(<AvailabilityQuickCard />)
    expect(screen.getByText('My Availability')).toBeInTheDocument()
    // The Available button is the active quick switch and the header line
    // also summarises the current state.
    expect(screen.getByRole('button', { name: 'Available' })).toBeInTheDocument()
    expect(screen.getByText(/controls your visibility to new matching opportunities/)).toBeInTheDocument()
    expect(screen.getByText('Max concurrent orders: 5')).toBeInTheDocument()
    expect(screen.getByText(/Office Furniture: 12 available/)).toBeInTheDocument()
    // All four availability buttons are offered as the quick switch.
    for (const label of ['Available', 'Limited Capacity', 'Busy', 'Unavailable']) {
      expect(screen.getByRole('button', { name: label })).toBeInTheDocument()
    }
  })

  it('persists a new availability through the service, context and storage', async () => {
    const userEv = userEvent.setup()
    h.updateSellerProfile.mockResolvedValue({})
    render(<AvailabilityQuickCard />)
    await userEv.click(screen.getByRole('button', { name: 'Busy' }))
    await waitFor(() => {
      expect(h.updateSellerProfile).toHaveBeenCalledWith({ availability: 'busy' })
      expect(h.setUser).toHaveBeenCalledWith(
        expect.objectContaining({
          seller_profile: expect.objectContaining({ availability: 'busy' }),
        }),
      )
    })
    expect(localStorage.getItem('rd_user')).toContain('"availability":"busy"')
  })

  it('keeps the previous state when the save fails', async () => {
    const userEv = userEvent.setup()
    h.updateSellerProfile.mockRejectedValue(new Error('network down'))
    render(<AvailabilityQuickCard />)
    await userEv.click(screen.getByRole('button', { name: 'Unavailable' }))
    await waitFor(() => expect(h.updateSellerProfile).toHaveBeenCalled())
    // Failure path: context and localStorage are never mutated.
    expect(h.setUser).not.toHaveBeenCalled()
    expect(localStorage.getItem('rd_user')).toBeNull()
    // The still-active state remains "Available" in the header summary.
    expect(screen.getByRole('button', { name: 'Available' })).toHaveClass('avq-btn--on')
  })
})
