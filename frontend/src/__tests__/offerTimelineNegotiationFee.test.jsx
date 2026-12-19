// Buyer dashboard offer card: prices render from `offered_price` (the old
// `price` read produced ₦NaN) and negotiating is gated by the ₦500 / 3-day
// buyer contact-access fee.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'

const listForRequest = vi.hoisted(() => vi.fn())
const getStatus = vi.hoisted(() => vi.fn())
const listConversations = vi.hoisted(() => vi.fn())
const createConversation = vi.hoisted(() => vi.fn())
const getMessages = vi.hoisted(() => vi.fn())
const getBuyerContactAccess = vi.hoisted(() => vi.fn())
const payBuyerContactFee = vi.hoisted(() => vi.fn())

vi.mock('../services/offersService', () => ({
  offersService: { listForRequest, accept: vi.fn(), reject: vi.fn() },
}))
vi.mock('../services/adminMatchingService', () => ({
  matchingService: { getStatus },
  adminMatchingService: {},
}))
vi.mock('../services/messageService', () => ({
  messageService: { listConversations, createConversation, getMessages, sendMessage: vi.fn() },
}))
vi.mock('../services', () => ({
  walletService: { getBuyerContactAccess, payBuyerContactFee },
}))
vi.mock('../context/AppContext', () => ({
  useApp: () => ({
    user: { id: 2, email: 'buyer@example.com', is_buyer: true, is_seller: false },
    refreshUser: vi.fn(),
  }),
}))

import OfferTimeline from '../pages/Dashboard/components/OfferTimeline'

const DEMAND = { id: 1, title: 'Toyota Camry Needed' }

function offer(overrides = {}) {
  return {
    id: 11,
    offered_price: '900000.00',
    message: 'I have it here red color',
    delivery_days: 1,
    status: 'pending',
    seller: 'Seller One',
    seller_profile: { id: 9, business_name: 'S' },
    ...overrides,
  }
}

function renderTimeline(rows = [offer()]) {
  listForRequest.mockResolvedValue({ results: rows })
  return render(
    <MemoryRouter>
      <OfferTimeline demand={DEMAND} />
    </MemoryRouter>,
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  getStatus.mockResolvedValue({ history: [] })
  listConversations.mockResolvedValue({ results: [] })
  createConversation.mockResolvedValue({ id: 5 })
  getMessages.mockResolvedValue({ results: [] })
  getBuyerContactAccess.mockResolvedValue({ has_access: false, fee: '500', duration_days: 3 })
  payBuyerContactFee.mockResolvedValue({ has_access: true })
})

describe('OfferTimeline price rendering', () => {
  it('renders the offered price instead of ₦NaN', async () => {
    renderTimeline()

    const price = await screen.findByText(/₦900,000/)
    expect(price).toBeInTheDocument()
    expect(price.textContent).not.toContain('NaN')
  })

  it('shows a dash when the API returns no price', async () => {
    renderTimeline([offer({ offered_price: null })])

    await screen.findByText('I have it here red color')
    expect(document.querySelector('.ot-price').textContent).toContain('—')
    expect(document.body.textContent).not.toContain('NaN')
  })
})

describe('OfferTimeline negotiation fee gate', () => {
  it('asks for the ₦500 fee before opening the negotiation', async () => {
    getBuyerContactAccess
      .mockResolvedValueOnce({ has_access: false, fee: '500', duration_days: 3 })
      .mockResolvedValue({ has_access: true, fee: '500', duration_days: 3 })
    renderTimeline()
    await screen.findByText('I have it here red color')

    await userEvent.click(screen.getByRole('button', { name: /negotiate/i }))

    expect(await screen.findByText('Unlock Seller Contact')).toBeInTheDocument()
    expect(screen.getAllByText(/₦500/).length).toBeGreaterThan(0)
    expect(createConversation).not.toHaveBeenCalled()

    await userEvent.click(screen.getByRole('button', { name: 'Pay ₦500' }))

    await waitFor(() => {
      expect(createConversation).toHaveBeenCalledWith({
        buyer_request: 1,
        offer_id: 11,
      })
    })
    expect(payBuyerContactFee).toHaveBeenCalled()
  })

  it('opens the negotiation directly when access is already active', async () => {
    getBuyerContactAccess.mockResolvedValue({ has_access: true })
    renderTimeline()
    await screen.findByText('I have it here red color')

    await userEvent.click(screen.getByRole('button', { name: /negotiate/i }))

    await waitFor(() => {
      expect(createConversation).toHaveBeenCalledWith({
        buyer_request: 1,
        offer_id: 11,
      })
    })
    expect(screen.queryByText('Unlock Seller Contact')).toBeNull()
  })
})
