// Phase 12 · Area 4 — Seller opportunity display
//
// Target: src/pages/Dashboard/components/MatchOpportunitiesFeed.jsx and
// src/pages/Dashboard/components/SellerMatchInbox.jsx.
// Opportunities from mocked matching/requests services must render with
// title, budget and offer/match status.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
const listDemands = vi.hoisted(() => vi.fn())
const listCategories = vi.hoisted(() => vi.fn())
const getMyTrustScore = vi.hoisted(() => vi.fn())
const getMyNotificationLogs = vi.hoisted(() => vi.fn())
const getMyOfferTracking = vi.hoisted(() => vi.fn())
const getContactAccess = vi.hoisted(() => vi.fn())

vi.mock('../services/buyerRequestService', () => ({
  buyerRequestService: { list: listDemands },
}))
vi.mock('../services/categoryService', () => ({
  categoryService: { list: listCategories },
}))
vi.mock('../services/adminMatchingService', () => ({
  matchingService: {
    getMyTrustScore,
    getMyNotificationLogs,
    getMyOfferTracking,
  },
}))
vi.mock('../services', () => ({
  walletService: { getContactAccess },
}))
vi.mock('../context/AppContext', () => ({
  useApp: () => ({ refreshUser: vi.fn() }),
}))

import MatchOpportunitiesFeed from '../pages/Dashboard/components/MatchOpportunitiesFeed'
import SellerMatchInbox from '../pages/Dashboard/components/SellerMatchInbox'
import userEvent from '@testing-library/user-event'

function renderWithRouter(ui) {
  return render(<MemoryRouter>{ui}</MemoryRouter>)
}

describe('MatchOpportunitiesFeed (Area 4 — seller opportunity display)', () => {
  beforeEach(() => {
    listDemands.mockReset()
    listCategories.mockReset().mockResolvedValue([{ id: 3, name: 'Electronics' }])
    getMyTrustScore.mockReset().mockResolvedValue({ trust_score: 85 })
    getMyNotificationLogs.mockReset().mockResolvedValue([{ id: 1, demand_id: '101', status: 'sent' }])
    getContactAccess.mockReset().mockResolvedValue({ has_access: true, fee: '500', duration_days: 3 })
  })

  it('renders open demands with title, budget and match status from the API', async () => {
    listDemands.mockResolvedValue({
      results: [
        {
          id: 101,
          title: 'Bulk smartphone order – latest models',
          description: 'Latest models, 50 units',
          category: { id: 3, name: 'Electronics' },
          budget_max: '12500',
          created_at: new Date().toISOString(),
        },
        {
          id: 102,
          title: 'Office chairs for startup office',
          category: { id: 1, name: 'Office Furniture' },
          budget_max: '80000',
          created_at: new Date().toISOString(),
        },
      ],
    })
    renderWithRouter(<MatchOpportunitiesFeed />)

    // Title
    expect(await screen.findByText('Bulk smartphone order – latest models')).toBeInTheDocument()
    expect(screen.getByText('Office chairs for startup office')).toBeInTheDocument()

    // Budget formatted from budget_max
    expect(screen.getByText(/Up to ₦12,500/)).toBeInTheDocument()
    expect(screen.getByText(/Up to ₦80,000/)).toBeInTheDocument()

    // Category name is displayed
    expect(screen.getAllByText('Electronics').length).toBeGreaterThan(0)

    // Trust score remains separate from the matching-engine status.
    await screen.findByText(/Trust: 85%/)

    // Matching IDs are normalized and real matches are promoted in the list.
    expect(await screen.findByText('1 match')).toBeInTheDocument()
    const matchedDemand = screen.getByText('Bulk smartphone order – latest models').closest('.mof-item')
    expect(matchedDemand).toHaveClass('mof-item--matched')
    expect(screen.getByText('Office chairs for startup office').closest('.mof-item'))
      .not.toHaveClass('mof-item--matched')
    expect(await screen.findByText('1 active match from the matching engine.')).toBeInTheDocument()
  })

  it('filters opportunities through the search box', async () => {
    listDemands.mockResolvedValue({
      results: [
        { id: 101, title: 'Bulk smartphones', created_at: new Date().toISOString() },
        { id: 102, title: 'Office chairs', created_at: new Date().toISOString() },
      ],
    })
    renderWithRouter(<MatchOpportunitiesFeed />)

    expect(await screen.findByText('Bulk smartphones')).toBeInTheDocument()

    await userEvent.type(screen.getByPlaceholderText('Search demands…'), 'chairs')
    await waitFor(() => {
      expect(screen.queryByText('Bulk smartphones')).not.toBeInTheDocument()
    })
    expect(screen.getByText('Office chairs')).toBeInTheDocument()
  })

  it('shows the empty state when no opportunities exist', async () => {
    listDemands.mockResolvedValue({ results: [] })
    renderWithRouter(<MatchOpportunitiesFeed />)

    await screen.findByText('No matching opportunities found')
  })

  it('clearly reports when there are no active matches', async () => {
    getMyNotificationLogs.mockResolvedValue([])
    listDemands.mockResolvedValue({
      results: [{ id: 102, title: 'Office chairs', created_at: new Date().toISOString() }],
    })
    renderWithRouter(<MatchOpportunitiesFeed />)

    expect(await screen.findByText('0 matches')).toBeInTheDocument()
    expect(await screen.findByText(/No active matches yet/i)).toBeInTheDocument()
    expect(screen.getByText('Office chairs')).toBeInTheDocument()
  })

  it('surfaces a matching-status API error instead of showing zero matches', async () => {
    getMyNotificationLogs.mockRejectedValue(new Error('Matching service unavailable'))
    listDemands.mockResolvedValue({ results: [] })
    renderWithRouter(<MatchOpportunitiesFeed />)

    expect(await screen.findByText(/Matching status unavailable: Matching service unavailable/i))
      .toBeInTheDocument()
    expect(screen.queryByText('0 matches')).not.toBeInTheDocument()
  })
})

