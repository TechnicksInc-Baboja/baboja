// Notifications — failed actions must not be applied locally.
//
// handleMarkRead / handleMarkAllRead / handleDelete used to swallow API errors
// and update state anyway, so the page claimed success until the next refresh.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'

const list = vi.hoisted(() => vi.fn())
const markRead = vi.hoisted(() => vi.fn())
const markAllRead = vi.hoisted(() => vi.fn())
const remove = vi.hoisted(() => vi.fn())

vi.mock('../services', () => ({
  notificationService: { list, markRead, markAllRead, delete: remove },
  getNotificationUrl: () => '/offers',
}))

import NotificationsPage from '../pages/Notifications'

const NOTIF = {
  id: 1,
  type: 'offer_received',
  title: 'New Offer',
  message: 'You received a new offer.',
  is_read: false,
  created_at: new Date().toISOString(),
}

function renderPage() {
  return render(
    <MemoryRouter>
      <NotificationsPage />
    </MemoryRouter>,
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  list.mockResolvedValue({ count: 1, results: [NOTIF] })
})

describe('Notifications action failures', () => {
  it('keeps the notification unread and shows an error when mark-read fails', async () => {
    markRead.mockRejectedValue(new Error('network down'))
    renderPage()

    await userEvent.click(await screen.findByRole('button', { name: 'Read' }))

    expect(await screen.findByRole('alert')).toHaveTextContent(/could not mark this notification as read/i)
    expect(document.querySelector('.ntf-item--unread')).not.toBeNull()
  })

  it('marks the notification read only when the API succeeds', async () => {
    markRead.mockResolvedValue({})
    renderPage()

    await userEvent.click(await screen.findByRole('button', { name: 'Read' }))

    await waitFor(() => {
      expect(document.querySelector('.ntf-item--unread')).toBeNull()
    })
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('keeps the notification listed when delete fails', async () => {
    remove.mockRejectedValue(new Error('network down'))
    renderPage()

    await userEvent.click(await screen.findByRole('button', { name: 'Delete notification: New Offer' }))

    expect(await screen.findByRole('alert')).toHaveTextContent(/could not delete this notification/i)
    expect(document.querySelectorAll('.ntf-item')).toHaveLength(1)
  })
})
