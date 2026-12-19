import { afterEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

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

vi.mock('../services/discoveryService', () => ({
  discoveryService: {
    status: vi.fn().mockResolvedValue(null),
  },
}))

import { AppProvider } from '../context/AppContext'
import Sidebar from '../components/Sidebar'

const initialInnerWidth = window.innerWidth

function setViewportWidth(width) {
  Object.defineProperty(window, 'innerWidth', {
    configurable: true,
    writable: true,
    value: width,
  })
}

function renderSidebar() {
  return render(
    <MemoryRouter>
      <AppProvider>
        <Sidebar />
      </AppProvider>
    </MemoryRouter>,
  )
}

afterEach(() => {
  localStorage.clear()
  setViewportWidth(initialInnerWidth)
  vi.clearAllMocks()
})

describe('responsive default sidebar state', () => {
  it.each([
    ['tablet', 768],
    ['desktop', 1280],
  ])('shows the compact icon rail by default on %s', (_device, width) => {
    setViewportWidth(width)
    const { container } = renderSidebar()

    expect(container.querySelector('.sidebar')).toHaveClass('sidebar--compact')
  })

  it('keeps the sidebar hidden by default on mobile', () => {
    setViewportWidth(390)
    const { container } = renderSidebar()

    expect(container.querySelector('.sidebar')).not.toHaveClass('sidebar--compact')
  })

  it('updates the default when crossing the mobile breakpoint and preserves explicit closes otherwise', () => {
    setViewportWidth(390)
    const { container, getByRole } = renderSidebar()
    const sidebar = container.querySelector('.sidebar')

    setViewportWidth(768)
    fireEvent.resize(window)
    expect(sidebar).toHaveClass('sidebar--compact')

    fireEvent.click(getByRole('button', { name: 'Close compact sidebar' }))
    expect(sidebar).not.toHaveClass('sidebar--compact')

    fireEvent.resize(window)
    expect(sidebar).not.toHaveClass('sidebar--compact')

    setViewportWidth(390)
    fireEvent.resize(window)
    setViewportWidth(768)
    fireEvent.resize(window)
    expect(sidebar).toHaveClass('sidebar--compact')
  })
})
