// My Offers — owner offer card contact-access gate.
//
// The backend charges the ₦500 / 3-day seller contact fee when a conversation
// is created. The Chat action must check access first and only charge after an
// explicit confirmation, instead of navigating straight to /messages.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import userEvent from '@testing-library/user-event'

const getContactAccess = vi.hoisted(() => vi.fn())
const payContactFee = vi.hoisted(() => vi.fn())
const refreshUser = vi.hoisted(() => vi.fn())

vi.mock('../services', () => ({
  walletService: { getContactAccess, payContactFee },
}))

vi.mock('../context/AppContext', () => ({
  useApp: () => ({ user: { email: 'seller@example.com' }, refreshUser }),
}))

import OwnerOfferCard from '../pages/Offers/OwnerOfferCard'

const OFFER = {
  id: 9,
  buyer_request: 42,
  buyer_request_title: 'Ergonomic mesh office chair',
  offered_price: '450000.00',
  delivery_days: 5,
  status: 'pending',
  message: 'I can supply this.',
  created_at: new Date().toISOString(),
  seller_profile: {
    id: 3,
    business_name: 'TechSupplyCo',
    overall_rating: 4.7,
    total_reviews: 12,
    verification_status: 'verified',
  },
}

function MessagesStub() {
  const location = useLocation()
  return <div>Messages for request {location.state?.buyerRequestId}</div>
}

function renderCard() {
  return render(
    <MemoryRouter initialEntries={['/offers']}>
      <Routes>
        <Route path="/offers" element={<OwnerOfferCard offer={OFFER} />} />
        <Route path="/messages" element={<MessagesStub />} />
        <Route path="/wallet" element={<div>Wallet page</div>} />
      </Routes>
    </MemoryRouter>,
  )
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('OwnerOfferCard contact-access gate', () => {
  it('opens messages without charging when access is already active', async () => {
    getContactAccess.mockResolvedValue({ has_access: true })

    renderCard()
    await userEvent.click(screen.getByRole('button', { name: /Chat/ }))

    expect(await screen.findByText('Messages for request 42')).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(payContactFee).not.toHaveBeenCalled()
  })

  it('asks for confirmation before charging when access has expired', async () => {
    getContactAccess.mockResolvedValue({
      has_access: false, fee: '500', duration_days: 3,
    })

    renderCard()
    await userEvent.click(screen.getByRole('button', { name: /Chat/ }))

    const dialog = await screen.findByRole('dialog', { name: 'Unlock Contact Access' })
    expect(dialog).toHaveTextContent('₦500')
    expect(dialog).toHaveTextContent('3 days')
    expect(payContactFee).not.toHaveBeenCalled()
    expect(screen.queryByText('Messages for request 42')).toBeNull()
  })

  it('charges on confirmation and then opens messages', async () => {
    getContactAccess
      .mockResolvedValueOnce({ has_access: false, fee: '500', duration_days: 3 })
      .mockResolvedValue({ has_access: true, fee: '500', duration_days: 3 })
    payContactFee.mockResolvedValue({ has_access: true })

    renderCard()
    await userEvent.click(screen.getByRole('button', { name: /Chat/ }))
    await userEvent.click(await screen.findByRole('button', { name: 'Pay ₦500' }))

    expect(await screen.findByText('Messages for request 42')).toBeInTheDocument()
    expect(payContactFee).toHaveBeenCalledTimes(1)
    expect(refreshUser).toHaveBeenCalled()
  })

  it('offers to fund the wallet when the balance is too low', async () => {
    getContactAccess.mockResolvedValue({ has_access: false, fee: '500', duration_days: 3 })
    payContactFee.mockRejectedValue({
      data: { has_access: false, fee: '500', balance: '200', error: 'Insufficient balance.' },
    })

    renderCard()
    await userEvent.click(screen.getByRole('button', { name: /Chat/ }))
    await userEvent.click(await screen.findByRole('button', { name: 'Pay ₦500' }))

    const dialog = await screen.findByRole('dialog', { name: 'Wallet Balance Too Low' })
    expect(within(dialog).getByRole('button', { name: 'Fund Wallet' })).toBeInTheDocument()
    expect(screen.queryByText('Messages for request 42')).toBeNull()
  })
})
