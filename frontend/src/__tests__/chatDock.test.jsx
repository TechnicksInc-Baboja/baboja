// Popup Chat dock — launcher, list, thread and chat rules.
//
// The dock reuses `chatService` and must keep the same behaviour as the full
// `/chat` page: unread badge, list → thread, send, and the pending-buyer lock.
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import userEvent from '@testing-library/user-event'

const listConversations = vi.hoisted(() => vi.fn())
const getConversation = vi.hoisted(() => vi.fn())
const getMessages = vi.hoisted(() => vi.fn())
const sendMessage = vi.hoisted(() => vi.fn())
const acceptConversation = vi.hoisted(() => vi.fn())
const rejectConversation = vi.hoisted(() => vi.fn())
const setTyping = vi.hoisted(() => vi.fn())
const heartbeat = vi.hoisted(() => vi.fn())
const getContactAccess = vi.hoisted(() => vi.fn())
const payContactFee = vi.hoisted(() => vi.fn())

let mockUser = { email: 'seller@example.com', is_buyer: false, is_seller: true }

vi.mock('../services', () => ({
  chatService: {
    listConversations,
    getConversation,
    getMessages,
    sendMessage,
    acceptConversation,
    rejectConversation,
    setTyping,
    heartbeat,
  },
  walletService: { getContactAccess, payContactFee },
}))

vi.mock('../context/AppContext', () => ({
  useApp: () => ({ user: mockUser, isAuthenticated: true }),
}))

import ChatDock from '../components/ChatDock'

const NOW = new Date().toISOString()

function makeConversation(overrides = {}) {
  return {
    id: 1,
    buyer: 'buyer@example.com',
    seller: 'seller@example.com',
    buyer_name: 'Buyer B',
    seller_name: 'Seller S',
    buyer_avatar: null,
    seller_avatar: null,
    buyer_is_online: false,
    seller_is_online: true,
    buyer_last_seen_at: NOW,
    seller_last_seen_at: NOW,
    buyer_typing: false,
    seller_typing: false,
    status: 'active',
    unread_count: 0,
    buyer_request_title: 'Used iPhone 13',
    buyer_request_image: null,
    last_message: { id: 10, content: 'Hello there', created_at: NOW },
    ...overrides,
  }
}

function renderDock(path = '/') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <ChatDock />
    </MemoryRouter>,
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  window.sessionStorage.clear()
  mockUser = { email: 'seller@example.com', is_buyer: false, is_seller: true }
  heartbeat.mockResolvedValue({})
  setTyping.mockResolvedValue({})
  getConversation.mockResolvedValue(makeConversation())
  getMessages.mockResolvedValue([])
  sendMessage.mockResolvedValue({})
  acceptConversation.mockResolvedValue({ status: 'active' })
  rejectConversation.mockResolvedValue({ status: 'rejected', rejection_count: 1 })
  getContactAccess.mockResolvedValue({ has_access: true, fee: '500', duration_days: 3 })
  payContactFee.mockResolvedValue({ has_access: true })
})

