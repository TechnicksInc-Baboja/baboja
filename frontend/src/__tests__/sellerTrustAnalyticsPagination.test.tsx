// SellerTrustAnalytics — the statuses endpoint is paginated; the widget must
// walk every page instead of silently analysing only the first 100 sellers.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'

const getSellerStatuses = vi.hoisted(() => vi.fn())
const getSellerTrust = vi.hoisted(() => vi.fn())

vi.mock('../services/adminMatchingService', () => ({
  adminMatchingService: { getSellerStatuses, getSellerTrust },
}))

import SellerTrustAnalytics from '../pages/AdminDashboard/components/SellerTrustAnalytics'

beforeEach(() => {
  vi.clearAllMocks()
  getSellerStatuses
    .mockResolvedValueOnce({
      count: 2,
      next: 'http://api/matching/admin/seller-statuses/?page=2',
      results: [{ seller_id: 1, seller_name: 'Alpha Supplies' }],
    })
    .mockResolvedValueOnce({
      count: 2,
      next: null,
      results: [{ seller_id: 2, seller_name: 'Beta Trading' }],
    })
  getSellerTrust.mockImplementation((id: number) =>
    Promise.resolve({ trust_score: id === 1 ? '9' : '6' }),
  )
})

describe('SellerTrustAnalytics pagination', () => {
  it('walks past the first page and counts every seller', async () => {
    render(<SellerTrustAnalytics />)

    expect((await screen.findAllByText('Beta Trading')).length).toBeGreaterThan(0)
    expect(screen.getAllByText('Alpha Supplies').length).toBeGreaterThan(0)

    expect(getSellerStatuses).toHaveBeenCalledTimes(2)
    expect(getSellerStatuses).toHaveBeenNthCalledWith(1, { page_size: 100, page: 1 })
    expect(getSellerStatuses).toHaveBeenNthCalledWith(2, { page_size: 100, page: 2 })
    expect(getSellerTrust).toHaveBeenCalledTimes(2)
  })

  it('stops when the response has no next page', async () => {
    getSellerStatuses.mockReset()
    getSellerStatuses.mockResolvedValue({ count: 1, next: null, results: [{ seller_id: 1, seller_name: 'Solo Seller' }] })

    render(<SellerTrustAnalytics />)

    expect((await screen.findAllByText('Solo Seller')).length).toBeGreaterThan(0)
    expect(getSellerStatuses).toHaveBeenCalledTimes(1)
  })
})
