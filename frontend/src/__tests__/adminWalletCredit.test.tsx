import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import ActionModal from '../pages/AdminWallets/ActionModal'
import WalletDetail from '../pages/AdminWallets/WalletDetail'
import { adminService } from '../services/adminService'

vi.mock('../services/adminService', () => ({
  adminService: {
    walletDetail: vi.fn(),
    walletAction: vi.fn(),
    withdrawalFinalizeOtp: vi.fn(),
    withdrawalResendOtp: vi.fn(),
  },
}))

describe('admin wallet credit', () => {
  it('previews the platform debit, one-percent fee, and net recipient credit', () => {
    render(
      <ActionModal
        action="credit"
        label="Credit Wallet"
        currentBalance="100.00"
        isDanger={false}
        requiresAmount
        creditFeePercent="1.00"
        onSubmit={vi.fn()}
        onClose={vi.fn()}
      />,
    )

    fireEvent.change(screen.getByPlaceholderText('0.00'), {
      target: { value: '1000.00' },
    })

    expect(screen.getByText(/Fee \(1\.00%\):/).parentElement).toHaveTextContent('₦10.00')
    expect(screen.getByText(/Recipient receives:/).parentElement).toHaveTextContent('₦990.00')
    expect(screen.getByText(/Platform wallet debit:/).parentElement).toHaveTextContent('₦1,000.00')
    expect(screen.getByText(/Recipient resulting balance:/).parentElement).toHaveTextContent('₦1,090.00')
  })

  it('reuses the idempotency key on retry and changes it when the payload changes', async () => {
    const onSubmit = vi.fn()
      .mockRejectedValueOnce(new Error('Network error'))
      .mockRejectedValueOnce(new Error('Network error'))
      .mockResolvedValueOnce(undefined)

    render(
      <ActionModal
        action="credit"
        label="Credit Wallet"
        currentBalance="100.00"
        isDanger={false}
        requiresAmount
        creditFeePercent="1.00"
        onSubmit={onSubmit}
        onClose={vi.fn()}
      />,
    )

    fireEvent.change(screen.getByPlaceholderText('0.00'), { target: { value: '25.00' } })
    fireEvent.change(screen.getByPlaceholderText('Explain why this action is being taken...'), {
      target: { value: 'Approved manual adjustment' },
    })

    fireEvent.click(screen.getByRole('button', { name: 'Confirm Credit Wallet' }))
    await screen.findByText('Network error')
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Credit Wallet' }))
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(2))
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Confirm Credit Wallet' })).not.toBeDisabled()
    })

    const firstKey = onSubmit.mock.calls[0][2]
    expect(firstKey).toBeTruthy()
    expect(onSubmit.mock.calls[1][2]).toBe(firstKey)

    fireEvent.change(screen.getByPlaceholderText('0.00'), { target: { value: '30.00' } })
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Credit Wallet' }))
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(3))
    expect(onSubmit.mock.calls[2][2]).not.toBe(firstKey)
  })
})

const otpWallet = {
  id: 7,
  user: 3,
  user_email: 'buyer@example.com',
  user_full_name: 'Test Buyer',
  user_avatar: null,
  user_joined: '2026-01-01T00:00:00Z',
  user_is_buyer: true,
  user_is_seller: false,
  balance: '500.00',
  status: 'active',
  admin_credit_fee_percent: '1.00',
  locked_at: null,
  frozen_at: null,
  withdrawals_suspended_at: null,
  recent_transactions: [{
    id: 42,
    type: 'withdrawal',
    amount: '100.00',
    fee: '10.00',
    status: 'pending',
    provider_status: 'otp',
    otp_required: true,
    created_at: '2026-11-27T10:00:00Z',
  }],
  transactions_count: 1,
  audit_logs: [],
  audit_logs_count: 0,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-11-27T10:00:00Z',
}

function renderWalletDetail() {
  render(
    <MemoryRouter initialEntries={['/admin/wallets/7']}>
      <Routes>
        <Route path="/admin/wallets/:id" element={<WalletDetail />} />
      </Routes>
    </MemoryRouter>,
  )
}

describe('admin wallet OTP authorization', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(adminService.walletDetail).mockResolvedValue(otpWallet as any)
    vi.mocked(adminService.withdrawalFinalizeOtp).mockResolvedValue({
      wallet: {
        ...otpWallet,
        recent_transactions: [{
          ...otpWallet.recent_transactions[0],
          status: 'completed',
          provider_status: 'success',
          otp_required: false,
        }],
      },
      message: 'Withdrawal authorized.',
    } as any)
  })

  it('explains the business-phone OTP and finalizes only that withdrawal', async () => {
    renderWalletDetail()

    fireEvent.click(await screen.findByRole('button', { name: 'Pending · OTP required' }))
    expect(screen.getByText(/Paystack sent the OTP to the registered business phone/)).toBeInTheDocument()
    expect(screen.getByText(/the customer cannot complete this step/)).toBeInTheDocument()

    fireEvent.change(screen.getByPlaceholderText('Enter OTP'), { target: { value: '12a34' } })
    fireEvent.click(screen.getByRole('button', { name: 'Authorize withdrawal' }))

    await waitFor(() => expect(adminService.withdrawalFinalizeOtp).toHaveBeenCalledWith(7, 42, '1234'))
    expect(await screen.findByRole('alert')).toHaveTextContent('Withdrawal authorized.')
    expect(screen.queryByText('Withdrawal OTP Authorization')).not.toBeInTheDocument()
  })

  it('rejects an invalid OTP without calling the finalization endpoint', async () => {
    renderWalletDetail()

    fireEvent.click(await screen.findByRole('button', { name: 'Pending · OTP required' }))
    fireEvent.click(screen.getByRole('button', { name: 'Authorize withdrawal' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Enter the 4–10 digit OTP from the business phone.')
    expect(adminService.withdrawalFinalizeOtp).not.toHaveBeenCalled()
  })
})
