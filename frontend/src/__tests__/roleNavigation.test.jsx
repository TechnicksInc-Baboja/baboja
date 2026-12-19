import { afterEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'

const session = vi.hoisted(() => ({ current: null }))

vi.mock('../context/AppContext', () => ({
  useApp: () => session.current,
}))

vi.mock('../services/adminService', () => ({
  adminService: {
    publicSettings: vi.fn().mockResolvedValue({}),
  },
}))

vi.mock('../services', () => ({
  messageService: {
    getUnreadCount: vi.fn().mockResolvedValue({ count: 0 }),
  },
}))

import Sidebar from '../components/Sidebar'
import BottomNav from '../components/BottomNav'

function CurrentPath() {
  const { pathname } = useLocation()
  return <span data-testid="current-path">{pathname}</span>
}

afterEach(() => {
  vi.unstubAllGlobals()
})

function renderNavigation(path, roles = {}) {
  const isBuyer = roles.isBuyer ?? true
  const isSeller = roles.isSeller ?? false
  const isStaff = roles.isStaff ?? true
  session.current = {
    sidebarOpen: roles.sidebarOpen ?? false,
    sidebarCompact: roles.sidebarCompact ?? false,
    openCompactSidebar: vi.fn(),
    expandSidebar: vi.fn(),
    collapseSidebar: vi.fn(),
    closeSidebar: vi.fn(),
    user: {
      first_name: 'Sample',
      last_name: 'User',
      email: 'user@example.test',
      staff_role: roles.staffRole ?? 'chief',
    },
    isBuyer,
    isSeller,
    isAuthenticated: true,
    isStaff,
    isStaffOnly: roles.isStaffOnly ?? (isStaff && !isBuyer && !isSeller),
    discoveryFlags: {},
  }

  return render(
    <MemoryRouter initialEntries={[path]}>
      <Sidebar />
      <BottomNav />
      <CurrentPath />
    </MemoryRouter>,
  )
}

describe('role-specific navigation', () => {
  it('does not expose admin navigation to buyer accounts', () => {
    renderNavigation('/dashboard')

    expect(screen.getAllByText('My Posts').length).toBeGreaterThan(0)
    expect(screen.queryByRole('link', { name: 'Admin Dashboard' })).not.toBeInTheDocument()
    expect(screen.queryByText('Admin Area')).not.toBeInTheDocument()
  })

  it('does not expose admin navigation to seller accounts', () => {
    renderNavigation('/dashboard', { isBuyer: false, isSeller: true })

    expect(screen.queryByRole('link', { name: 'Admin Dashboard' })).not.toBeInTheDocument()
    expect(screen.queryByText('Admin Area')).not.toBeInTheDocument()
  })

  it('shows admin navigation only to staff-only accounts', () => {
    renderNavigation('/admin', { isBuyer: false, isSeller: false })

    expect(screen.getByText('Admin Area')).toBeInTheDocument()
    expect(screen.getByText('Client area')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Admin CTA' })).toBeInTheDocument()
    expect(screen.queryByText('My Posts')).not.toBeInTheDocument()
    expect(screen.queryByText('Post a New Demand')).not.toBeInTheDocument()
    expect(screen.queryByText('Admin Dashboard')).not.toBeInTheDocument()
  })

  it('lets admins choose Post Demand or Browse Demand from the CTA menu', () => {
    renderNavigation('/admin', { isBuyer: false, isSeller: false })

    fireEvent.click(screen.getByRole('button', { name: 'Admin CTA' }))
    fireEvent.click(screen.getByRole('button', { name: 'Post Demand' }))

    expect(screen.getByTestId('current-path')).toHaveTextContent('/buyer-requests/create')
    expect(session.current.collapseSidebar).toHaveBeenCalledOnce()
  })

  it('navigates to Browse Demand from the Admin CTA menu', () => {
    renderNavigation('/admin', { isBuyer: false, isSeller: false })

    fireEvent.click(screen.getByRole('button', { name: 'Admin CTA' }))
    fireEvent.click(screen.getByRole('button', { name: 'Browse Demand' }))

    expect(screen.getByTestId('current-path')).toHaveTextContent('/browse')
  })

  it('only offers Post Demand to staff roles with demand-management access', () => {
    renderNavigation('/admin', {
      isBuyer: false,
      isSeller: false,
      staffRole: 'finance_officer',
    })

    fireEvent.click(screen.getByRole('button', { name: 'Admin CTA' }))

    expect(screen.queryByRole('button', { name: 'Post Demand' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Browse Demand' })).toBeInTheDocument()
  })

  it('returns the sidebar to compact mode after selecting the create-demand action', () => {
    renderNavigation('/dashboard', { isBuyer: true, isSeller: false, isStaffOnly: false })
    const collapseSidebar = session.current.collapseSidebar

    fireEvent.click(screen.getByRole('button', { name: 'Post Demand' }))

    expect(collapseSidebar).toHaveBeenCalledOnce()
  })

  it('expands from the compact logo and closes with the compact close button', () => {
    renderNavigation('/dashboard', {
      isBuyer: true,
      isSeller: false,
      isStaffOnly: false,
      sidebarCompact: true,
    })

    fireEvent.click(screen.getByRole('button', { name: 'Expand sidebar' }))
    fireEvent.click(screen.getByRole('button', { name: 'Close compact sidebar' }))

    expect(session.current.expandSidebar).toHaveBeenCalledOnce()
    expect(session.current.closeSidebar).toHaveBeenCalledOnce()
  })

  it('collapses the full sidebar back to compact mode', () => {
    renderNavigation('/dashboard', {
      isBuyer: true,
      isSeller: false,
      isStaffOnly: false,
      sidebarOpen: true,
    })

    fireEvent.click(screen.getByRole('button', { name: 'Collapse sidebar to icons' }))

    expect(session.current.collapseSidebar).toHaveBeenCalledOnce()
  })
})
