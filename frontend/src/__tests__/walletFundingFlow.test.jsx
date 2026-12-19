import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import WalletPage from '../pages/Wallet'
import PaymentSuccessPage from '../pages/Wallet/PaymentSuccessPage'
import DeclinedPage from '../pages/Wallet/DeclinedPage'

const { walletService, refreshUser } = vi.hoisted(() => ({
  walletService: {
    getWallet: vi.fn(),
    transactions: vi.fn(),
    initializeDeposit: vi.fn(),
    verifyDeposit: vi.fn(),
    withdraw: vi.fn(),
  },
  refreshUser: vi.fn(),
}))

vi.mock('../services', () => ({ walletService }))
vi.mock('../context/AppContext', () => ({
  useApp: () => ({ refreshUser }),
}))

function renderWallet(initialEntry = '/wallet') {
  window.history.replaceState({}, '', initialEntry)
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <Routes>
        <Route path="/wallet" element={<WalletPage />} />
        <Route path="/wallet/success" element={<PaymentSuccessPage />} />
        <Route path="/wallet/declined" element={<DeclinedPage />} />
      </Routes>
    </MemoryRouter>
  )
}

const daysAgo = (days) => new Date(Date.now() - days * 86400000).toISOString()

describe('wallet funding flow', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    localStorage.clear()
    walletService.getWallet.mockResolvedValue({ balance: '0.00' })
    walletService.transactions.mockResolvedValue({ results: [], count: 0 })
  })

  it('preserves the pending Paystack reference and retries after returning to the wallet', async () => {
    localStorage.setItem('pending_deposit_ref', 'ref_pending')
    walletService.verifyDeposit
      .mockRejectedValueOnce({ data: { reference: ['Payment is still processing.'] } })
      .mockResolvedValueOnce({
        transaction: { amount: '100.00', reference: 'ref_pending' },
        wallet: { balance: '100.00' },
      })

    renderWallet()

    expect(await screen.findByText('Payment not confirmed')).toBeInTheDocument()
    expect(screen.getByText('ref_pending')).toBeInTheDocument()
    expect(localStorage.getItem('pending_deposit_ref')).toBe('ref_pending')
    fireEvent.click(screen.getByRole('button', { name: /back to wallet/i }))

    expect(await screen.findByText('Payment Successful')).toBeInTheDocument()
    expect(walletService.verifyDeposit).toHaveBeenNthCalledWith(2, { reference: 'ref_pending' })
    expect(localStorage.getItem('pending_deposit_ref')).toBeNull()
  })

  it('does not call an unconfirmed deposit a decline when its reference is missing', async () => {
    renderWallet('/wallet?deposit=failed')

    expect(await screen.findByText('Payment not confirmed')).toBeInTheDocument()
    expect(screen.queryByText('Payment Declined')).not.toBeInTheDocument()
    expect(screen.getByText(/Check your wallet before trying the payment again/)).toBeInTheDocument()
  })

  it('keeps a successful withdrawal successful when history refresh fails', async () => {
    walletService.getWallet.mockResolvedValue({ balance: '100.00' })
    walletService.withdraw.mockResolvedValue({
      wallet: { balance: '90.00' },
      transaction: {
        id: 1,
        type: 'withdrawal',
        amount: '10.00',
        status: 'completed',
        created_at: new Date().toISOString(),
      },
    })

    renderWallet()
    await screen.findByText('Wallet Overview')
    await waitFor(() => expect(walletService.transactions).toHaveBeenCalledTimes(2))
    walletService.transactions.mockRejectedValueOnce(new Error('History unavailable'))

    fireEvent.click(screen.getByRole('button', { name: 'Withdraw' }))
    fireEvent.change(screen.getByPlaceholderText('Enter amount'), { target: { value: '10.00' } })
    fireEvent.change(screen.getByPlaceholderText('e.g. John Doe'), { target: { value: 'Test User' } })
    fireEvent.change(screen.getByPlaceholderText('10-digit account number'), { target: { value: '0123456789' } })
    fireEvent.change(screen.getByRole('combobox'), { target: { value: '058' } })
    fireEvent.click(screen.getByRole('button', { name: 'Withdraw ₦10.00' }))
    fireEvent.click(screen.getByRole('button', { name: 'Confirm ₦10.00' }))

    expect(await screen.findByText('₦10.00 sent to Test User successfully!')).toBeInTheDocument()
    expect(screen.queryByText('Withdrawal failed.')).not.toBeInTheDocument()
    expect(walletService.withdraw).toHaveBeenCalledWith({
      amount: '10.00',
      account_name: 'Test User',
      account_number: '0123456789',
      bank_code: '058',
      idempotency_key: expect.stringMatching(/^wd_/),
    })
  })

  it('shows OTP authorization pending instead of a false withdrawal success', async () => {
    walletService.getWallet.mockResolvedValue({ balance: '100.00' })
    walletService.withdraw.mockResolvedValue({
      wallet: { balance: '90.00' },
      transaction: {
        id: 3,
        type: 'withdrawal',
        amount: '10.00',
        status: 'pending',
        provider_status: 'otp',
        otp_required: true,
        created_at: new Date().toISOString(),
      },
    })

    renderWallet()
    await screen.findByText('Wallet Overview')
    fireEvent.click(screen.getByRole('button', { name: 'Withdraw' }))
    fireEvent.change(screen.getByPlaceholderText('Enter amount'), { target: { value: '10.00' } })
    fireEvent.change(screen.getByPlaceholderText('e.g. John Doe'), { target: { value: 'Test User' } })
    fireEvent.change(screen.getByPlaceholderText('10-digit account number'), { target: { value: '0123456789' } })
    fireEvent.change(screen.getByRole('combobox'), { target: { value: '058' } })
    fireEvent.click(screen.getByRole('button', { name: 'Withdraw ₦10.00' }))
    fireEvent.click(screen.getByRole('button', { name: 'Confirm ₦10.00' }))

    expect(await screen.findByText(
      '₦10.00 is awaiting authorization. An OTP has been sent to the business phone to complete the transaction.'
    )).toBeInTheDocument()
    expect(screen.queryByText('₦10.00 sent to Test User successfully!')).not.toBeInTheDocument()
  })

  it('shows a failed withdrawal reason instead of a success message', async () => {
    walletService.getWallet.mockResolvedValue({ balance: '100.00' })
    walletService.withdraw.mockResolvedValue({
      wallet: { balance: '100.00' },
      transaction: {
        id: 2,
        type: 'withdrawal',
        amount: '10.00',
        status: 'failed',
        failure_reason: 'The account name does not match this bank account.',
        created_at: new Date().toISOString(),
      },
    })

    renderWallet()
    await screen.findByText('Wallet Overview')
    fireEvent.click(screen.getByRole('button', { name: 'Withdraw' }))
    fireEvent.change(screen.getByPlaceholderText('Enter amount'), { target: { value: '10.00' } })
    fireEvent.change(screen.getByPlaceholderText('e.g. John Doe'), { target: { value: 'Test User' } })
    fireEvent.change(screen.getByPlaceholderText('10-digit account number'), { target: { value: '0123456789' } })
    fireEvent.change(screen.getByRole('combobox'), { target: { value: '058' } })
    fireEvent.click(screen.getByRole('button', { name: 'Withdraw ₦10.00' }))
    fireEvent.click(screen.getByRole('button', { name: 'Confirm ₦10.00' }))

    expect(await screen.findByText(
      'The account name does not match this bank account. The reserved funds have been returned to your wallet.'
    )).toBeInTheDocument()
    expect(screen.queryByText('₦10.00 sent to Test User successfully!')).not.toBeInTheDocument()
  })

  it('keeps comma-separated withdrawal amounts intact and rejects them', async () => {
    walletService.getWallet.mockResolvedValue({ balance: '5000.00' })

    renderWallet()
    await screen.findByText('Wallet Overview')
    fireEvent.click(screen.getByRole('button', { name: 'Withdraw' }))

    const amountInput = screen.getByPlaceholderText('Enter amount')
    fireEvent.change(amountInput, { target: { value: '1,000' } })

    expect(amountInput).toHaveValue('1,000')
    expect(screen.getByText(/Do not use commas or currency symbols/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Withdraw ₦1,000' })).toBeDisabled()
    expect(walletService.withdraw).not.toHaveBeenCalled()
  })

  it('rejects withdrawal amounts with more than two decimal places', async () => {
    walletService.getWallet.mockResolvedValue({ balance: '100.00' })

    renderWallet()
    await screen.findByText('Wallet Overview')
    fireEvent.click(screen.getByRole('button', { name: 'Withdraw' }))

    const amountInput = screen.getByPlaceholderText('Enter amount')
    fireEvent.change(amountInput, { target: { value: '10.999' } })

    expect(amountInput).toHaveValue('10.999')
    expect(screen.getByText(/up to two decimal places only/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Withdraw ₦10.999' })).toBeDisabled()
    expect(walletService.withdraw).not.toHaveBeenCalled()
  })

  it('uses the shared modal pattern for withdrawal confirmation', async () => {
    walletService.getWallet.mockResolvedValue({ balance: '100.00' })

    renderWallet()
    await screen.findByText('Wallet Overview')
    fireEvent.click(screen.getByRole('button', { name: 'Withdraw' }))
    fireEvent.change(screen.getByPlaceholderText('Enter amount'), { target: { value: '10.00' } })
    fireEvent.change(screen.getByPlaceholderText('e.g. John Doe'), { target: { value: 'Test User' } })
    fireEvent.change(screen.getByPlaceholderText('10-digit account number'), { target: { value: '0123456789' } })
    fireEvent.change(screen.getByRole('combobox'), { target: { value: '058' } })
    fireEvent.click(screen.getByRole('button', { name: 'Withdraw ₦10.00' }))

    const dialog = await screen.findByRole('dialog', { name: 'Confirm Withdrawal' })
    expect(dialog).toHaveClass('confirm-modal', 'wlt-withdraw-modal')
    expect(dialog.closest('.modal-overlay')).toBeInTheDocument()
    expect(within(dialog).getByText('******6789')).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Confirm ₦10.00' })).toHaveClass('confirm-modal-btn--danger')

    fireEvent.keyDown(document, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })

  it('rejects custom deposit amounts below the minimum or with excess decimals', async () => {
    renderWallet()
    await screen.findByText('Wallet Overview')

    fireEvent.click(screen.getByRole('button', { name: 'Fund' }))
    fireEvent.click(screen.getByRole('button', { name: 'Custom' }))
    const amountInput = screen.getByPlaceholderText('Enter amount (e.g. 75.00)')
    const depositButton = screen.getByRole('button', { name: /^Deposit/ })

    fireEvent.change(amountInput, { target: { value: '0.50' } })
    expect(depositButton).toBeDisabled()

    fireEvent.change(amountInput, { target: { value: '1.2.3' } })
    expect(depositButton).toBeDisabled()
    expect(screen.getByRole('alert')).toHaveTextContent('no more than two decimal places')

    fireEvent.change(amountInput, { target: { value: '-5' } })
    expect(depositButton).toBeDisabled()

    fireEvent.change(amountInput, { target: { value: '1.25' } })
    await waitFor(() => expect(depositButton).toBeEnabled())
  })

  it('calculates the overview from completed activity and reserved withdrawals only', async () => {
    walletService.getWallet.mockResolvedValue({ balance: '150.00' })
    walletService.transactions.mockResolvedValue({
      results: [
        { id: 1, type: 'deposit', amount: '100.00', status: 'completed', created_at: daysAgo(4) },
        { id: 2, type: 'withdrawal', amount: '1000.00', status: 'failed', created_at: daysAgo(3) },
        { id: 3, type: 'deposit', amount: '500.00', status: 'pending', created_at: daysAgo(2) },
        { id: 4, type: 'withdrawal', amount: '50.00', status: 'pending', created_at: daysAgo(1) },
        { id: 5, type: 'reel_fee_debit', amount: '20.00', status: 'completed', created_at: daysAgo(0) },
      ],
      count: 5,
    })

    renderWallet()

    expect(await screen.findByText('+25.0%')).toBeInTheDocument()
    expect(screen.getByText('-₦20.00')).toBeInTheDocument()
    const chart = screen.getByRole('img', { name: 'Wallet balance trend' })
    const line = chart.querySelector('path:last-of-type')
    expect(line?.getAttribute('d')?.match(/[ML]/g)).toHaveLength(4)
  })

  it('shows an intentional empty state when the period has no wallet activity', async () => {
    walletService.getWallet.mockResolvedValue({ balance: '100.00' })
    walletService.transactions.mockResolvedValue({
      results: [
        { id: 1, type: 'withdrawal', amount: '40.00', status: 'failed', created_at: daysAgo(1) },
      ],
      count: 1,
    })

    renderWallet()

    expect(await screen.findByText('No wallet activity in this period')).toBeInTheDocument()
    expect(document.querySelector('.wlt-chart-svg')).not.toBeInTheDocument()
    expect(screen.getByTitle('No wallet activity in this period')).toHaveTextContent('—')
  })

  it('renders a single completed transaction as a two-point balance trend', async () => {
    walletService.getWallet.mockResolvedValue({ balance: '100.00' })
    walletService.transactions.mockResolvedValue({
      results: [
        { id: 1, type: 'deposit', amount: '100.00', status: 'completed', created_at: daysAgo(0) },
      ],
      count: 1,
    })

    renderWallet()

    const chart = await screen.findByRole('img', { name: 'Wallet balance trend' })
    const line = chart.querySelector('path:last-of-type')
    expect(line?.getAttribute('d')?.match(/[ML]/g)).toHaveLength(2)
  })
})
