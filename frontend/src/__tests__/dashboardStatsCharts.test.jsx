import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

const getStats = vi.hoisted(() => vi.fn())
const listBuyerRequests = vi.hoisted(() => vi.fn())
const listOffers = vi.hoisted(() => vi.fn())
const appState = vi.hoisted(() => ({ user: { id: 1, first_name: 'Ada' }, isBuyer: false, isSeller: false }))

vi.mock('../services', () => ({
  dashboardService: { getStats },
}))

vi.mock('../services/buyerRequestService', () => ({
  buyerRequestService: { list: listBuyerRequests },
}))

vi.mock('../services/offersService', () => ({
  offersService: { list: listOffers },
}))

vi.mock('../context/AppContext', () => ({
  useApp: () => appState,
}))

vi.mock('../pages/Dashboard/components/DemandStatusTracker', () => ({
  default: () => <div data-testid="demand-tracker">Your Demands</div>,
}))

vi.mock('../pages/Dashboard/components/MatchOpportunitiesFeed', () => ({
  default: () => <div data-testid="matching-opportunities-feed" />,
}))

import BuyerDashboard from '../pages/Dashboard/BuyerDashboard'
import SellerDashboard from '../pages/Dashboard/SellerDashboard'

const STATS = {
  buyer: { active_requests: 2, offers_received: 5 },
  seller: { total_offers: 11, accepted_offers: 4 },
}

function renderDashboard(Component, role) {
  appState.isBuyer = role === 'buyer'
  appState.isSeller = role === 'seller'
  return render(
    <MemoryRouter>
      <Component />
    </MemoryRouter>,
  )
}

beforeEach(() => {
  getStats.mockReset().mockResolvedValue(STATS)
  listBuyerRequests.mockReset().mockResolvedValue([
    { status: 'open' },
    { status: 'accepted' },
    { status: 'cancelled' },
  ])
  listOffers.mockReset().mockImplementation((params = {}) => (
    Promise.resolve(params.role === 'buyer'
      ? [{ status: 'pending' }, { status: 'pending' }, { status: 'accepted' }]
      : [
          { status: 'pending' },
          { status: 'pending' },
          { status: 'accepted' },
          { status: 'accepted' },
          { status: 'accepted' },
          { status: 'accepted' },
          { status: 'rejected' },
        ])
  ))
})

describe('role-aware client dashboard', () => {
  it('renders buyer overview, request statuses, and mobile quick actions', async () => {
    renderDashboard(BuyerDashboard, 'buyer')

    await waitFor(() => expect(screen.getByText('Active Demands')).toBeInTheDocument())
    const panel = document.querySelector('.stats-panel')
    const cards = [...panel.querySelectorAll('.kpi-card')]
    expect(cards.map((card) => card.querySelector('.kpi-value').textContent)).toEqual(['2', '5', '2'])
    expect(within(panel).getByText('Pending Offers')).toBeInTheDocument()
    const statuses = panel.querySelector('.db-status-list')
    expect(within(panel).getByText('Request Status')).toBeInTheDocument()
    expect(within(statuses).getByText('Open')).toBeInTheDocument()
    expect(within(statuses).getByText('Accepted')).toBeInTheDocument()

    expect(screen.getByText('Your Demands')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Chat' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Browse Demands' })).not.toBeInTheDocument()
    expect(screen.getByText(/These counts come from your live account/)).toBeInTheDocument()
    expect(screen.queryByText('Financial Summary')).not.toBeInTheDocument()
    expect(screen.queryByText('Monthly Activity')).not.toBeInTheDocument()
  })

  it('includes buyer request statuses from every page', async () => {
    listBuyerRequests
      .mockReset()
      .mockResolvedValueOnce({ results: [{ status: 'open' }], next: '/buyer-requests/?page=2' })
      .mockResolvedValueOnce({ results: [{ status: 'matched' }], next: null })
    renderDashboard(BuyerDashboard, 'buyer')

    await screen.findByText('Matched')
    expect(listBuyerRequests).toHaveBeenNthCalledWith(1, {
      buyer: 'me',
      page: 1,
      page_size: 100,
    })
    expect(listBuyerRequests).toHaveBeenNthCalledWith(2, {
      buyer: 'me',
      page: 2,
      page_size: 100,
    })
  })

  it('renders seller offer statuses and mobile quick actions', async () => {
    renderDashboard(SellerDashboard, 'seller')

    await waitFor(() => expect(screen.getByText('Total Offers')).toBeInTheDocument())
    const panel = document.querySelector('.stats-panel')
    const cards = [...panel.querySelectorAll('.kpi-card')]
    expect(cards.map((card) => card.querySelector('.kpi-value').textContent)).toEqual(['11', '2', '4'])
    expect(within(panel).getByText('Offer Status')).toBeInTheDocument()
    expect(within(panel.querySelector('.db-status-list')).getByText('Rejected')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Chat' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Account' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Browse Demands' })).toBeInTheDocument()
    expect(screen.getByText('Matching Opportunities')).toBeInTheDocument()
    expect(screen.queryByText('My Availability')).not.toBeInTheDocument()
  })

  it('shows a clear failure notice when dashboard data cannot load', async () => {
    getStats.mockRejectedValue(new Error('network down'))
    renderDashboard(BuyerDashboard, 'buyer')

    expect(await screen.findByText(/Couldn't load your stats right now/)).toBeInTheDocument()
    expect(screen.queryByText('Financial Summary')).not.toBeInTheDocument()
  })
})
