// Regression: a freshly posted demand is created as `pending_review` and is not
// visible on the public feed until an admin approves it. The owner's detail
// page must say so, otherwise the demand looks like it vanished.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom'

const getById = vi.hoisted(() => vi.fn())
const listForRequest = vi.hoisted(() => vi.fn())
const accept = vi.hoisted(() => vi.fn())
const getContactAccess = vi.hoisted(() => vi.fn())
const panelContent = vi.hoisted(() => ({ current: null }))
const appState = vi.hoisted(() => ({ value: null }))

vi.mock('../services', () => ({
  buyerRequestService: {
    getById,
    update: vi.fn(),
    delete: vi.fn(),
    uploadImage: vi.fn(),
    deleteImage: vi.fn(),
    markOffersViewed: vi.fn().mockResolvedValue({}),
    returnToMarketplace: vi.fn(),
  },
  offersService: {
    listForRequest,
    accept,
    reject: vi.fn(),
  },
  categoryService: { list: vi.fn().mockResolvedValue([]) },
  walletService: {
    getContactAccess,
    payContactFee: vi.fn(),
  },
  trustService: { getUserScore: vi.fn().mockResolvedValue({ score: 0 }) },
}))

vi.mock('../context/AppContext', () => ({
  useApp: () => appState.value,
}))

vi.mock('../context/RightPanelContext', () => ({
  useRightPanel: () => ({
    setPanelContent: (content) => { panelContent.current = content },
    open: false,
  }),
}))

import BuyerRequestDetail from '../pages/BuyerRequests/BuyerRequestDetail'

function LocationProbe() {
  const location = useLocation()
  return <div data-testid="location">{location.pathname}|{location.state?.buyerRequestId ?? ''}</div>
}

const DEMAND = {
  id: 70,
  buyer: 'buyer@test.com',
  buyer_id: 1,
  title: 'Pending demand',
  description: 'Waiting for moderation',
  budget: '100.00',
  quantity: 1,
  category_name: 'Electronics',
  location: 'Lagos',
  urgency: 'medium',
  status: 'open',
  is_public: true,
  marketplace_round: 2,
  seller_slots_remaining: 3,
  has_accepted_offer: false,
  moderation_status: 'pending_review',
  images: [],
  created_at: '2026-11-12T14:35:54.000Z',
}

function renderPage() {
  return render(
    <MemoryRouter initialEntries={['/buyer-requests/70']}>
      <Routes>
        <Route path="/buyer-requests/:id" element={<BuyerRequestDetail />} />
        <Route path="/chat" element={<LocationProbe />} />
      </Routes>
    </MemoryRouter>,
  )
}

