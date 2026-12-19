import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

const { getWallet, transactions } = vi.hoisted(() => ({
  getWallet: vi.fn(),
  transactions: vi.fn(),
}))

vi.mock('../services', () => ({
  walletService: { getWallet, transactions },
}))

vi.mock('../context/AppContext', () => ({
  useApp: () => ({ refreshUser: vi.fn() }),
}))

import WalletPage from '../pages/Wallet'

const daysAgo = (n) => new Date(Date.now() - n * 86400000).toISOString()

const CHART_TX = [
  { id: 1, type: 'deposit', amount: '100.00', status: 'completed', created_at: daysAgo(60) },
  { id: 2, type: 'deposit', amount: '50.00', status: 'completed', created_at: daysAgo(10) },
  { id: 3, type: 'withdrawal', amount: '25.00', status: 'completed', created_at: daysAgo(2) },
]

const PAGE_TX = CHART_TX.slice(1)

beforeEach(() => {
  getWallet.mockResolvedValue({ balance: '100.00' })
  transactions.mockImplementation((params = {}) => (
    Promise.resolve(
      params.page_size === 500
        ? { count: CHART_TX.length, next: null, results: CHART_TX }
        : { count: PAGE_TX.length, results: PAGE_TX },
    )
  ))
})

const renderPage = () => render(<MemoryRouter><WalletPage /></MemoryRouter>)

describe('Wallet page transaction direction', () => {
  it('renders withdrawals as debits and deposits as credits', async () => {
    renderPage()

    expect(await screen.findByText('-₦25.00')).toHaveClass('wlt-tx-amount--negative')
    expect(screen.getByText('+₦50.00')).toHaveClass('wlt-tx-amount--positive')
  })

  it('requests enough transactions for the chart', async () => {
    renderPage()

    await screen.findByText('-₦25.00')
    expect(transactions).toHaveBeenCalledWith({ page: 1, page_size: 500 })
  })
})

describe('Wallet overview period chips', () => {
  it('computes the change for the selected period and filters the chart', async () => {
    renderPage()

    // 1M: +50 -25 = +25 on a starting balance of 75 → +33.3%
    expect(await screen.findByText('+33.3%')).toBeInTheDocument()
    const oneMonth = screen.getByRole('button', { name: '1M' })
    expect(oneMonth).toHaveAttribute('aria-pressed', 'true')

    fireEvent.click(screen.getByRole('button', { name: 'ALL' }))

    // ALL includes the 100.00 deposit, so the implied starting balance is
    // negative and no honest percentage can be shown.
    expect(await screen.findByText('—')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'ALL' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: '1M' })).toHaveAttribute('aria-pressed', 'false')
  })

  it('loads later transaction pages before rebuilding the all-time starting balance', async () => {
    const firstPage = Array.from({ length: 500 }, (_, index) => ({
      id: index + 1,
      type: 'deposit',
      amount: '1.00',
      status: 'failed',
      created_at: daysAgo(index + 1),
    }))
    const olderDeposit = {
      id: 501,
      type: 'deposit',
      amount: '50.00',
      status: 'completed',
      created_at: daysAgo(1000),
    }

    transactions.mockImplementation((params = {}) => {
      if (params.page_size === 500) {
        return Promise.resolve(params.page === 1
          ? { count: 501, next: '?page=2', results: firstPage }
          : { count: 501, next: null, results: [olderDeposit] })
      }
      return Promise.resolve({ count: PAGE_TX.length, results: PAGE_TX })
    })

    renderPage()
    await waitFor(() => expect(transactions).toHaveBeenCalledWith({ page: 2, page_size: 500 }))
    fireEvent.click(screen.getByRole('button', { name: 'ALL' }))

    expect(await screen.findByText('+100.0%')).toBeInTheDocument()
  })
})
