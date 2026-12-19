import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'

const callsOverview = vi.hoisted(() => vi.fn())
const calls = vi.hoisted(() => vi.fn())
const callDetail = vi.hoisted(() => vi.fn())
const callRestrictions = vi.hoisted(() => vi.fn())
const createCallRestriction = vi.hoisted(() => vi.fn())
const liftCallRestriction = vi.hoisted(() => vi.fn())

vi.mock('../services/adminService', () => ({
  adminService: {
    callsOverview,
    calls,
    callDetail,
    callRestrictions,
    createCallRestriction,
    liftCallRestriction,
  },
}))

import AdminCalls from '../pages/AdminCalls'

const overview = {
  can_manage_restrictions: false,
  summary: {
    total_calls: 1,
    voice_calls: 1,
    video_calls: 0,
    completed_calls: 1,
    missed_calls: 0,
    failed_calls: 0,
    active_calls: 0,
    average_duration_seconds: 45,
    contact_access_rejections: 0,
    users_with_call_restrictions: 0,
  },
  activity_by_date: [],
}

const call = {
  id: 42,
  conversation_id: 8,
  buyer: { id: 2, name: 'Buyer Example', email: 'buyer@example.com' },
  seller: { id: 3, name: 'Seller Example', email: 'seller@example.com' },
  initiator: { id: 3, name: 'Seller Example', email: 'seller@example.com' },
  recipient: { id: 2, name: 'Buyer Example', email: 'buyer@example.com' },
  demand: { id: 11, title: 'Used laptop' },
  mode: 'audio',
  status: 'ended',
  created_at: '2026-01-01T10:00:00Z',
  answered_at: '2026-01-01T10:00:05Z',
  ended_at: '2026-01-01T10:00:50Z',
  duration_seconds: 45,
  contact_payment_references: [],
  permission_events: [],
}

beforeEach(() => {
  vi.clearAllMocks()
  callsOverview.mockResolvedValue(overview)
  calls.mockResolvedValue({ count: 1, results: [call] })
  callDetail.mockResolvedValue(call)
  callRestrictions.mockResolvedValue({ results: [] })
  createCallRestriction.mockResolvedValue({})
  liftCallRestriction.mockResolvedValue({})
})

describe('AdminCalls', () => {
  it('shows call metadata and does not expose restriction controls without permission', async () => {
    render(<AdminCalls />)

    expect(await screen.findByText('Contact-access rejections')).toBeInTheDocument()
    expect(screen.getByText('Used laptop')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Restrict user' })).not.toBeInTheDocument()
    expect(callsOverview).toHaveBeenCalledWith({ days: '30' })
  })

  it('loads the selected call metadata without rendering signalling data', async () => {
    render(<AdminCalls />)

    const sellerCell = await screen.findByText('Seller Example')
    fireEvent.click(sellerCell.closest('tr'))

    expect(await screen.findByRole('heading', { name: 'Call #42 details' })).toBeInTheDocument()
    expect(screen.getByText('User #2 · buyer@example.com')).toBeInTheDocument()
    expect(screen.queryByText(/private signalling payload/)).not.toBeInTheDocument()
    await waitFor(() => expect(callDetail).toHaveBeenCalledWith(42))
  })
})
