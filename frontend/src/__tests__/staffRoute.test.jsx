// Phase 12 · Area 7 — Admin/staff route permissions
//
// Target: src/components/StaffRoute/index.jsx (staff-only route).
// Staff users are limited to client operations; Chiefs can open all admin routes.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter, Routes, Route } from 'react-router-dom'

vi.mock('../context/AppContext', () => ({
  useApp: vi.fn(),
}))

import { useApp } from '../context/AppContext'
import StaffRoute from '../components/StaffRoute'

function renderRoutes() {
  const { RoutedPage } = makePage()
  return (
    <MemoryRouter initialEntries={['/admin']}>
      <Routes>
        <Route element={<StaffRoute />}>
          <Route path="/admin" element={<RoutedPage />} />
        </Route>
        <Route path="/login" element={<div>LOGIN PAGE</div>} />
        <Route path="/" element={<div>HOME PAGE</div>} />
      </Routes>
    </MemoryRouter>
  )
}

function makePage() {
  const RoutedPage = () => <div>STAFF ONLY PAGE</div>
  return { RoutedPage }
}

describe('StaffRoute (Area 7 — admin permissions)', () => {
  beforeEach(() => {
    useApp.mockReset()
  })

  it('shows the loading state while authentication initializes', () => {
    useApp.mockReturnValue({
      isAuthenticated: false, isStaff: false, initializing: true,
    })
    render(renderRoutes())

    expect(screen.getByText('Loading…')).toBeInTheDocument()
    expect(screen.queryByText('STAFF ONLY PAGE')).not.toBeInTheDocument()
  })

  it('renders the protected page for an authenticated staff user', () => {
    useApp.mockReturnValue({
      isAuthenticated: true, isStaff: true, isStaffOnly: true, initializing: false,
      user: { staff_role: 'staff', staff_active: true },
    })
    render(renderRoutes())

    expect(screen.getByText('STAFF ONLY PAGE')).toBeInTheDocument()
    expect(screen.queryByText('LOGIN PAGE')).not.toBeInTheDocument()
  })

  it('redirects Staff away from Chief-only staff management', () => {
    useApp.mockReturnValue({
      isAuthenticated: true, isStaff: true, isStaffOnly: true, initializing: false,
      user: { staff_role: 'staff', staff_active: true },
    })
    render(
      <MemoryRouter initialEntries={['/admin/staff']}>
        <Routes>
          <Route element={<StaffRoute />}>
            <Route path="/admin" element={<div>ADMIN DASHBOARD</div>} />
            <Route path="/admin/staff" element={<div>STAFF MANAGEMENT</div>} />
          </Route>
          <Route path="/" element={<div>HOME PAGE</div>} />
        </Routes>
      </MemoryRouter>,
    )

    expect(screen.getByText('ADMIN DASHBOARD')).toBeInTheDocument()
    expect(screen.queryByText('STAFF MANAGEMENT')).not.toBeInTheDocument()
  })

  it('redirects disabled legacy staff to the home page', () => {
    useApp.mockReturnValue({
      isAuthenticated: true, isStaff: true, isStaffOnly: true, initializing: false,
      user: { staff_role: 'finance_officer', staff_active: false },
    })
    render(renderRoutes())

    expect(screen.getByText('HOME PAGE')).toBeInTheDocument()
    expect(screen.queryByText('STAFF ONLY PAGE')).not.toBeInTheDocument()
  })

  it('redirects unauthenticated users to /login', () => {
    useApp.mockReturnValue({
      isAuthenticated: false, isStaff: false, initializing: false,
    })
    render(renderRoutes())

    expect(screen.getByText('LOGIN PAGE')).toBeInTheDocument()
    expect(screen.queryByText('STAFF ONLY PAGE')).not.toBeInTheDocument()
  })

  it('redirects authenticated non-staff users to the home page', () => {
    useApp.mockReturnValue({
      isAuthenticated: true, isStaff: false, initializing: false,
    })
    render(renderRoutes())

    expect(screen.getByText('HOME PAGE')).toBeInTheDocument()
    expect(screen.queryByText('STAFF ONLY PAGE')).not.toBeInTheDocument()
  })

  it.each([
    ['buyer', true, false],
    ['seller', false, true],
  ])('redirects staff-flagged %s accounts to the home page', (_role, isBuyer, isSeller) => {
    useApp.mockReturnValue({
      isAuthenticated: true,
      isStaff: true,
      isStaffOnly: false,
      isBuyer,
      isSeller,
      initializing: false,
    })
    render(renderRoutes())

    expect(screen.getByText('HOME PAGE')).toBeInTheDocument()
    expect(screen.queryByText('STAFF ONLY PAGE')).not.toBeInTheDocument()
  })
})
