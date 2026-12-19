import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'

const session = vi.hoisted(() => ({ current: null }))

vi.mock('../context/AppContext', () => ({
  useApp: () => session.current,
}))

vi.mock('../context/RightPanelContext', () => ({
  useRightPanel: () => ({ setPanelContent: vi.fn() }),
}))

import GuestRoute from '../components/GuestRoute'
import DashboardPage from '../pages/Dashboard'

const STAFF_USER = {
  isAuthenticated: true,
  isStaff: true,
  isStaffOnly: true,
  isBuyer: false,
  isSeller: false,
  initializing: false,
}

function renderRoutes(entry) {
  session.current = STAFF_USER
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <Routes>
        <Route element={<GuestRoute />}>
          <Route path="/login" element={<p>Login page</p>} />
        </Route>
        <Route path="/dashboard" element={<DashboardPage />} />
        <Route path="/admin" element={<p>Admin dashboard</p>} />
      </Routes>
    </MemoryRouter>,
  )
}

describe('staff dashboard routing', () => {
  beforeEach(() => {
    session.current = STAFF_USER
  })

  it('sends an already signed-in staff member from login to the admin dashboard', () => {
    renderRoutes('/login')

    expect(screen.getByText('Admin dashboard')).toBeInTheDocument()
    expect(screen.queryByText('Login page')).not.toBeInTheDocument()
  })

  it('redirects staff away from the blank client dashboard route', () => {
    renderRoutes('/dashboard')

    expect(screen.getByText('Admin dashboard')).toBeInTheDocument()
  })
})
