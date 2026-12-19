// Profile — an unavailable trust score must read as an error, not as 0, and a
// capped request history must admit it is showing only the latest few.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

const getMe = vi.hoisted(() => vi.fn())
const getMyScore = vi.hoisted(() => vi.fn())
const listRequests = vi.hoisted(() => vi.fn())

vi.mock('../services', () => ({
  authService: { getMe, updateBuyerProfile: vi.fn(), updateSellerProfile: vi.fn(), uploadAvatar: vi.fn() },
  buyerRequestService: { list: listRequests },
  trustService: { getMyScore },
  followService: {
    buyerFollowers: vi.fn().mockResolvedValue({ results: [], count: 0 }),
    sellerFollowers: vi.fn().mockResolvedValue({ results: [], count: 0 }),
    toggle: vi.fn(),
  },
}))
vi.mock('../services/categoryService', () => ({
  categoryService: { list: vi.fn().mockResolvedValue([]) },
}))
vi.mock('../context/AppContext', () => ({
  useApp: () => ({ user: null, updateUser: vi.fn(), setUser: vi.fn() }),
}))
vi.mock('../context/RightPanelContext', () => ({
  useRightPanel: () => ({ setPanelContent: vi.fn() }),
}))

import ProfilePage from '../pages/Profile'

function renderProfile() {
  return render(
    <MemoryRouter>
      <ProfilePage />
    </MemoryRouter>,
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  getMyScore.mockResolvedValue({ score: 72 })
})

describe('Profile trust score error state', () => {
  it('shows "—" and an unavailable message when the score request fails', async () => {
    getMyScore.mockRejectedValue(new Error('network down'))
    getMe.mockResolvedValue({
      user: { id: 5, email: 'seller@example.com', is_seller: true, seller_profile: {} },
    })

    renderProfile()

    expect(await screen.findByText('Trust score is unavailable right now.')).toBeInTheDocument()
    const value = document.querySelector('.pf-trust-value')
    expect(value).toHaveTextContent('—')
    expect(value).not.toHaveTextContent('0')
  })
})

describe('Profile request history truncation', () => {
  it('says how many requests are not shown when the API has more than the cap', async () => {
    const results = Array.from({ length: 5 }, (_, i) => ({
      id: i + 1,
      title: `Request ${i + 1}`,
      status: 'open',
      created_at: '2026-11-01T10:00:00Z',
    }))
    listRequests.mockResolvedValue({ count: 12, results })
    getMe.mockResolvedValue({
      user: { id: 6, email: 'buyer@example.com', is_buyer: true, buyer_profile: {} },
    })

    renderProfile()

    expect(await screen.findByText('Showing latest 5 of 12 requests.')).toBeInTheDocument()
    expect(listRequests).toHaveBeenCalledWith(
      expect.objectContaining({ buyer: 'me', page_size: 5 }),
    )
  })

  it('does not claim truncation when everything fits', async () => {
    listRequests.mockResolvedValue({
      count: 2,
      results: [
        { id: 1, title: 'Only request', status: 'open', created_at: '2026-11-01T10:00:00Z' },
        { id: 2, title: 'Second request', status: 'open', created_at: '2026-10-01T10:00:00Z' },
      ],
    })
    getMe.mockResolvedValue({
      user: { id: 6, email: 'buyer@example.com', is_buyer: true, buyer_profile: {} },
    })

    renderProfile()

    expect(await screen.findByText('Only request')).toBeInTheDocument()
    expect(screen.queryByText(/Showing latest/)).toBeNull()
  })
})
