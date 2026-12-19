import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'

const appState = vi.hoisted(() => ({
  isAuthenticated: true,
  isBuyer: false,
  isSeller: true,
  isStaffOnly: false,
  initializing: false,
  user: null,
}))

vi.mock('../context/AppContext', () => ({
  useApp: () => appState,
}))

import BuyerRoute from '../components/BuyerRoute'

function renderBuyerRequests(path) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route element={<BuyerRoute />}>
          <Route path="/buyer-requests" element={<p>My requests</p>} />
          <Route path="/buyer-requests/create" element={<p>Create request</p>} />
        </Route>
        <Route path="/" element={<p>Marketplace</p>} />
      </Routes>
    </MemoryRouter>,
  )
}

describe('buyer request routes', () => {
  beforeEach(() => {
    appState.isBuyer = false
    appState.isSeller = true
    appState.isStaffOnly = false
    appState.user = null
  })

  it.each(['/buyer-requests', '/buyer-requests/create'])(
    'redirects sellers away from %s',
    (path) => {
      renderBuyerRequests(path)

      expect(screen.getByText('Marketplace')).toBeInTheDocument()
      expect(screen.queryByText(/request/i)).not.toBeInTheDocument()
    },
  )

  it('allows buyers to open the request creation route', () => {
    appState.isBuyer = true
    appState.isSeller = false

    renderBuyerRequests('/buyer-requests/create')

    expect(screen.getByText('Create request')).toBeInTheDocument()
  })

  it('allows active staff-only admins to open demand creation, but not the buyer request list', () => {
    appState.isSeller = false
    appState.isStaffOnly = true
    appState.user = { staff_active: true, staff_role: 'staff' }

    const { unmount } = renderBuyerRequests('/buyer-requests/create')
    expect(screen.getByText('Create request')).toBeInTheDocument()
    unmount()

    renderBuyerRequests('/buyer-requests')
    expect(screen.getByText('Marketplace')).toBeInTheDocument()
    expect(screen.queryByText('My requests')).not.toBeInTheDocument()
  })

  it('does not allow staff roles without demand-management access to open demand creation', () => {
    appState.isSeller = false
    appState.isStaffOnly = true
    appState.user = { staff_active: true, staff_role: 'finance_officer' }

    renderBuyerRequests('/buyer-requests/create')

    expect(screen.getByText('Marketplace')).toBeInTheDocument()
    expect(screen.queryByText('Create request')).not.toBeInTheDocument()
  })

  it('does not allow inactive staff-only admins to open demand creation', () => {
    appState.isSeller = false
    appState.isStaffOnly = true
    appState.user = { staff_active: false }

    renderBuyerRequests('/buyer-requests/create')

    expect(screen.getByText('Marketplace')).toBeInTheDocument()
    expect(screen.queryByText('Create request')).not.toBeInTheDocument()
  })
})