describe('ChatDock', () => {
  it('shows the unread badge and opens the conversation list', async () => {
    listConversations.mockResolvedValue([makeConversation({ unread_count: 3 })])

    renderDock()

    const launcher = await screen.findByLabelText('Open chats')
    await waitFor(() => expect(launcher).toHaveTextContent('3'))

    await userEvent.click(launcher)

    const dialog = await screen.findByRole('dialog', { name: 'Chats' })
    expect(dialog).toBeInTheDocument()
    expect(await screen.findByText('Buyer B')).toBeInTheDocument()
    expect(screen.getByText('Hello there')).toBeInTheDocument()
    // Presence text sits beside the dot.
    expect(screen.getByText(/Last seen|Online/)).toBeInTheDocument()
  })

  it('opens a thread and sends a message', async () => {
    listConversations.mockResolvedValue([makeConversation()])
    getMessages.mockResolvedValue([
      { id: 1, sender: 'buyer@example.com', content: 'Hi there', created_at: NOW, is_read: true },
    ])

    renderDock()
    await userEvent.click(await screen.findByLabelText('Open chats'))
    await userEvent.click(await screen.findByText('Buyer B'))

    expect(await screen.findByText('Hi there')).toBeInTheDocument()

    const input = await screen.findByLabelText('Message')
    await userEvent.type(input, 'Thanks for reaching out')
    await userEvent.click(screen.getByLabelText('Send message'))

    await waitFor(() => {
      expect(sendMessage).toHaveBeenCalledWith(1, { content: 'Thanks for reaching out' })
    })
  })

  it('keeps a pending buyer locked until they accept', async () => {
    mockUser = { email: 'buyer@example.com', is_buyer: true, is_seller: false }
    const pending = makeConversation({
      status: 'pending',
      buyer: 'buyer@example.com',
      seller: 'seller@example.com',
      buyer_name: 'Buyer B',
      seller_name: 'Seller S',
      buyer_is_online: true,
      seller_is_online: false,
    })
    listConversations.mockResolvedValue([pending])
    getMessages.mockResolvedValue([
      { id: 1, sender: 'seller@example.com', content: 'Secret opening message', created_at: NOW },
    ])
    getConversation.mockResolvedValue({ ...pending, status: 'active', messages: [] })

    renderDock()
    await userEvent.click(await screen.findByLabelText('Open chats'))
    await userEvent.click(await screen.findByText('Seller S'))

    expect(await screen.findByText('Message request')).toBeInTheDocument()
    // The seller's opening message is hidden behind the lock.
    expect(screen.queryByText('Secret opening message')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Message')).not.toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Accept' }))

    await waitFor(() => expect(acceptConversation).toHaveBeenCalledWith(1))
  })

  it('is not rendered on the full chat page', async () => {
    listConversations.mockResolvedValue([makeConversation()])

    renderDock('/chat')

    await waitFor(() => expect(listConversations).not.toHaveBeenCalled())
    expect(screen.queryByLabelText('Open chats')).not.toBeInTheDocument()
  })

  it('lets a rejected seller retry with a fresh opening message', async () => {
    const rejected = makeConversation({
      status: 'rejected',
      rejection_count: 1,
      rejected_at: NOW,
    })
    listConversations.mockResolvedValue([rejected])
    getMessages.mockResolvedValue([
      { id: 1, sender: 'seller@example.com', content: 'Old opening message', created_at: NOW },
    ])
    getConversation.mockResolvedValue(rejected)

    renderDock()
    await userEvent.click(await screen.findByLabelText('Open chats'))
    await userEvent.click(await screen.findByText('Buyer B'))

    expect(await screen.findByText(/Request rejected — 2 of 3 attempts remaining/)).toBeInTheDocument()

    const input = await screen.findByLabelText('Message')
    await userEvent.type(input, 'Trying again')
    await userEvent.click(screen.getByLabelText('Send message'))

    await waitFor(() => {
      expect(sendMessage).toHaveBeenCalledWith(1, { content: 'Trying again' })
    })
    // After a successful retry the conversation is a fresh pending request.
    expect(await screen.findByText('Request sent — waiting for the buyer to accept.')).toBeInTheDocument()
    expect(screen.queryByLabelText('Message')).not.toBeInTheDocument()
  })

  it('keeps a seller blocked after three rejections out of the composer', async () => {
    const blocked = makeConversation({
      status: 'rejected',
      rejection_count: 3,
      rejected_at: NOW,
    })
    listConversations.mockResolvedValue([blocked])
    getMessages.mockResolvedValue([])

    renderDock()
    await userEvent.click(await screen.findByLabelText('Open chats'))
    await userEvent.click(await screen.findByText('Buyer B'))

    expect(await screen.findByText(/You have been blocked for 24h after 3 rejections/)).toBeInTheDocument()
    expect(screen.queryByLabelText('Message')).not.toBeInTheDocument()
  })

  it('does not offer the composer to a buyer on a rejected conversation', async () => {
    mockUser = { email: 'buyer@example.com', is_buyer: true, is_seller: false }
    const rejected = makeConversation({ status: 'rejected', rejection_count: 1, rejected_at: NOW })
    listConversations.mockResolvedValue([rejected])
    getMessages.mockResolvedValue([])

    renderDock()
    await userEvent.click(await screen.findByLabelText('Open chats'))
    await userEvent.click(await screen.findByText('Seller S'))

    expect(await screen.findByText('You rejected this request.')).toBeInTheDocument()
    expect(screen.queryByLabelText('Message')).not.toBeInTheDocument()
  })
})

