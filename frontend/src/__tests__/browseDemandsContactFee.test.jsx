// Browse Demands — seller contact-access fee gate.
//
// The ₦500 / 3-day fee is enforced server-side when a conversation is created.
// These tests make sure the Browse Demands Message button checks access first
// and charges only after an explicit confirmation, matching All Demands.
import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import userEvent from '@testing-library/user-event'

const listDemands = vi.hoisted(() => vi.fn())
const listCategories = vi.hoisted(() => vi.fn())
const getMyTrustScore = vi.hoisted(() => vi.fn())
const getContactAccess = vi.hoisted(() => vi.fn())
const payContactFee = vi.hoisted(() => vi.fn())
const refreshUser = vi.hoisted(() => vi.fn())

vi.mock('../services', () => ({
  buyerRequestService: { list: listDemands },
  categoryService: { list: listCategories },
  walletService: { getContactAccess, payContactFee },
  discoveryService: { trackEvents: vi.fn().mockResolvedValue({ recorded: 1 }) },
}))

vi.mock('../services/adminMatchingService', () => ({
  matchingService: { getMyTrustScore },
}))

vi.mock('../context/AppContext', () => ({
  useApp: () => ({
    user: { email: 'seller@example.com' },
    isAuthenticated: true,
    isSeller: true,
    refreshUser,
  }),
}))

import BrowseDemands from '../pages/BrowseDemands'
import DemandDetailPreview from '../pages/BrowseDemands/DemandDetailPreview'
import { RightPanelProvider } from '../context/RightPanelContext'

const DEMAND = {
  id: 7,
  title: 'Ergonomic mesh office chair',
  description: 'Need 12 mesh-back chairs with lumbar support.',
  budget: '450000.00',
  quantity: 12,
  unit_of_measurement: 'units',
  location: 'Lagos, NG',
  category_name: 'Office Furniture',
  urgency: 'high',
  status: 'open',
  buyer: 'ada@example.com',
  buyer_name: 'Ada Buyer',
  buyer_avatar: '',
  offer_count: 4,
  created_at: new Date(Date.now() - 3600000).toISOString(),
  images: [],
}

function renderPage() {
  return render(
    <MemoryRouter initialEntries={['/browse']}>
      <RightPanelProvider>
        <Routes>
          <Route path="/browse" element={<BrowseDemands />} />
          <Route path="/messages" element={<div>Messages page</div>} />
          <Route path="/wallet" element={<div>Wallet page</div>} />
        </Routes>
      </RightPanelProvider>
    </MemoryRouter>,
  )
}

beforeAll(() => {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: vi.fn().mockImplementation((query) => ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  })

  class Observer {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  window.IntersectionObserver = Observer
  window.ResizeObserver = Observer
  globalThis.IntersectionObserver = Observer
  globalThis.ResizeObserver = Observer
})

beforeEach(() => {
  vi.clearAllMocks()
  listDemands.mockResolvedValue({ results: [DEMAND], count: 1 })
  listCategories.mockResolvedValue({ results: [] })
  getMyTrustScore.mockResolvedValue({ trust_score: 72 })
})

describe('BrowseDemands contact-access gate', () => {
  it('loads category filters from the taxonomy and filters by category ID', async () => {
    listCategories.mockResolvedValue({
      results: [
        { id: 20, name: 'Jobs', slug: 'jobs', parent: null },
        { id: 21, name: 'Full-Time Jobs', slug: 'jobs-full-time-jobs', parent: 20 },
      ],
    })

    renderPage()
    await userEvent.click(screen.getByRole('button', { name: /Filters/ }))
    await screen.findByRole('option', { name: 'Jobs / Full-Time Jobs' })
    await userEvent.selectOptions(screen.getByLabelText('Category'), '20')

    await waitFor(() => expect(listDemands).toHaveBeenLastCalledWith(
      expect.objectContaining({ category: '20' }),
    ))
  })

  it('goes straight to messages when the seller already has access', async () => {
    getContactAccess.mockResolvedValue({ has_access: true })

    renderPage()
    await userEvent.click(await screen.findByTitle('Message buyer'))

    expect(await screen.findByText('Messages page')).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(payContactFee).not.toHaveBeenCalled()
  })

  it('shows the ₦500 / 3-day confirmation without charging first', async () => {
    getContactAccess.mockResolvedValue({
      has_access: false, fee: '500', duration_days: 3, balance: '2000',
    })

    renderPage()
    await userEvent.click(await screen.findByTitle('Message buyer'))

    const dialog = await screen.findByRole('dialog', { name: 'Unlock Contact Access' })
    expect(dialog).toHaveTextContent('₦500')
    expect(dialog).toHaveTextContent('3 days')
    expect(payContactFee).not.toHaveBeenCalled()
    expect(screen.queryByText('Messages page')).toBeNull()
  })

  it('pays the fee on confirmation and then opens messages', async () => {
    getContactAccess
      .mockResolvedValueOnce({ has_access: false, fee: '500', duration_days: 3 })
      .mockResolvedValue({ has_access: true, fee: '500', duration_days: 3 })
    payContactFee.mockResolvedValue({ has_access: true })

    renderPage()
    await userEvent.click(await screen.findByTitle('Message buyer'))
    await userEvent.click(await screen.findByRole('button', { name: 'Pay ₦500' }))

    expect(await screen.findByText('Messages page')).toBeInTheDocument()
    expect(payContactFee).toHaveBeenCalledTimes(1)
    expect(refreshUser).toHaveBeenCalled()
  })

  it('offers to fund the wallet when the balance is too low', async () => {
    getContactAccess.mockResolvedValue({ has_access: false, fee: '500', duration_days: 3 })
    payContactFee.mockRejectedValue({
      data: { has_access: false, fee: '500', balance: '200', error: 'Insufficient balance.' },
    })

    renderPage()
    await userEvent.click(await screen.findByTitle('Message buyer'))
    await userEvent.click(await screen.findByRole('button', { name: 'Pay ₦500' }))

    const dialog = await screen.findByRole('dialog', { name: 'Wallet Balance Too Low' })
    expect(within(dialog).getByRole('button', { name: 'Fund Wallet' })).toBeInTheDocument()
  })

  it('explains when the seller has no wallet', async () => {
    getContactAccess.mockResolvedValue({ has_access: false, fee: '500', duration_days: 3 })
    payContactFee.mockRejectedValue({
      data: { has_access: false, fee: '500', error: 'No wallet found.' },
    })

    renderPage()
    await userEvent.click(await screen.findByTitle('Message buyer'))
    await userEvent.click(await screen.findByRole('button', { name: 'Pay ₦500' }))

    await screen.findByRole('dialog', { name: 'No Wallet Connected' })
  })

  it('hands the detail-panel Message action to the page gate', async () => {
    const onMessage = vi.fn()

    render(
      <MemoryRouter>
        <DemandDetailPreview demand={DEMAND} onMessage={onMessage} />
      </MemoryRouter>,
    )

    await userEvent.click(screen.getByRole('button', { name: /Message/ }))
    expect(onMessage).toHaveBeenCalledWith(DEMAND)
  })
})
