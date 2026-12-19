import { render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import OrderDetail from '../pages/Orders/OrderDetail'
import { getOrderActions } from '../../../mobile/src/utils/orders.js'

const { orderService, panelState, setPanelContent, user } = vi.hoisted(() => {
  const panelState = { content: null }
  const setPanelContent = vi.fn((content) => {
    panelState.content = content
  })

  return {
    orderService: { getById: vi.fn() },
    panelState,
    setPanelContent,
    user: { id: 1, email: 'buyer@example.com' },
  }
})

vi.mock('../services', () => ({ orderService }))
vi.mock('../context/AppContext', () => ({
  useApp: () => ({ user }),
}))
vi.mock('../context/RightPanelContext', () => ({
  useRightPanel: () => ({ setPanelContent }),
}))

function makeOrder({ status, escrowStatus }) {
  return {
    id: 101,
    status,
    amount: '100.00',
    wallet_balance: '200.00',
    buyer: { id: 1, email: 'buyer@example.com' },
    seller: { id: 2, email: 'seller@example.com' },
    escrow: {
      status: escrowStatus,
      amount: '100.00',
      buyer_verified_at: '2026-01-01T00:00:00Z',
      seller_verified_at: '2026-01-01T00:00:00Z',
    },
  }
}

async function renderOrderPanel(order, viewer) {
  user.id = viewer === 'buyer' ? 1 : 2
  user.email = `${viewer}@example.com`
  orderService.getById.mockResolvedValue(order)

  render(
    <MemoryRouter initialEntries={['/orders/101']}>
      <Routes>
        <Route path="/orders/:id" element={<OrderDetail />} />
      </Routes>
    </MemoryRouter>
  )

  await waitFor(() => expect(panelState.content).not.toBeNull())
  return render(panelState.content)
}

describe('web order action visibility', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    panelState.content = null
  })

  it('does not offer a buyer refund when an admin has frozen the order', async () => {
    await renderOrderPanel(makeOrder({ status: 'frozen', escrowStatus: 'funded' }), 'buyer')

    expect(screen.queryByRole('button', { name: /Cancel & Refund Escrow/ })).not.toBeInTheDocument()
  })

  it('does not offer shipping while escrow is under review', async () => {
    await renderOrderPanel(makeOrder({ status: 'processing', escrowStatus: 'under_review' }), 'seller')

    expect(screen.queryByRole('button', { name: 'Mark as Shipped' })).not.toBeInTheDocument()
  })

  it('does not offer delivery unless the escrow is locked', async () => {
    await renderOrderPanel(makeOrder({ status: 'shipped', escrowStatus: 'funded' }), 'buyer')

    expect(screen.queryByRole('button', { name: 'Mark as Delivered' })).not.toBeInTheDocument()
  })

  it('keeps the normal ship action when order and escrow states agree', async () => {
    await renderOrderPanel(makeOrder({ status: 'processing', escrowStatus: 'locked' }), 'seller')

    expect(screen.getByRole('button', { name: 'Mark as Shipped' })).toBeInTheDocument()
  })

  it.each([
    ['disputed', 'Disputed'],
    ['under_review', 'Under Review'],
    ['cancelled', 'Cancelled'],
    ['refunded', 'Refunded'],
  ])('shows %s as the active escrow timeline outcome', async (escrowStatus, stepLabel) => {
    await renderOrderPanel(makeOrder({ status: escrowStatus, escrowStatus }), 'buyer')

    expect(document.querySelector('.esc-timeline .esc-step--current .esc-step-label')).toHaveTextContent(stepLabel)
  })
})

describe('mobile order action visibility', () => {
  it('does not offer actions when the order is frozen or paused', () => {
    for (const status of ['frozen', 'paused']) {
      const { actions } = getOrderActions({
        viewer_role: 'buyer',
        status,
        escrow_status: 'funded',
      })
      expect(actions).toEqual([])
    }
  })

  it('requires matching order and escrow states for fund, lock, ship, deliver, and refund', () => {
    const mismatchCases = [
      { viewer_role: 'buyer', status: 'frozen', escrow_status: 'verified' },
      { viewer_role: 'seller', status: 'paused', escrow_status: 'funded' },
      { viewer_role: 'seller', status: 'processing', escrow_status: 'under_review' },
      { viewer_role: 'buyer', status: 'shipped', escrow_status: 'funded' },
      { viewer_role: 'buyer', status: 'paused', escrow_status: 'funded' },
    ]

    for (const order of mismatchCases) {
      expect(getOrderActions(order).actions).toEqual([])
    }
  })

  it('still offers a valid buyer refund for a funded escrow on an active order', () => {
    const { actions } = getOrderActions({
      viewer_role: 'buyer',
      status: 'escrow_funded',
      escrow_status: 'funded',
    })

    expect(actions.map((action) => action.key)).toEqual(['refund'])
  })
})