describe('ChatDock decision double-submit guard', () => {
  it('sends one accept request when Accept is clicked twice', async () => {
    mockUser = { email: 'buyer@example.com', is_buyer: true, is_seller: false }
    const pending = makeConversation({
      status: 'pending',
      buyer: 'buyer@example.com',
      seller: 'seller@example.com',
    })
    listConversations.mockResolvedValue([pending])
    getMessages.mockResolvedValue([
      { id: 1, sender: 'seller@example.com', content: 'Opening message', created_at: NOW },
    ])

    renderDock()
    await userEvent.click(await screen.findByLabelText('Open chats'))
    await userEvent.click(await screen.findByText('Seller S'))

    let resolveAccept
    acceptConversation.mockImplementation(() => new Promise((resolve) => { resolveAccept = resolve }))

    const [accept] = await screen.findAllByRole('button', { name: 'Accept' })
    act(() => {
      fireEvent.click(accept)
      fireEvent.click(accept)
    })

    expect(acceptConversation).toHaveBeenCalledTimes(1)
    await act(async () => { resolveAccept({ status: 'active' }) })
  })
})

describe('ChatDock conversation pagination', () => {
  it('walks every API page instead of stopping at the first 100 rows', async () => {
    const first = makeConversation({ id: 1, buyer_name: 'Buyer B' })
    const second = makeConversation({
      id: 2,
      buyer_name: 'Buyer C',
      last_message: { id: 20, content: 'Second page', created_at: NOW },
    })
    listConversations.mockImplementation((params = {}) => {
      if (params.page === 1) {
        return Promise.resolve({ count: 2, next: '/api/conversations/?page=2', results: [first] })
      }
      return Promise.resolve({ count: 2, next: null, results: [second] })
    })

    renderDock()
    await userEvent.click(await screen.findByLabelText('Open chats'))

    expect(await screen.findByText('Buyer B')).toBeInTheDocument()
    expect(await screen.findByText('Buyer C')).toBeInTheDocument()
    expect(listConversations).toHaveBeenCalledWith({ page: 2, page_size: 100 })
  })
})

