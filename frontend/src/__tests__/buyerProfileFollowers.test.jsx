import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'

const getBuyerProfile = vi.hoisted(() => vi.fn())
const getBuyerReviews = vi.hoisted(() => vi.fn())
const buyerFollowers = vi.hoisted(() => vi.fn())
const toggle = vi.hoisted(() => vi.fn())

const appState = vi.hoisted(() => ({ isAuthenticated: true, isBuyer: true, isSeller: false }))

vi.mock('../services', () => ({
  reviewService: { getBuyerProfile, getBuyerReviews },
  followService: { buyerFollowers, toggle },
}))

vi.mock('../context/AppContext', () => ({
  useApp: () => appState,
}))

import BuyerProfile from '../pages/BuyerProfile'

const PROFILE = {
  id: 3,
  first_name: 'Ada',
  last_name: 'Obi',
  avatar: null,
  bio: '',
  is_verified: true,
  date_joined: '2026-01-01T00:00:00Z',
  total_reviews: 0,
  overall_rating: null,
  honesty_score: null,
  transparency_score: null,
  reliability_score: null,
  total_orders_placed: 0,
  total_completed_orders: 0,
  positive_review_pct: null,
  follower_count: 2,
  seller_can_follow: false,
  seller_is_following: false,
}

const FOLLOWERS = [
  { id: 7, name: 'Tunde Stores', avatar: null, is_verified: true, is_seller: true, is_buyer: false, is_following: false },
  { id: 8, name: 'Amaka Ltd', avatar: null, is_verified: false, is_seller: true, is_buyer: false, is_following: true },
]

function renderPage() {
  return render(
    <MemoryRouter initialEntries={['/buyers/3/profile']}>
      <Routes>
        <Route path="/buyers/:id/profile" element={<BuyerProfile />} />
      </Routes>
    </MemoryRouter>,
  )
}

describe('Buyer profile — seller followers', () => {
  beforeEach(() => {
    getBuyerProfile.mockReset().mockResolvedValue(PROFILE)
    getBuyerReviews.mockReset().mockResolvedValue({ results: [] })
    buyerFollowers.mockReset().mockResolvedValue({ results: FOLLOWERS, count: 2 })
    toggle.mockReset().mockResolvedValue({ following: true })
    appState.isAuthenticated = true
    appState.isBuyer = true
    appState.isSeller = false
  })

  it('shows the follower count and sellers following', async () => {
    renderPage()

    expect(await screen.findByText('Tunde Stores')).toBeInTheDocument()
    expect(screen.getByText('Amaka Ltd')).toBeInTheDocument()
    expect(screen.getByText('Sellers following (2)')).toBeInTheDocument()
    expect(screen.getByText('Sellers Following')).toBeInTheDocument()
  })

  it('lets a buyer follow back and reflects the new state', async () => {
    renderPage()

    const followBack = await screen.findByRole('button', { name: /follow back/i })
    await userEvent.click(followBack)

    expect(toggle).toHaveBeenCalledWith(7)
    const row = screen.getByText('Tunde Stores').closest('.sp-follower-row')
    expect(await within(row).findByRole('button', { name: /following/i }))
      .toHaveAttribute('aria-pressed', 'true')
  })

  it('hides follow-back buttons from anonymous or non-buyer viewers', async () => {
    appState.isAuthenticated = false
    appState.isBuyer = false
    renderPage()

    expect(await screen.findByText('Tunde Stores')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /follow back/i })).not.toBeInTheDocument()
  })

  it('lets a seller follow the buyer from their profile after completing an order', async () => {
    appState.isBuyer = false
    appState.isSeller = true
    getBuyerProfile.mockResolvedValue({
      ...PROFILE,
      seller_can_follow: true,
    })
    renderPage()

    await userEvent.click(await screen.findByRole('button', { name: /follow buyer/i }))

    expect(toggle).toHaveBeenCalledWith('3')
    expect(await screen.findByRole('button', { name: /following/i }))
      .toHaveAttribute('aria-pressed', 'true')
  })

  it('explains that a completed order is required before sellers can follow', async () => {
    appState.isBuyer = false
    appState.isSeller = true
    renderPage()

    expect(await screen.findByText(/after completing an order with them/i)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /follow buyer/i })).not.toBeInTheDocument()
  })
})