describe('SellerMatchInbox (Area 4 — offer status in matching inbox)', () => {
  beforeEach(() => {
    getMyNotificationLogs.mockReset()
    getMyOfferTracking.mockReset()
    getContactAccess.mockReset().mockResolvedValue({ has_access: true })
  })

  it('renders matched demands with countdown + budget and submitted offer statuses', async () => {
    getMyNotificationLogs.mockResolvedValue([
      {
        id: 1, demand_id: 201, demand_title: 'Standing desks for co-working hub',
        demand_budget: '45000', status: 'sent', expires_in_hours: 6, response_window_hours: 24,
      },
      {
        id: 2, demand_id: 202, demand_title: 'Custom lanyards', status: 'responded',
        expires_in_hours: null, response_window_hours: null,
      },
    ])
    getMyOfferTracking.mockResolvedValue({
      results: [
        { demand_id: 203, seller_id: 7, demand_title: 'Gaming chairs bulk', offer_status: 'accepted' },
        { demand_id: 204, seller_id: 7, demand_title: 'Whiteboard packs', offer_status: 'rejected' },
      ],
    })
    renderWithRouter(<SellerMatchInbox />)

    // New opportunity (status 'sent')
    expect(await screen.findByText('Standing desks for co-working hub')).toBeInTheDocument()
    expect(screen.getByText(/₦45,000/)).toBeInTheDocument()
    expect(screen.getByText(/6h left/)).toBeInTheDocument()
    expect(screen.getByText(/1 new opportunit(y|ies) waiting\./)).toBeInTheDocument()

    // History (status 'responded')
    expect(screen.getByText('Custom lanyards')).toBeInTheDocument()
    expect(screen.getByText('Responded')).toBeInTheDocument()

    // Submitted offers with their statuses
    expect(screen.getByText('Your submitted offers')).toBeInTheDocument()
    expect(screen.getByText('Gaming chairs bulk')).toBeInTheDocument()
    expect(screen.getByText('Accepted')).toBeInTheDocument()
    expect(screen.getByText('Whiteboard packs')).toBeInTheDocument()
    expect(screen.getByText('Rejected')).toBeInTheDocument()
  })

  it('shows the empty state when there are no logs and no offers', async () => {
    getMyNotificationLogs.mockResolvedValue([])
    getMyOfferTracking.mockResolvedValue({ results: [] })
    renderWithRouter(<SellerMatchInbox />)

    await screen.findByText('No new matching opportunities yet')
  })

  it('shows an error banner when the notification logs fail', async () => {
    getMyNotificationLogs.mockRejectedValue(new Error('Session expired'))
    getMyOfferTracking.mockRejectedValue(new Error('Session expired'))
    renderWithRouter(<SellerMatchInbox />)

    await screen.findByText('Session expired')
  })
})
