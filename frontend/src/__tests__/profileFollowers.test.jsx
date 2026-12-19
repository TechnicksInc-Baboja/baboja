import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'

const getMe = vi.hoisted(() => vi.fn())
const buyerFollowers = vi.hoisted(() => vi.fn())
const sellerFollowers = vi.hoisted(() => vi.fn())
const toggle = vi.hoisted(() => vi.fn())

vi.mock('../services', () => ({
  authService: { getMe, updateBuyerProfile: vi.fn(), updateSellerProfile: vi.fn(), uploadAvatar: vi.fn() },
  trustService: { getMyScore: vi.fn().mockResolvedValue({ score: 80 }) },
  buyerRequestService: { list: vi.fn().mockResolvedValue({ results: [], count: 0 }) },
  followService: { buyerFollowers, sellerFollowers, toggle },
}))

vi.mock('../context/AppContext', () => ({
  useApp: () => ({ user: null, updateUser: vi.fn(), setUser: vi.fn() }),
}))

vi.mock('../context/RightPanelContext', () => ({
  useRightPanel: () => ({ setPanelContent: vi.fn() }),
}))

import ProfilePage from '../pages/Profile'

const BUYER = {
  id: 3,
  email: 'ada@example.com',
  first_name: 'Ada',
  last_name: 'Obi',
  is_buyer: true,
  is_seller: false,
  is_staff: false,
  buyer_profile: { bio: '' },
}

const FOLLOWERS = [
  { id: 7, name: 'Tunde Stores', avatar: null, is_verified: true, is_following: false },
]

function renderPage() {
  return render(
    <MemoryRouter initialEntries={['/profile']}>
      <ProfilePage />
    </MemoryRouter>,
  )
}

describe('Own profile — sellers following the buyer', () => {
  beforeEach(() => {
    getMe.mockReset().mockResolvedValue(BUYER)
    buyerFollowers.mockReset().mockResolvedValue({ results: FOLLOWERS, count: 1 })
    sellerFollowers.mockReset().mockResolvedValue({ results: [], count: 0 })
    toggle.mockReset().mockResolvedValue({ following: true })
  })

  it('lists sellers following the buyer with a follow-back action', async () => {
    renderPage()

    expect(await screen.findByText('Sellers following you (1)')).toBeInTheDocument()
    expect(screen.getByText('Tunde Stores')).toBeInTheDocument()

    const row = screen.getByText('Tunde Stores').closest('.sp-follower-row')
    await userEvent.click(within(row).getByRole('button', { name: /follow back/i }))

    expect(toggle).toHaveBeenCalledWith(7)
    expect(await within(row).findByRole('button', { name: /following/i }))
      .toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByText(/view all followers/i)).toBeInTheDocument()
  })

  it('previews only the newest five followers and shows the real total', async () => {
    const many = Array.from({ length: 6 }, (_, i) => ({
      id: 100 + i, name: `Seller ${i}`, avatar: null, is_verified: false, is_following: false,
    }))
    buyerFollowers.mockResolvedValue({ results: many, count: 9 })
    renderPage()

    expect(await screen.findByText('Sellers following you (9)')).toBeInTheDocument()
    expect(screen.getByText('Seller 4')).toBeInTheDocument()
    expect(screen.queryByText('Seller 5')).not.toBeInTheDocument()
    expect(buyerFollowers).toHaveBeenCalledWith(3, { page_size: 5 })
  })
})
