import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'

const getSellerProfile = vi.hoisted(() => vi.fn())
const getSellerReviews = vi.hoisted(() => vi.fn())
const sellerFollowers = vi.hoisted(() => vi.fn())

vi.mock('../services', () => ({
  reviewService: { getSellerProfile, getSellerReviews },
  followService: { sellerFollowers },
}))

import SellerProfile from '../pages/SellerProfile'

const PROFILE = {
  id: 9,
  first_name: 'Tunde',
  last_name: 'Store',
  avatar: null,
  business_name: 'Tunde Stores',
  business_description: '',
  verification_status: 'verified',
  is_verified: true,
  date_joined: '2026-01-01T00:00:00Z',
  total_reviews: 0,
  overall_rating: null,
  honesty_score: null,
  transparency_score: null,
  reliability_score: null,
  total_completed_orders: 0,
  total_successful_escrows: 0,
  total_disputes: 0,
  positive_review_pct: null,
  follower_count: 1,
}

const FOLLOWERS = [
  { id: 3, name: 'Ada Obi', avatar: null, is_verified: true, is_buyer: true, is_seller: false },
]

function renderPage() {
  return render(
    <MemoryRouter initialEntries={['/sellers/9/profile']}>
      <Routes>
        <Route path="/sellers/:id/profile" element={<SellerProfile />} />
      </Routes>
    </MemoryRouter>,
  )
}

describe('Seller profile — buyer followers', () => {
  beforeEach(() => {
    getSellerProfile.mockReset().mockResolvedValue(PROFILE)
    getSellerReviews.mockReset().mockResolvedValue({ results: [] })
    sellerFollowers.mockReset().mockResolvedValue({ results: FOLLOWERS, count: 1 })
  })

  it('shows the buyer follower count and list', async () => {
    renderPage()

    expect(await screen.findByText('Ada Obi')).toBeInTheDocument()
    expect(screen.getByText('Buyers following (1)')).toBeInTheDocument()
    expect(screen.getByText('Buyers Following')).toBeInTheDocument()
    expect(sellerFollowers).toHaveBeenCalledWith('9')
  })
})
