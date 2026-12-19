import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

const adminServiceMock = vi.hoisted(() => ({
  analyticsOverview: vi.fn(),
  analyticsRevenue: vi.fn(),
}))

vi.mock('../services/adminService', () => ({
  adminService: adminServiceMock,
}))

import AdminRevenue from '../pages/AdminRevenue'

describe('AdminRevenue', () => {
  beforeEach(() => {
    adminServiceMock.analyticsOverview.mockReset().mockResolvedValue({
      kpis: { revenue: { current: '1210.00', change_pct: null } },
    })
    adminServiceMock.analyticsRevenue.mockReset().mockResolvedValue({
      data: [{
        key: '2026-11',
        order_commissions: '10.00',
        seller_contact_fees: '500.00',
        buyer_contact_fees: '300.00',
        reel_post_fees: '200.00',
        reel_comment_fees: '200.00',
        total: '1210.00',
      }],
    })
  })

  it('shows total revenue and a breakdown from admin analytics', async () => {
    render(<AdminRevenue />)

    expect(await screen.findByRole('heading', { name: 'Platform Revenue' })).toBeInTheDocument()
    expect((await screen.findAllByText('₦1,210.00')).length).toBeGreaterThan(0)

    const breakdown = screen.getByRole('region', { name: 'Revenue breakdown' })
    expect(within(breakdown).getByText('Order commissions')).toBeInTheDocument()
    expect(within(breakdown).getByText('Seller contact access')).toBeInTheDocument()
    expect(within(breakdown).getByText('Buyer contact access')).toBeInTheDocument()
    expect(within(breakdown).getByText('Reel posting fees')).toBeInTheDocument()
    expect(within(breakdown).getByText('Reel comment access')).toBeInTheDocument()

    await waitFor(() => {
      expect(adminServiceMock.analyticsOverview).toHaveBeenCalledWith(
        expect.objectContaining({ period: 'monthly' }),
      )
      expect(adminServiceMock.analyticsRevenue).toHaveBeenCalledWith(
        expect.objectContaining({ period: 'monthly' }),
      )
    })
  })

  it('reloads revenue for a selected period', async () => {
    render(<AdminRevenue />)
    await screen.findAllByText('₦1,210.00')

    await userEvent.click(screen.getByRole('button', { name: 'Daily' }))

    await waitFor(() => {
      expect(adminServiceMock.analyticsRevenue).toHaveBeenLastCalledWith(
        expect.objectContaining({ period: 'daily' }),
      )
    })
  })
})