describe('BuyerRequestDetail — moderation notice', () => {
  beforeEach(() => {
    getById.mockReset().mockResolvedValue(DEMAND)
    listForRequest.mockReset().mockResolvedValue([])
    accept.mockReset().mockResolvedValue({ id: 101, status: 'accepted' })
    getContactAccess.mockReset().mockResolvedValue({ has_access: true })
    panelContent.current = null
    appState.value = {
      isAuthenticated: true,
      initializing: false,
      isBuyer: true,
      isSeller: false,
      user: { id: 1, email: 'buyer@test.com' },
      refreshUser: vi.fn(),
    }
  })

  it('tells the owner that a pending-review demand is not public yet', async () => {
    renderPage()
    expect(
      await screen.findByText(/pending review.*will appear to sellers once an admin approves it/i),
    ).toBeInTheDocument()
  })

  it('shows no notice once the demand is approved', async () => {
    getById.mockResolvedValue({ ...DEMAND, moderation_status: 'approved' })
    renderPage()
    await screen.findByText('Pending demand')
    expect(screen.queryByText(/pending review/i)).not.toBeInTheDocument()
  })

  it('lets a signed-in seller message the buyer from the demand detail', async () => {
    appState.value = {
      isAuthenticated: true,
      initializing: false,
      isBuyer: false,
      isSeller: true,
      user: { id: 11, email: 'seller@test.com', is_buyer: false, is_seller: true },
      refreshUser: vi.fn(),
    }

    renderPage()
    await userEvent.click(await screen.findByRole('button', { name: 'Message Buyer' }))

    expect(getContactAccess).toHaveBeenCalledTimes(1)
    await waitFor(() => {
      expect(screen.getByTestId('location')).toHaveTextContent('/chat|70')
    })
  })

  it('shows the API marketplace round, capacity and return rule', async () => {
    renderPage()
    expect(
      await screen.findByText(/Marketplace round 2: 3 of 5 seller slots remaining/i),
    ).toBeInTheDocument()
    expect(
      screen.getByText(/five different sellers are rejected and no offer has been accepted/i),
    ).toBeInTheDocument()
  })

  it('keeps pending offers visible and actionable after another offer is accepted', async () => {
    getById.mockResolvedValue({
      ...DEMAND,
      status: 'accepted',
      seller_slots_remaining: 0,
      has_accepted_offer: true,
    })
    listForRequest.mockResolvedValue([
      { ...OFFERS[0], status: 'accepted' },
      OFFERS[1],
    ])
    renderPage()
    await screen.findByText('Pending demand')
    await waitFor(() => expect(panelContent.current).not.toBeNull())

    const panel = render(panelContent.current)
    expect(within(panel.container).getByText('Seller Two')).toBeInTheDocument()
    expect(within(panel.container).getByRole('button', { name: 'Accept' })).toBeEnabled()
  })

  it('accepting one offer leaves the other pending offer available', async () => {
    listForRequest.mockResolvedValue(OFFERS)
    renderPage()
    await screen.findByText('Pending demand')
    await waitFor(() => expect(panelContent.current).not.toBeNull())

    let lastPanel = panelContent.current
    const panel = render(lastPanel)
    await userEvent.click(within(panel.container).getAllByRole('button', { name: 'Accept' })[0])
    const dialog = await screen.findByRole('dialog', { name: 'Accept Offer' })
    expect(within(dialog).getByText(/Other pending offers will remain open/i)).toBeInTheDocument()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Accept' }))

    await waitFor(() => expect(accept).toHaveBeenCalledWith(101))
    await waitFor(() => {
      if (panelContent.current !== lastPanel) {
        panel.rerender(panelContent.current)
        lastPanel = panelContent.current
      }
      expect(within(panel.container).queryByText('Accepting…')).not.toBeInTheDocument()
      expect(within(panel.container).getAllByRole('button', { name: 'Accept' })).toHaveLength(1)
    })
    expect(within(panel.container).getByText('Seller Two')).toBeInTheDocument()
  })

  it('disables seller submission after three total attempts', async () => {
    appState.value = {
      isAuthenticated: true,
      initializing: false,
      isBuyer: false,
      user: { id: 11, email: 'seller@test.com', is_seller: true },
      refreshUser: vi.fn(),
    }
    listForRequest.mockResolvedValue([
      { ...OFFERS[0], status: 'rejected' },
      { ...OFFERS[0], id: 102, status: 'withdrawn' },
      { ...OFFERS[0], id: 103, status: 'accepted' },
    ])
    renderPage()
    await screen.findByText('Pending demand')
    await waitFor(() => expect(panelContent.current).not.toBeNull())

    const panel = render(panelContent.current)
    expect(within(panel.container).getByRole('button', { name: 'Offer Unavailable' })).toBeDisabled()
    expect(within(panel.container).getByText(/Your offers on this demand: 3\/3/i)).toBeInTheDocument()
  })
})

const OFFERS = [
  {
    id: 101,
    seller: 'Seller One',
    seller_profile: { id: 11, business_name: 'Seller One' },
    offered_price: '450.00',
    delivery_days: 3,
    status: 'pending',
  },
  {
    id: 102,
    seller: 'Seller Two',
    seller_profile: { id: 12, business_name: 'Seller Two' },
    offered_price: '500.00',
    delivery_days: 5,
    status: 'pending',
  },
]
