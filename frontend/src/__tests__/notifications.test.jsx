// Phase 12 · Area 8 — Notification display
//
// Target: src/pages/Notifications/index.jsx (drives
// notificationService.list / markRead / markAllRead / delete).
// Notifications from the mocked service render, and mark-read
// interactions call the service and flip the read state.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import userEvent from '@testing-library/user-event'

const listNotifications = vi.hoisted(() => vi.fn())
const markRead = vi.hoisted(() => vi.fn())
const markAllRead = vi.hoisted(() => vi.fn())
const deleteNotification = vi.hoisted(() => vi.fn())

vi.mock('../services', async (importOriginal) => {
  const actual = await importOriginal()
  return {
    ...actual,
    notificationService: { list: listNotifications, markRead, markAllRead, delete: deleteNotification },
  }
})

import NotificationsPage from '../pages/Notifications'

const NOW = new Date('2026-11-07T12:00:00Z').valueOf()

function hoursAgo(h) {
  return new Date(NOW - h * 3600_000).toISOString()
}

const NOTIFS = [
  {
    id: 1, type: 'offer_received', title: 'New Offer',
    message: 'TechSupplyCo placed an offer on your request "Ergonomic chair".',
    reference_id: 31, is_read: false, created_at: hoursAgo(2),
  },
  {
    id: 2, type: 'order_delivered', title: 'Standing desk',
    message: 'Order #1 — "Standing desk" has been delivered.',
    reference_id: 1, is_read: true, created_at: hoursAgo(24),
  },
]

describe('NotificationsPage (Area 8 — notification display)', () => {
  beforeEach(() => {
    listNotifications.mockReset().mockResolvedValue({
      count: NOTIFS.length,
      results: NOTIFS.map((n) => ({ ...n })),
    })
    markRead.mockReset().mockResolvedValue({})
    markAllRead.mockReset().mockResolvedValue({})
    deleteNotification.mockReset().mockResolvedValue({})
  })

  function renderPage() {
    return render(
      <MemoryRouter initialEntries={['/notifications']}>
        <Routes>
          <Route path="/notifications" element={<NotificationsPage />} />
          <Route path="/buyer-requests/:id" element={<p>Buyer request destination</p>} />
          <Route path="/orders/:id" element={<p>Order destination</p>} />
          <Route path="/messages" element={<p>Messages destination</p>} />
          <Route path="/chat" element={<p>Chat call destination</p>} />
        </Routes>
      </MemoryRouter>,
    )
  }

  it('renders notifications from the service with title, message and unread states', async () => {
    renderPage()

    expect(await screen.findByText('New Offer')).toBeInTheDocument()
    expect(screen.getByText('Standing desk')).toBeInTheDocument()
    expect(
      screen.getByText(/TechSupplyCo placed an offer on your request/),
    ).toBeInTheDocument()
    expect(screen.getByText('Order #1 — "Standing desk" has been delivered.')).toBeInTheDocument()

    // Unread indicator dot is rendered only for the unread item.
    const unreadDot = document.querySelector('.ntf-item--unread .ntf-item-dot')
    expect(unreadDot).not.toBeNull()
  })

  it('calls notificationService.list with the page params', async () => {
    renderPage()
    await screen.findByText('New Offer')
    expect(listNotifications).toHaveBeenCalledWith({ page: 1, page_size: 20 })
  })

  it('marks a single notification as read via the service', async () => {
    renderPage()

    const readButtons = await screen.findAllByRole('button', { name: 'Read' })
    await userEvent.click(readButtons[0])

    await waitFor(() => expect(markRead).toHaveBeenCalledWith(1))
    await waitFor(() => {
      expect(document.querySelector('.ntf-item--unread')).toBeNull()
    })
  })

  it('navigates to the activity page when a notification has a valid destination', async () => {
    renderPage()

    await userEvent.click(await screen.findByText('New Offer'))

    expect(await screen.findByText('Buyer request destination')).toBeInTheDocument()
    expect(markRead).toHaveBeenCalledWith(1)
  })

  it('deletes a notification from its row without following its destination', async () => {
    renderPage()

    await userEvent.click(await screen.findByRole('button', { name: 'Delete notification: New Offer' }))

    await waitFor(() => expect(deleteNotification).toHaveBeenCalledWith(1))
    expect(screen.queryByText('New Offer')).not.toBeInTheDocument()
    expect(screen.queryByText('Buyer request destination')).not.toBeInTheDocument()
    expect(screen.getByText('1 notification')).toBeInTheDocument()
    expect(markRead).not.toHaveBeenCalled()
  })

  it('navigates to the order page for order activity', async () => {
    renderPage()

    await userEvent.click(await screen.findByText('Standing desk'))

    expect(await screen.findByText('Order destination')).toBeInTheDocument()
  })

  it('opens the related conversation from a call notification', async () => {
    listNotifications.mockResolvedValue({
      count: 1,
      results: [{
        id: 4, type: 'call_declined', title: 'Call declined',
        message: 'Your voice call was declined.',
        reference_id: 24, is_read: false, created_at: hoursAgo(1),
      }],
    })
    renderPage()

    await userEvent.click(await screen.findByText('Call declined'))

    expect(await screen.findByText('Chat call destination')).toBeInTheDocument()
    expect(markRead).toHaveBeenCalledWith(4)
  })

  it('keeps the detail modal as a fallback when a notification has no destination', async () => {
    listNotifications.mockResolvedValue({
      count: 1,
      results: [{
        id: 3, type: 'offer_received', title: 'New Offer',
        message: 'This activity has an invalid destination reference.',
        reference_id: 0, is_read: true, created_at: hoursAgo(1),
      }],
    })
    renderPage()

    await userEvent.click(await screen.findByText('New Offer'))

    expect(await screen.findAllByText('This activity has an invalid destination reference.')).toHaveLength(2)
    expect(screen.queryByRole('button', { name: /View details/ })).not.toBeInTheDocument()
  })

  it('marks all notifications read via markAllRead', async () => {
    renderPage()

    const btn = await screen.findByRole('button', { name: /Mark all as read/ })
    await userEvent.click(btn)

    await waitFor(() => expect(markAllRead).toHaveBeenCalledTimes(1))
    await waitFor(() => {
      expect(document.querySelector('.ntf-item--unread')).toBeNull()
    })
  })

  it('falls back to demo data when the service fails', async () => {
    listNotifications.mockRejectedValue(new Error('API down'))
    renderPage()

    expect(
      await screen.findByText('Showing sample data — backend API is not available.'),
    ).toBeInTheDocument()
    // Demo notifications are rendered.
    expect(screen.getAllByText('New Offer').length).toBeGreaterThan(0)
  })
})
