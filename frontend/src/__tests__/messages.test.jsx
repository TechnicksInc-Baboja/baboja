// Messages page — deep links from the order screen.
//
// The order screen only knows the order id, and the conversation it belongs to
// is often not on the inbox page that happens to be loaded. The page must
// resolve the thread through the API instead of silently doing nothing.
import { describe, it, expect, beforeEach, beforeAll, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

const listConversations = vi.hoisted(() => vi.fn())
const getConversation = vi.hoisted(() => vi.fn())
const getMessages = vi.hoisted(() => vi.fn())
const sendMessage = vi.hoisted(() => vi.fn())
const sendMessageWithAttachment = vi.hoisted(() => vi.fn())
const createConversation = vi.hoisted(() => vi.fn())
const acceptConversation = vi.hoisted(() => vi.fn())
const rejectConversation = vi.hoisted(() => vi.fn())
const getUnreadCount = vi.hoisted(() => vi.fn())

let mockUser = { email: 'me@example.com', is_buyer: false, is_seller: true }

vi.mock('../services', () => ({
  messageService: {
    listConversations,
    getConversation,
    getMessages,
    sendMessage,
    sendMessageWithAttachment,
    createConversation,
    acceptConversation,
    rejectConversation,
    getUnreadCount,
  },
}))

vi.mock('../context/AppContext', () => ({
  useApp: () => ({ user: mockUser, isAuthenticated: true }),
}))

import MessagesPage from '../pages/Messages'

const NOW = new Date().toISOString()

beforeAll(() => {
  window.matchMedia = window.matchMedia || (() => ({
    matches: false,
    addEventListener: () => {},
    removeEventListener: () => {},
  }))
  Element.prototype.scrollIntoView = Element.prototype.scrollIntoView || (() => {})
})

function makeConversation(overrides = {}) {
  return {
    id: 1,
    buyer: 'buyer@example.com',
    seller: 'me@example.com',
    buyer_name: 'Buyer B',
    seller_name: 'Me',
    status: 'active',
    order: 1,
    buyer_request: 1,
    last_message: { id: 10, content: 'Hello there', created_at: NOW },
    ...overrides,
  }
}

function renderPage(state) {
  return render(
    <MemoryRouter initialEntries={[{ pathname: '/messages', state }]}>
      <MessagesPage />
    </MemoryRouter>,
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  mockUser = { email: 'me@example.com', is_buyer: false, is_seller: true }
  getMessages.mockResolvedValue([])
  getConversation.mockResolvedValue(makeConversation())
  sendMessage.mockResolvedValue({})
  sendMessageWithAttachment.mockResolvedValue({})
  createConversation.mockResolvedValue(makeConversation())
  acceptConversation.mockResolvedValue({ status: 'active' })
  rejectConversation.mockResolvedValue({ status: 'rejected' })
  getUnreadCount.mockResolvedValue({ count: 0 })
})

describe('Messages order deep link', () => {
  it('opens a conversation that is not on the loaded inbox page', async () => {
    const loaded = [
      makeConversation({ id: 1, order: 1 }),
      makeConversation({ id: 2, order: 2 }),
    ]
    const linked = makeConversation({ id: 77, order: 42 })

    listConversations.mockImplementation((params = {}) => {
      if (params.order === 42) return Promise.resolve({ count: 1, results: [linked] })
      return Promise.resolve({ count: loaded.length, results: loaded })
    })

    renderPage({ orderId: 42 })

    await waitFor(() => {
      expect(listConversations).toHaveBeenCalledWith({ order: 42, page_size: 20 })
    })

    await waitFor(() => {
      expect(screen.getAllByText('Order #42').length).toBeGreaterThanOrEqual(2)
    })
    expect(getMessages).toHaveBeenCalledWith(77)

    // The resolved conversation is prepended so it is visible in the inbox,
    // and later polls/re-renders must not resolve it again.
    expect(
      listConversations.mock.calls.filter(([params]) => params?.order === 42),
    ).toHaveLength(1)
  })

  it('still resolves a legacy openConversationId that is not loaded', async () => {
    const linked = makeConversation({ id: 77, order: 900 })
    listConversations.mockResolvedValue({ count: 1, results: [makeConversation({ id: 1, order: 1 })] })
    getConversation.mockResolvedValue(linked)

    renderPage({ openConversationId: 77 })

    await waitFor(() => {
      expect(getConversation).toHaveBeenCalledWith(77)
    })
    await waitFor(() => {
      expect(screen.getAllByText('Order #900').length).toBeGreaterThanOrEqual(2)
    })
    expect(getMessages).toHaveBeenCalledWith(77)
  })
})

describe('Messages conversation previews', () => {
  it('labels an attachment-only last message instead of saying there are none', async () => {
    listConversations.mockResolvedValue({
      count: 1,
      results: [
        makeConversation({
          last_message: {
            id: 11,
            content: '',
            attachment: '/api/messages/attachments/11/?token=signed',
            created_at: NOW,
          },
        }),
      ],
    })

    renderPage()

    expect(await screen.findByText('Sent an attachment')).toBeInTheDocument()
    expect(screen.queryByText('No messages yet')).not.toBeInTheDocument()
  })
})

describe('Messages rejection banners', () => {
  function mockRejectedConversation(conv) {
    listConversations.mockImplementation((params = {}) => {
      if (params.order === conv.order) return Promise.resolve({ count: 1, results: [conv] })
      return Promise.resolve({ count: 0, results: [] })
    })
  }

  it('lets a seller retry after one rejection instead of showing the 24h block', async () => {
    const conv = makeConversation({
      id: 77,
      order: 55,
      status: 'rejected',
      rejection_count: 1,
      rejected_at: new Date().toISOString(),
    })
    mockRejectedConversation(conv)

    renderPage({ orderId: 55 })

    expect(
      await screen.findByText('Request rejected — 2 of 3 attempts remaining. You can try again.'),
    ).toBeInTheDocument()
    expect(screen.queryByText(/blocked for 24h after 3 rejections/)).toBeNull()
  })

  it('shows the 24h block only after three rejections', async () => {
    const conv = makeConversation({
      id: 77,
      order: 55,
      status: 'rejected',
      rejection_count: 3,
      rejected_at: new Date().toISOString(),
    })
    mockRejectedConversation(conv)

    renderPage({ orderId: 55 })

    expect(
      await screen.findByText(/You have been blocked for 24h after 3 rejections/),
    ).toBeInTheDocument()
  })

  it('does not block the seller once the 24h window has passed', async () => {
    const conv = makeConversation({
      id: 77,
      order: 55,
      status: 'rejected',
      rejection_count: 3,
      rejected_at: new Date(Date.now() - 25 * 3600000).toISOString(),
    })
    mockRejectedConversation(conv)

    renderPage({ orderId: 55 })

    expect(
      await screen.findByText('Conversation was rejected. You can try again.'),
    ).toBeInTheDocument()
    expect(screen.queryByText(/blocked for 24h after 3 rejections/)).toBeNull()
  })

  it('never applies the seller rejection block to the buyer', async () => {
    const conv = makeConversation({
      id: 77,
      order: 55,
      buyer: 'me@example.com',
      seller: 'seller@example.com',
      status: 'rejected',
      rejection_count: 3,
      rejected_at: new Date().toISOString(),
    })
    mockRejectedConversation(conv)

    renderPage({ orderId: 55 })

    await waitFor(() => {
      expect(screen.getAllByText(/Order #55/).length).toBeGreaterThanOrEqual(1)
    })
    expect(screen.queryByText(/blocked for 24h after 3 rejections/)).toBeNull()
  })
})
