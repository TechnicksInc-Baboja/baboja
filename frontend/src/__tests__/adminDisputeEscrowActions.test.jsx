// Regression: the admin dispute page used to render all five action buttons
// for any open/reviewing dispute, even when the escrow had already been
// refunded or released elsewhere. Clicking them always produced
// "Escrow status ... does not allow this action."
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Routes, Route } from 'react-router-dom'

const disputeDetail = vi.hoisted(() => vi.fn())

vi.mock('../services/adminService', () => ({
  adminService: { disputeDetail },
}))

import DisputeDetail from '../pages/AdminDisputes/DisputeDetail'

const ACTION_LABELS = [
  'Release to Seller',
  'Refund Buyer',
  'Partial Refund',
  'Escalate',
]

const BASE_DISPUTE = {
  id: 3,
  order: 44,
  order_number: 'ORD-100044',
  order_status: 'cancelled',
  raised_by: 2,
  reason: 'Not as described',
  description: 'The item differs from the listing.',
  status: 'reviewing',
  priority: 'medium',
  resolution_type: null,
  settled_amount_buyer: null,
  settled_amount_seller: null,
  resolved_by: null,
  resolved_at: null,
  admin_notes: '',
  reviewed_by: null,
  escrow_id: 44,
  escrow_amount: '3333.00',
  escrow_status: 'refunded',
  buyer_id: 2,
  buyer_email: 'buyer@test.com',
  buyer_name: 'Buyer',
  buyer_avatar: null,
  buyer_joined: '2026-01-01T00:00:00Z',
  seller_id: 3,
  seller_email: 'seller@test.com',
  seller_name: 'Seller',
  seller_avatar: null,
  seller_joined: '2026-01-01T00:00:00Z',
  seller_business_name: '',
  seller_verification_status: 'verified',
  seller_overall_rating: null,
  seller_total_reviews: 0,
  evidence: [],
  transactions: [],
  conversation_messages: null,
  audit_logs: [],
  escrow_timestamps: {},
  created_at: '2026-07-04T00:00:00Z',
  updated_at: '2026-07-04T00:00:00Z',
}

function renderDetail(dispute) {
  disputeDetail.mockResolvedValue(dispute)
  return render(
    <MemoryRouter initialEntries={['/admin/disputes/3']}>
      <Routes>
        <Route path="/admin/disputes/:id" element={<DisputeDetail />} />
      </Routes>
    </MemoryRouter>,
  )
}

describe('DisputeDetail escrow action visibility', () => {
  beforeEach(() => {
    disputeDetail.mockReset()
  })

  it('hides every action when the escrow is already refunded', async () => {
    renderDetail({ ...BASE_DISPUTE, escrow_status: 'refunded' })

    await waitFor(() => {
      expect(screen.getByText(/no dispute actions are available/i)).toBeInTheDocument()
    })

    for (const label of ACTION_LABELS) {
      expect(screen.queryByText(label)).not.toBeInTheDocument()
    }
  })

  it.each(['disputed', 'under_review'])(
    'shows all actions when the escrow is %s',
    async (escrowStatus) => {
      renderDetail({ ...BASE_DISPUTE, escrow_status: escrowStatus })

      await waitFor(() => {
        expect(screen.getByText('Release to Seller')).toBeInTheDocument()
      })

      for (const label of ACTION_LABELS) {
        expect(screen.getByText(label)).toBeInTheDocument()
      }
    },
  )
})