describe('ChatDock expired contact access', () => {
  it('shows renewal in the list and hides the composer in the thread', async () => {
    getContactAccess.mockResolvedValue({ has_access: false, fee: '500', duration_days: 3 })
    listConversations.mockResolvedValue([makeConversation()])
    getMessages.mockResolvedValue([])

    renderDock()
    await userEvent.click(await screen.findByLabelText('Open chats'))

    expect(await screen.findByText('Contact access expired')).toBeInTheDocument()

    await userEvent.click(await screen.findByText('Buyer B'))

    expect(await screen.findByText('Contact access expired')).toBeInTheDocument()
    expect(screen.queryByLabelText('Message')).not.toBeInTheDocument()
  })

  it('opens the existing contact-fee modal from the dock renewal button', async () => {
    getContactAccess.mockResolvedValue({ has_access: false, fee: '500', duration_days: 3 })
    listConversations.mockResolvedValue([makeConversation()])

    renderDock()
    await userEvent.click(await screen.findByLabelText('Open chats'))
    await userEvent.click(await screen.findByRole('button', { name: /Renew access/ }))

    expect(await screen.findByRole('dialog', { name: 'Unlock Contact Access' })).toBeInTheDocument()
  })

  it('offers renewal when the list fails with an expired-access error', async () => {
    getContactAccess.mockResolvedValue({ has_access: true })
    listConversations.mockRejectedValue(Object.assign(new Error('Your contact access has expired.'), {
      status: 403,
      data: {
        detail: 'Your contact access has expired. Please renew to continue messaging.',
        code: 'contact_access_expired',
      },
    }))

    renderDock()
    await userEvent.click(await screen.findByLabelText('Open chats'))

    expect(await screen.findByText(/contact access has expired/i)).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: /Renew access/ }).length).toBeGreaterThan(0)
    expect(screen.getByRole('button', { name: /Retry/ })).toBeInTheDocument()
  })

  it('clears a stale list error after a successful silent refresh', async () => {
    listConversations.mockRejectedValue(new Error('Network down'))

    renderDock()
    await userEvent.click(await screen.findByLabelText('Open chats'))
    expect(await screen.findByText('Network down')).toBeInTheDocument()

    // A later poll succeeds; the error screen must not stick around.
    listConversations.mockResolvedValue([makeConversation()])
    document.dispatchEvent(new Event('visibilitychange'))

    await waitFor(() => expect(screen.queryByText('Network down')).not.toBeInTheDocument())
    expect(await screen.findByText('Buyer B')).toBeInTheDocument()
  })

  it('ignores a slow thread response after switching conversations', async () => {
    const convOne = makeConversation({ id: 1, buyer_name: 'Buyer B' })
    const convTwo = makeConversation({ id: 2, buyer_name: 'Buyer C' })
    listConversations.mockResolvedValue([convOne, convTwo])

    let resolveFirst
    getMessages.mockImplementation((id) => {
      if (id === 1) return new Promise((resolve) => { resolveFirst = resolve })
      return Promise.resolve([
        { id: 21, conversation: 2, sender: 'buyer@example.com', content: 'New thread message', created_at: NOW, is_read: true },
      ])
    })

    renderDock()
    await userEvent.click(await screen.findByLabelText('Open chats'))
    await userEvent.click(await screen.findByText('Buyer B'))
    await userEvent.click(screen.getByLabelText('Back to conversations'))
    await userEvent.click(await screen.findByText('Buyer C'))

    expect(await screen.findByText('New thread message')).toBeInTheDocument()

    await act(async () => {
      resolveFirst([
        { id: 11, conversation: 1, sender: 'buyer@example.com', content: 'Stale thread message', created_at: NOW, is_read: true },
      ])
    })

    expect(screen.queryByText('Stale thread message')).not.toBeInTheDocument()
    expect(screen.getByText('New thread message')).toBeInTheDocument()
  })

  it('does not keep the next thread locked by a send from the previous one', async () => {
    const convOne = makeConversation({ id: 1, buyer_name: 'Buyer B' })
    const convTwo = makeConversation({ id: 2, buyer_name: 'Buyer C' })
    listConversations.mockResolvedValue([convOne, convTwo])
    let resolveSend
    sendMessage.mockImplementation(() => new Promise((resolve) => { resolveSend = resolve }))
    getMessages.mockImplementation((id) => Promise.resolve([
      id === 1
        ? { id: 11, conversation: 1, sender: 'buyer@example.com', content: 'Old thread message', created_at: NOW, is_read: true }
        : { id: 21, conversation: 2, sender: 'buyer@example.com', content: 'New thread message', created_at: NOW, is_read: true },
    ]))

    renderDock()
    await userEvent.click(await screen.findByLabelText('Open chats'))
    await userEvent.click(await screen.findByText('Buyer B'))

    const input = await screen.findByLabelText('Message')
    await userEvent.type(input, 'Sent from thread one')
    await userEvent.click(screen.getByLabelText('Send message'))
    await waitFor(() => {
      expect(sendMessage).toHaveBeenCalledWith(1, { content: 'Sent from thread one' })
    })

    await userEvent.click(screen.getByLabelText('Back to conversations'))
    await userEvent.click(await screen.findByText('Buyer C'))
    expect(await screen.findByText('New thread message')).toBeInTheDocument()

    // The old send is still pending, but this thread's composer stays usable.
    await userEvent.type(screen.getByLabelText('Message'), 'Draft for thread two')
    expect(screen.getByLabelText('Send message')).not.toBeDisabled()

    await act(async () => { resolveSend({}) })

    expect(screen.getByText('New thread message')).toBeInTheDocument()
  })

  it('marks access expired when a dock send is rejected', async () => {
    getContactAccess.mockResolvedValue({ has_access: true })
    listConversations.mockResolvedValue([makeConversation()])
    getMessages.mockResolvedValue([])
    sendMessage.mockRejectedValue(Object.assign(new Error('expired'), {
      status: 403,
      data: { detail: 'Your contact access has expired.', code: 'contact_access_expired' },
    }))

    renderDock()
    await userEvent.click(await screen.findByLabelText('Open chats'))
    await userEvent.click(await screen.findByText('Buyer B'))

    const input = await screen.findByLabelText('Message')
    await userEvent.type(input, 'Hello?')
    await userEvent.click(screen.getByLabelText('Send message'))

    expect(await screen.findByText('Contact access expired')).toBeInTheDocument()
    expect(screen.queryByLabelText('Message')).not.toBeInTheDocument()
  })
})
