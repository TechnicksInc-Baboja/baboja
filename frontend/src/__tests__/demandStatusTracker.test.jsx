// Phase 12 · Area 3 — Buyer matching status
//
// Target: src/pages/Dashboard/components/DemandStatusTracker.jsx
// (drives matchingService.getStatus for each demand and renders the
// matching state: actively searching, negotiation in progress, offers).
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

const listDemands = vi.hoisted(() => vi.fn())
const getStatus = vi.hoisted(() => vi.fn())

vi.mock('../services/buyerRequestService', () => ({
  buyerRequestService: { list: listDemands },
}))
vi.mock('../services/adminMatchingService', () => ({
  matchingService: { getStatus },
}))

import DemandStatusTracker from '../pages/Dashboard/components/DemandStatusTracker'

describe('DemandStatusTracker (Area 3 — buyer matching status)', () => {
  beforeEach(() => {
    listDemands.mockReset()
    getStatus.mockReset()
    window.localStorage.setItem('rd_user', JSON.stringify({ id: 7 }))
  })

  it('shows loading state before the demands resolve', async () => {
    let resolveList
    listDemands.mockImplementation(() => new Promise((res) => { resolveList = res }))
    render(<DemandStatusTracker />)

    expect(screen.getByText('Loading demands…')).toBeInTheDocument()

    resolveList?.({ results: [] })
    await screen.findByText('No demands yet')
  })

  it('renders "Actively searching" badge for a demand whose matching is active', async () => {
    listDemands.mockResolvedValue({
      results: [
        { id: 11, title: 'Bulk smartphone order', status: 'open', buyer_id: 7, offer_count: 0, created_at: new Date().toISOString() },
      ],
    })
    getStatus.mockResolvedValue({
      demand_id: 11, status: 'matching', is_active: true, offer_count: 2, sellers_scored: 3,
    })
    render(<DemandStatusTracker />)

    expect(await screen.findByText('Bulk smartphone order')).toBeInTheDocument()
    await screen.findByText('Actively searching')

    // Matching endpoint data wins over the demand resource defaults.
    expect(screen.getByText('2 offers')).toBeInTheDocument()
    expect(screen.getByText('3 matched suppliers')).toBeInTheDocument()
    expect(getStatus).toHaveBeenCalledWith(11)
  })

  it('renders "Negotiation in progress" for an in-negotiation matching status', async () => {
    listDemands.mockResolvedValue({
      results: [
        { id: 12, title: 'MacBook Pro M2', status: 'in_negotiation', buyer_id: 7, offer_count: 5, created_at: new Date().toISOString() },
      ],
    })
    getStatus.mockResolvedValue({ demand_id: 12, status: 'negotiating', is_active: true, offer_count: 5 })
    render(<DemandStatusTracker />)

    expect(await screen.findByText('MacBook Pro M2')).toBeInTheDocument()
    await screen.findByText('Negotiation in progress')
    expect(screen.getByText('5 offers')).toBeInTheDocument()
    // Not actively searching once negotiations started.
    expect(screen.queryByText('Actively searching')).not.toBeInTheDocument()
  })

  it('falls back to demand-level offer counts when the matching service has no data', async () => {
    listDemands.mockResolvedValue({
      results: [
        { id: 13, title: 'Website redesign', status: 'open', buyer_id: 7, offer_count: 4, created_at: new Date().toISOString() },
      ],
    })
    getStatus.mockRejectedValue(new Error('no matching record'))
    render(<DemandStatusTracker />)

    expect(await screen.findByText('Website redesign')).toBeInTheDocument()
    expect(screen.getByText('4 offers')).toBeInTheDocument()
  })

  it('only requests the signed-in buyer\'s demands', async () => {
    listDemands.mockResolvedValue({ results: [] })
    render(<DemandStatusTracker />)

    await screen.findByText('No demands yet')
    expect(listDemands).toHaveBeenCalledWith({ page_size: 50, buyer: 'me' })
  })

  it('shows an error with retry instead of sample data when the request list fails', async () => {
    listDemands.mockRejectedValue(new Error('API unreachable'))
    render(<DemandStatusTracker />)

    await screen.findByText('Your Demands')
    expect(await screen.findByText('API unreachable')).toBeInTheDocument()
    expect(screen.getByText('Retry')).toBeInTheDocument()
    expect(screen.queryByText('Demo')).not.toBeInTheDocument()
    expect(screen.queryByText(/Ergonomic office chair/)).not.toBeInTheDocument()
  })

  it('shows the empty state when the user has no demands', async () => {
    listDemands.mockResolvedValue({ results: [] })
    render(
      <MemoryRouter>
        <DemandStatusTracker onCreateDemand={vi.fn()} />
      </MemoryRouter>,
    )

    await screen.findByText('No demands yet')
    expect(screen.getByText('Create your first buyer request to start receiving offers from sellers.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Create Demand' })).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByText('Loading demands…')).not.toBeInTheDocument())
  })
})
