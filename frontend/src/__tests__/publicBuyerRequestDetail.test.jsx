import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'

const getById = vi.hoisted(() => vi.fn())
const listForRequest = vi.hoisted(() => vi.fn())
const setPanelContent = vi.hoisted(() => vi.fn())

vi.mock('../services', () => ({
  buyerRequestService: {
    getById,
    update: vi.fn(),
    delete: vi.fn(),
    uploadImage: vi.fn(),
    deleteImage: vi.fn(),
    markOffersViewed: vi.fn(),
    returnToMarketplace: vi.fn(),
  },
  offersService: {
    listForRequest,
    accept: vi.fn(),
    reject: vi.fn(),
    report: vi.fn(),
  },
  categoryService: { list: vi.fn().mockResolvedValue([]) },
  walletService: {
    getContactAccess: vi.fn(),
    payContactFee: vi.fn(),
  },
  trustService: { getUserScore: vi.fn() },
}))

vi.mock('../context/AppContext', () => ({
  useApp: () => ({
    isAuthenticated: false,
    initializing: false,
    isBuyer: false,
    user: null,
    refreshUser: vi.fn(),
  }),
}))

vi.mock('../context/RightPanelContext', () => ({
  useRightPanel: () => ({ setPanelContent, open: false }),
}))

import BuyerRequestDetail from '../pages/BuyerRequests/BuyerRequestDetail'

const DEMAND = {
  id: 42,
  buyer_id: 9,
  buyer_name: 'Ada Buyer',
  title: 'Public office chairs',
  description: 'Twelve ergonomic chairs for a new office.',
  budget: '450000.00',
  quantity: 12,
  category_name: 'Office Furniture',
  location: 'Lagos, NG',
  urgency: 'medium',
  status: 'open',
  is_public: true,
  moderation_status: 'approved',
  marketplace_round: 1,
  seller_slots_remaining: 5,
  has_accepted_offer: false,
  images: [],
  created_at: '2026-11-28T10:00:00.000Z',
}

function LocationProbe() {
  const location = useLocation()
  return (
    <div data-testid="location">
      {location.pathname}{location.search}|{location.state?.from ?? ''}
    </div>
  )
}

function renderPage() {
  return render(
    <MemoryRouter initialEntries={['/buyer-requests/42']}>
      <Routes>
        <Route path="/buyer-requests/:id" element={<BuyerRequestDetail />} />
        <Route path="/login" element={<LocationProbe />} />
        <Route path="/" element={<LocationProbe />} />
      </Routes>
    </MemoryRouter>,
  )
}

describe('BuyerRequestDetail — public guest view', () => {
  beforeEach(() => {
    getById.mockReset().mockResolvedValue(DEMAND)
    listForRequest.mockReset().mockResolvedValue([])
    setPanelContent.mockReset()
  })

  it('shows public demand information without loading offers or private controls', async () => {
    renderPage()

    expect(await screen.findByText('Public office chairs')).toBeInTheDocument()
    expect(screen.getByText('Ada Buyer')).toBeInTheDocument()
    expect(screen.getByText(/Location: Lagos, NG/)).toBeInTheDocument()
    expect(listForRequest).not.toHaveBeenCalled()
    expect(screen.queryByRole('button', { name: /delete/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^edit$/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /submit offer/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^pay/i })).not.toBeInTheDocument()
    expect(setPanelContent.mock.calls.every(([content]) => content === null)).toBe(true)
  })

  it('preserves the selected demand when a guest signs in to offer', async () => {
    renderPage()
    await userEvent.click(await screen.findByRole('button', { name: 'Sign in to Offer' }))

    expect(screen.getByTestId('location'))
      .toHaveTextContent('/login|/offers/create?buyer_request=42')
  })

  it('returns guests to All Demands', async () => {
    renderPage()
    await userEvent.click(await screen.findByRole('button', { name: 'Back to all demands' }))

    expect(screen.getByTestId('location')).toHaveTextContent('/|')
  })

  it('keeps API-hidden demands inaccessible', async () => {
    getById.mockRejectedValue({ data: { detail: 'Not found.' } })
    renderPage()

    expect(await screen.findByText('Not found.')).toBeInTheDocument()
    expect(screen.queryByText('Public office chairs')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Sign in to Offer' })).not.toBeInTheDocument()
    expect(listForRequest).not.toHaveBeenCalled()
  })
})
