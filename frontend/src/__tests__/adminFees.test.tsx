import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'

const fees = vi.hoisted(() => vi.fn())
const feesUpdate = vi.hoisted(() => vi.fn())

vi.mock('../services/adminService', () => ({
  adminService: { fees, feesUpdate },
}))

import AdminFees from '../pages/AdminFees'

const response = {
  can_manage_commission: false,
  settings: [
    { key: 'wallet_contact_fee', value: '500.00', label: 'Seller Contact Access Fee', value_type: 'decimal', updated_at: '' },
    { key: 'wallet_contact_duration_days', value: '3', label: 'Seller Contact Access Duration (Days)', value_type: 'decimal', updated_at: '' },
    { key: 'buyer_contact_fee', value: '600.00', label: 'Buyer Contact Access Fee', value_type: 'decimal', updated_at: '' },
    { key: 'buyer_contact_duration_days', value: '2', label: 'Buyer Contact Access Duration (Days)', value_type: 'decimal', updated_at: '' },
    { key: 'platform_commission_fee', value: '10.00', label: 'Commission flat fee', value_type: 'decimal', updated_at: '' },
    { key: 'platform_commission_percent', value: '2.00', label: 'Commission percentage', value_type: 'decimal', updated_at: '' },
    { key: 'reel_seller_post_fee', value: '200.00', label: 'Seller Reel Posting Fee', value_type: 'decimal', updated_at: '' },
    { key: 'reel_comment_access_fee', value: '200.00', label: 'Reel Comment Access Fee', value_type: 'decimal', updated_at: '' },
    { key: 'reel_comment_access_hours', value: '24', label: 'Reel Comment Access Duration (Hours)', value_type: 'decimal', updated_at: '' },
    { key: 'reel_expiry_hours', value: '24', label: 'Seller Reel Visibility Duration (Hours)', value_type: 'decimal', updated_at: '' },
    { key: 'wallet_admin_credit_fee_percent', value: '1.00', label: 'Admin Credit Fee (%)', value_type: 'decimal', updated_at: '' },
  ],
}

describe('AdminFees', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    fees.mockResolvedValue(response)
    feesUpdate.mockResolvedValue({ updated: ['buyer_contact_fee'] })
  })

  it('loads live fee settings and saves only changed editable values', async () => {
    render(<AdminFees />)

    const buyerFee = await screen.findByLabelText('Buyer Contact Access Fee')
    expect(buyerFee).toHaveValue(600)
    expect(screen.getByLabelText('Commission percentage')).toBeDisabled()

    fireEvent.change(buyerFee, { target: { value: '725.50' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save fee settings' }))

    await waitFor(() => {
      expect(feesUpdate).toHaveBeenCalledWith({
        settings: { buyer_contact_fee: '725.50' },
      })
    })
  })
})
