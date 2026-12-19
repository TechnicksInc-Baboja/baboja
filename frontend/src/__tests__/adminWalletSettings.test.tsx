import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'

const walletSettings = vi.hoisted(() => vi.fn())
const walletSettingsUpdate = vi.hoisted(() => vi.fn())

vi.mock('../services/adminService', () => ({
  adminService: { walletSettings, walletSettingsUpdate },
}))

import AdminWalletSettings from '../pages/AdminWalletSettings'

const settings = [
  {
    key: 'wallet_contact_fee',
    value: '500.00',
    value_type: 'decimal',
    label: 'Seller Contact Fee',
    updated_at: '',
  },
  {
    key: 'wallet_contact_duration_days',
    value: '3',
    value_type: 'decimal',
    label: 'Contact Access Duration (Days)',
    updated_at: '',
  },
  {
    key: 'wallet_admin_credit_fee_percent',
    value: '1.00',
    value_type: 'decimal',
    label: 'Admin Credit Fee (%)',
    updated_at: '',
  },
]

describe('AdminWalletSettings', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    walletSettings.mockResolvedValue(settings)
    walletSettingsUpdate.mockResolvedValue({ updated: settings.map(({ key }) => key) })
  })

  it('loads wallet settings, saves edits, and reloads the saved values', async () => {
    render(<AdminWalletSettings />)

    const fee = await screen.findByLabelText('Seller Contact Fee')
    expect(fee).toHaveValue(500)
    expect(screen.getByLabelText('Contact Access Duration (Days)')).toHaveValue(3)
    const adminCreditFee = screen.getByLabelText('Admin Credit Fee (%)')
    expect(adminCreditFee).toHaveValue(1)

    fireEvent.change(fee, { target: { value: '750.50' } })
    fireEvent.change(adminCreditFee, { target: { value: '2' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save Settings' }))

    await waitFor(() => {
      expect(walletSettingsUpdate).toHaveBeenCalledWith({
        settings: {
          wallet_contact_fee: '750.50',
          wallet_contact_duration_days: '3',
          wallet_admin_credit_fee_percent: '2',
        },
      })
    })
    expect(await screen.findByText('Wallet settings saved successfully')).toBeInTheDocument()
    expect(walletSettings).toHaveBeenCalledTimes(2)
  })
})
