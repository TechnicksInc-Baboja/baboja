// Full Chat app — rejected conversation retry flow.
//
// A rejected seller must get a working composer so they can retry with a fresh
// opening message. A seller still serving the 24h block, and a buyer on a
// rejected conversation, must not get a composer.
import { describe, it, expect, beforeEach, beforeAll, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import userEvent from '@testing-library/user-event'

const listConversations = vi.hoisted(() => vi.fn())
const getConversation = vi.hoisted(() => vi.fn())
const getMessages = vi.hoisted(() => vi.fn())
const sendMessage = vi.hoisted(() => vi.fn())
const sendMessageWithAttachment = vi.hoisted(() => vi.fn())
const createConversation = vi.hoisted(() => vi.fn())
const acceptConversation = vi.hoisted(() => vi.fn())
const rejectConversation = vi.hoisted(() => vi.fn())
const setTyping = vi.hoisted(() => vi.fn())
const heartbeat = vi.hoisted(() => vi.fn())
const getCallConfiguration = vi.hoisted(() => vi.fn())
const getActiveCall = vi.hoisted(() => vi.fn())
const subscribeToCallEvents = vi.hoisted(() => vi.fn())
const getContactAccess = vi.hoisted(() => vi.fn())
const payContactFee = vi.hoisted(() => vi.fn())

let mockUser = { email: 'seller@example.com', is_buyer: false, is_seller: true }

vi.mock('../services', () => ({
  chatService: {
    listConversations,
    getConversation,
    getMessages,
    sendMessage,
    sendMessageWithAttachment,
    createConversation,
    acceptConversation,
    rejectConversation,
    setTyping,
    heartbeat,
    getCallConfiguration,
    getActiveCall,
    subscribeToCallEvents,
  },
  walletService: { getContactAccess, payContactFee },
}))

vi.mock('../context/AppContext', () => ({
  useApp: () => ({ user: mockUser, isAuthenticated: true }),
}))

import ChatAppPage from '../pages/ChatApp'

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

function renderPage() {
  return render(
    <MemoryRouter initialEntries={['/chat']}>
      <ChatAppPage />
    </MemoryRouter>,
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  mockUser = { email: 'seller@example.com', is_buyer: false, is_seller: true }
  heartbeat.mockResolvedValue({})
  getCallConfiguration.mockResolvedValue({ enabled: true, ice_servers: [] })
  getActiveCall.mockResolvedValue({
    call: null,
    can_initiate: true,
    has_contact_access: true,
  })
  subscribeToCallEvents.mockReturnValue({ close: vi.fn(), send: vi.fn() })
  setTyping.mockResolvedValue({})
  getConversation.mockResolvedValue(makeConversation())
  getMessages.mockResolvedValue([])
  sendMessage.mockResolvedValue({})
  sendMessageWithAttachment.mockResolvedValue({})
  createConversation.mockResolvedValue(makeConversation())
  acceptConversation.mockResolvedValue({ status: 'active' })
  rejectConversation.mockResolvedValue({ status: 'rejected', rejection_count: 1 })
  getContactAccess.mockResolvedValue({ has_access: true, fee: '500', duration_days: 3 })
  payContactFee.mockResolvedValue({ has_access: true })
})

describe('ChatApp rejected conversation retry', () => {
  it('lets a rejected seller retry and flips the thread to pending', async () => {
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

    renderPage()
    await userEvent.click(await screen.findByText('Buyer B'))

    expect(await screen.findByText(/Request rejected — 2 of 3 attempts remaining/)).toBeInTheDocument()

    const input = await screen.findByLabelText('Message')
    await userEvent.type(input, 'Trying again')
    await userEvent.click(screen.getByLabelText('Send message'))

    await waitFor(() => {
      expect(sendMessage).toHaveBeenCalledWith(1, { content: 'Trying again' })
    })
    expect(await screen.findByText('Request sent — waiting for the buyer to accept.')).toBeInTheDocument()
    expect(screen.queryByLabelText('Message')).not.toBeInTheDocument()
  })

  it('shows the 24h block instead of a composer after three rejections', async () => {
    const blocked = makeConversation({
      status: 'rejected',
      rejection_count: 3,
      rejected_at: NOW,
    })
    listConversations.mockResolvedValue([blocked])
    getMessages.mockResolvedValue([])

    renderPage()
    await userEvent.click(await screen.findByText('Buyer B'))

    expect(await screen.findByText(/You have been blocked for 24h after 3 rejections/)).toBeInTheDocument()
    expect(screen.queryByLabelText('Message')).not.toBeInTheDocument()
  })

  it('does not give a buyer a composer on a rejected conversation', async () => {
    mockUser = { email: 'buyer@example.com', is_buyer: true, is_seller: false }
    const rejected = makeConversation({ status: 'rejected', rejection_count: 1, rejected_at: NOW })
    listConversations.mockResolvedValue([rejected])
    getMessages.mockResolvedValue([])

    renderPage()
    await userEvent.click(await screen.findByText('Seller S'))

    expect(await screen.findByText('You rejected this request.')).toBeInTheDocument()
    expect(screen.queryByLabelText('Message')).not.toBeInTheDocument()
  })
})

describe('ChatApp header presence', () => {
  it('keeps the presence dot on the avatar but not beside last seen', async () => {
    const conversation = makeConversation({
      buyer_is_online: false,
      buyer_last_seen_at: NOW,
    })
    listConversations.mockResolvedValue([conversation])
    getConversation.mockResolvedValue(conversation)

    const { container } = renderPage()
    await userEvent.click(await screen.findByText('Buyer B'))

    await waitFor(() => {
      expect(container.querySelector('.chat-header-sub .chat-presence-text'))
        .toHaveTextContent('Last seen just now')
    })
    expect(container.querySelector('.chat-header-sub .chat-presence-dot')).toBeNull()
    expect(container.querySelector('.chat-avatar-wrap--header .chat-presence-dot')).not.toBeNull()
  })
})

describe('ChatApp voice and video calls', () => {
  it('offers call actions only for an active conversation', async () => {
    listConversations.mockResolvedValue([makeConversation()])
    renderPage()
    await userEvent.click(await screen.findByText('Buyer B'))

    expect(await screen.findByRole('button', { name: 'Start voice call' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Start video call' })).toBeInTheDocument()
    await waitFor(() => expect(getActiveCall).toHaveBeenCalledWith(1))
  })

  it('does not offer calls for a pending message request', async () => {
    listConversations.mockResolvedValue([makeConversation({ status: 'pending' })])
    renderPage()
    await userEvent.click(await screen.findByText('Buyer B'))

    expect(screen.queryByRole('button', { name: 'Start voice call' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Start video call' })).not.toBeInTheDocument()
  })

  it('disables call actions when calling is paused in platform settings', async () => {
    getCallConfiguration.mockResolvedValue({ enabled: false, ice_servers: [] })
    listConversations.mockResolvedValue([makeConversation()])
    renderPage()
    await userEvent.click(await screen.findByText('Buyer B'))

    expect(await screen.findByRole('button', { name: 'Start voice call' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Start video call' })).toBeDisabled()
  })
})

describe('ChatApp expired contact access', () => {
  it('shows a renewal banner when the seller contact access has expired', async () => {
    getContactAccess.mockResolvedValue({ has_access: false, fee: '500', duration_days: 3 })
    listConversations.mockResolvedValue([makeConversation()])

    renderPage()

    expect(await screen.findByText('Contact access expired')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Renew access/ })).toBeInTheDocument()
  })

  it('replaces the composer with a renewal prompt for an expired seller', async () => {
    getContactAccess.mockResolvedValue({ has_access: false })
    listConversations.mockResolvedValue([makeConversation()])
    getMessages.mockResolvedValue([])

    renderPage()
    await userEvent.click(await screen.findByText('Buyer B'))

    expect((await screen.findAllByText('Contact access expired')).length).toBeGreaterThan(0)
    expect(screen.queryByLabelText('Message')).not.toBeInTheDocument()
  })

  it('opens the existing contact-fee modal when Renew access is clicked', async () => {
    getContactAccess.mockResolvedValue({ has_access: false, fee: '500', duration_days: 3 })
    listConversations.mockResolvedValue([makeConversation()])

    renderPage()

    await userEvent.click(await screen.findByRole('button', { name: /Renew access/ }))

    expect(await screen.findByRole('dialog', { name: 'Unlock Contact Access' })).toBeInTheDocument()
  })

  it('offers renewal alongside retry when the list is blocked by expired access', async () => {
    getContactAccess.mockResolvedValue({ has_access: true })
    listConversations.mockRejectedValue(Object.assign(new Error('Your contact access has expired.'), {
      status: 403,
      data: {
        detail: 'Your contact access has expired. Please renew to continue messaging.',
        code: 'contact_access_expired',
      },
    }))

    renderPage()

    expect(await screen.findByText(/contact access has expired/i)).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: /Renew access/ }).length).toBeGreaterThan(0)
    expect(screen.getByRole('button', { name: /Retry/ })).toBeInTheDocument()
  })

  it('marks access expired when sending returns the renewal code', async () => {
    getContactAccess.mockResolvedValue({ has_access: true })
    listConversations.mockResolvedValue([makeConversation()])
    getMessages.mockResolvedValue([])
    sendMessage.mockRejectedValue(Object.assign(new Error('expired'), {
      status: 403,
      data: { detail: 'Your contact access has expired.', code: 'contact_access_expired' },
    }))

    renderPage()
    await userEvent.click(await screen.findByText('Buyer B'))

    const input = await screen.findByLabelText('Message')
    await userEvent.type(input, 'Hello?')
    await userEvent.click(screen.getByLabelText('Send message'))

    expect((await screen.findAllByText('Contact access expired')).length).toBeGreaterThan(0)
    expect(screen.queryByLabelText('Message')).not.toBeInTheDocument()
  })
})

describe('ChatApp list error recovery', () => {
  it('clears a stale list error after a successful silent poll', async () => {
    vi.useFakeTimers()
    try {
      listConversations.mockRejectedValueOnce(new Error('Network down'))
      listConversations.mockResolvedValue([makeConversation()])

      renderPage()
      await act(async () => { await vi.advanceTimersByTimeAsync(0) })

      expect(screen.getByText('Network down')).toBeInTheDocument()

      // The 20s list poll is silent: it must clear the stale error screen.
      await act(async () => { await vi.advanceTimersByTimeAsync(20_000) })

      expect(screen.queryByText('Network down')).not.toBeInTheDocument()
      expect(screen.getByText('Buyer B')).toBeInTheDocument()
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('ChatApp conversation switching', () => {
  const convOne = makeConversation({ id: 1, buyer_name: 'Buyer B' })
  const convTwo = makeConversation({
    id: 2,
    buyer_name: 'Buyer C',
    last_message: { id: 20, content: 'Other thread', created_at: NOW },
  })

  function message(id, content) {
    return {
      id,
      conversation: id > 20 ? 2 : 1,
      sender: 'buyer@example.com',
      content,
      created_at: NOW,
      is_read: true,
    }
  }

  it('clears the previous thread immediately when switching conversations', async () => {
    listConversations.mockResolvedValue([convOne, convTwo])
    let resolveSecond
    getMessages.mockImplementation((id) => {
      if (id === 1) return Promise.resolve([message(11, 'Old thread message')])
      return new Promise((resolve) => { resolveSecond = resolve })
    })

    renderPage()
    await userEvent.click(await screen.findByText('Buyer B'))
    expect(await screen.findByText('Old thread message')).toBeInTheDocument()

    await userEvent.click(screen.getByText('Buyer C'))

    // The new thread's fetch has not resolved yet, so only a cleared thread is
    // acceptable — never the previous conversation's messages.
    expect(screen.queryByText('Old thread message')).not.toBeInTheDocument()

    await act(async () => { resolveSecond([message(21, 'New thread message')]) })
    expect(await screen.findByText('New thread message')).toBeInTheDocument()
  })

  it('ignores a slow response from the conversation the user left', async () => {
    listConversations.mockResolvedValue([convOne, convTwo])
    let resolveFirst
    getMessages.mockImplementation((id) => {
      if (id === 1) return new Promise((resolve) => { resolveFirst = resolve })
      return Promise.resolve([message(21, 'New thread message')])
    })

    renderPage()
    await userEvent.click(await screen.findByText('Buyer B'))
    await userEvent.click(await screen.findByText('Buyer C'))

    expect(await screen.findByText('New thread message')).toBeInTheDocument()

    await act(async () => { resolveFirst([message(11, 'Stale thread message')]) })

    expect(screen.queryByText('Stale thread message')).not.toBeInTheDocument()
    expect(screen.getByText('New thread message')).toBeInTheDocument()
  })

  it('keeps the new thread usable and untouched by a send started in the old one', async () => {
    listConversations.mockResolvedValue([convOne, convTwo])
    let resolveSend
    sendMessage.mockImplementation(() => new Promise((resolve) => { resolveSend = resolve }))
    getMessages.mockImplementation((id) => Promise.resolve(
      id === 1 ? [message(11, 'Old thread message')] : [message(21, 'New thread message')],
    ))

    renderPage()
    await userEvent.click(await screen.findByText('Buyer B'))
    const input = await screen.findByLabelText('Message')
    await userEvent.type(input, 'Sent from thread one')
    await userEvent.click(screen.getByLabelText('Send message'))
    await waitFor(() => {
      expect(sendMessage).toHaveBeenCalledWith(1, { content: 'Sent from thread one' })
    })

    await userEvent.click(screen.getByText('Buyer C'))
    expect(await screen.findByText('New thread message')).toBeInTheDocument()
    const thread = screen.getByRole('main')
    expect(within(thread).queryByText('Sent from thread one')).not.toBeInTheDocument()

    // A send still in flight in the previous thread must not lock this composer.
    await userEvent.type(screen.getByLabelText('Message'), 'Draft for thread two')
    expect(screen.getByLabelText('Send message')).not.toBeDisabled()

    await act(async () => { resolveSend({}) })

    expect(within(thread).queryByText('Sent from thread one')).not.toBeInTheDocument()
    expect(screen.getByText('New thread message')).toBeInTheDocument()
  })

  it('does not let a slow poll overwrite a newer message in the same thread', async () => {
    vi.useFakeTimers()
    try {
      listConversations.mockResolvedValue([convOne])
      let resolveStalePoll
      getMessages
        .mockResolvedValueOnce([message(11, 'Old thread message')])
        .mockImplementationOnce(() => new Promise((resolve) => { resolveStalePoll = resolve }))
        .mockResolvedValueOnce([message(11, 'Old thread message'), message(12, 'Fresh message')])

      renderPage()
      await act(async () => { await vi.advanceTimersByTimeAsync(0) })

      fireEvent.click(screen.getByText('Buyer B'))
      await act(async () => { await vi.advanceTimersByTimeAsync(0) })
      expect(screen.getByText('Old thread message')).toBeInTheDocument()

      // The poll spots a newer last_message and starts a slow message load.
      await act(async () => { await vi.advanceTimersByTimeAsync(5_000) })
      expect(resolveStalePoll).toBeTypeOf('function')

      // A send completes and loads the newer thread before that poll resolves.
      fireEvent.change(screen.getByLabelText('Message'), { target: { value: 'Fresh message' } })
      await act(async () => { fireEvent.click(screen.getByLabelText('Send message')) })
      const thread = screen.getByRole('main')
      expect(within(thread).getByText('Fresh message')).toBeInTheDocument()

      // The stale poll payload must not roll the thread back.
      await act(async () => { resolveStalePoll([message(11, 'Old thread message')]) })
      expect(within(thread).getByText('Fresh message')).toBeInTheDocument()
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('ChatApp previews and composer limits', () => {
  it('labels an attachment-only last message instead of saying there are none', async () => {
    listConversations.mockResolvedValue([
      makeConversation({
        last_message: {
          id: 11,
          content: '',
          attachment: '/api/messages/attachments/11/?token=signed',
          created_at: NOW,
        },
      }),
    ])

    renderPage()

    expect(await screen.findByText('Sent an attachment')).toBeInTheDocument()
    expect(screen.queryByText('No messages yet')).not.toBeInTheDocument()
  })

  it('caps the composer at the same 1000 characters as the API', async () => {
    listConversations.mockResolvedValue([makeConversation()])

    renderPage()
    await userEvent.click(await screen.findByText('Buyer B'))

    const input = await screen.findByLabelText('Message')
    expect(input).toHaveAttribute('maxLength', '1000')
  })

  it('does not guess the other party while the viewer email is unknown', async () => {
    mockUser = { email: '', is_buyer: true, is_seller: false }
    listConversations.mockResolvedValue([makeConversation()])

    renderPage()

    // The row must render a neutral placeholder, never the buyer or seller.
    expect((await screen.findAllByText('—')).length).toBeGreaterThan(0)
    expect(screen.queryByText('Buyer B')).not.toBeInTheDocument()
    expect(screen.queryByText('Seller S')).not.toBeInTheDocument()
  })
})

describe('ChatApp presence heartbeat', () => {
  function setVisibility(state) {
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => state,
    })
  }

  it('stops sending heartbeats while the tab is hidden', async () => {
    vi.useFakeTimers()
    try {
      listConversations.mockResolvedValue([makeConversation()])

      renderPage()
      await act(async () => { await vi.advanceTimersByTimeAsync(0) })
      expect(heartbeat).toHaveBeenCalledTimes(1)

      // Background tabs must not keep last_seen_at fresh.
      setVisibility('hidden')
      await act(async () => { await vi.advanceTimersByTimeAsync(30_000) })
      expect(heartbeat).toHaveBeenCalledTimes(1)

      // Foreground again: the next tick heartbeats as usual.
      setVisibility('visible')
      await act(async () => { await vi.advanceTimersByTimeAsync(30_000) })
      expect(heartbeat).toHaveBeenCalledTimes(2)
    } finally {
      delete document.visibilityState
      vi.useRealTimers()
    }
  })
})

describe('ChatApp accept/reject in-flight guard', () => {
  const pending = makeConversation({
    status: 'pending',
    buyer: 'buyer@example.com',
    seller: 'seller@example.com',
  })

  function renderPendingBuyer() {
    mockUser = { email: 'buyer@example.com', is_buyer: true, is_seller: false }
    listConversations.mockResolvedValue([pending])
    getMessages.mockResolvedValue([
      { id: 1, sender: 'seller@example.com', content: 'Opening message', created_at: NOW },
    ])
    // After accepting, the server reports the thread as active.
    getConversation.mockResolvedValue({ ...pending, status: 'active' })
    return renderPage()
  }

  it('sends one accept request when Accept is clicked twice', async () => {
    renderPendingBuyer()
    await userEvent.click(await screen.findByText('Seller S'))

    let resolveAccept
    acceptConversation.mockImplementation(() => new Promise((resolve) => { resolveAccept = resolve }))

    const buttons = await screen.findAllByRole('button', { name: 'Accept' })
    act(() => {
      fireEvent.click(buttons[0])
      fireEvent.click(buttons[0])
    })

    expect(acceptConversation).toHaveBeenCalledTimes(1)
    expect(screen.getAllByRole('button', { name: 'Accept' }).every((button) => button.disabled)).toBe(true)

    await act(async () => { resolveAccept({ status: 'active' }) })
    await waitFor(() => {
      expect(screen.queryByText('Message request')).not.toBeInTheDocument()
    })
    expect(acceptConversation).toHaveBeenCalledTimes(1)
  })

  it('resyncs silently when the request was already decided elsewhere', async () => {
    renderPendingBuyer()
    await userEvent.click(await screen.findByText('Seller S'))

    // Another tab/device accepted first: the server now 404s this decision.
    acceptConversation.mockRejectedValue(Object.assign(new Error('Not found'), { status: 404 }))

    const [accept] = await screen.findAllByRole('button', { name: 'Accept' })
    await userEvent.click(accept)

    await waitFor(() => {
      expect(screen.queryByText('Message request')).not.toBeInTheDocument()
    })
    // The stale 404 must not surface as a user-facing failure.
    expect(screen.queryByText('Could not accept this request.')).not.toBeInTheDocument()
  })

  it('sends one reject request when Reject is clicked twice', async () => {
    renderPendingBuyer()
    await userEvent.click(await screen.findByText('Seller S'))

    let resolveReject
    rejectConversation.mockImplementation(() => new Promise((resolve) => { resolveReject = resolve }))

    const buttons = await screen.findAllByRole('button', { name: 'Reject' })
    act(() => {
      fireEvent.click(buttons[0])
      fireEvent.click(buttons[0])
    })

    expect(rejectConversation).toHaveBeenCalledTimes(1)
    expect(screen.getAllByRole('button', { name: 'Reject' }).every((button) => button.disabled)).toBe(true)

    await act(async () => { resolveReject({ status: 'rejected', rejection_count: 1 }) })
    await waitFor(() => {
      expect(screen.getByText('You rejected this request.')).toBeInTheDocument()
    })
    expect(rejectConversation).toHaveBeenCalledTimes(1)
  })
})

describe('ChatApp conversation deep links', () => {
  it('opens a thread that is not on the first list page', async () => {
    const loaded = makeConversation({ id: 1, buyer_name: 'Buyer B' })
    const linked = makeConversation({
      id: 77,
      buyer_name: 'Buyer Z',
      last_message: { id: 70, content: 'From page two', created_at: NOW },
    })
    listConversations.mockResolvedValue([loaded])
    getConversation.mockResolvedValue(linked)
    getMessages.mockResolvedValue([
      { id: 70, sender: 'buyer@example.com', content: 'From page two', created_at: NOW },
    ])

    render(
      <MemoryRouter initialEntries={[{ pathname: '/chat', state: { openConversationId: 77 } }]}>
        <ChatAppPage />
      </MemoryRouter>,
    )

    expect((await screen.findAllByText('Buyer Z')).length).toBeGreaterThan(0)
    await waitFor(() => expect(getMessages).toHaveBeenCalledWith(77))
    expect((await screen.findAllByText('From page two')).length).toBeGreaterThan(0)
  })
})

describe('ChatApp deep-link conversation creation', () => {
  function renderDeepLink(state) {
    return render(
      <MemoryRouter initialEntries={[{ pathname: '/chat', state }]}>
        <ChatAppPage />
      </MemoryRouter>,
    )
  }

  it('shows the creation error outside the thread and retries the request', async () => {
    listConversations.mockResolvedValue([])
    createConversation.mockRejectedValueOnce(Object.assign(new Error('Insufficient funds'), {
      status: 400,
      data: { wallet: 'Please fund your wallet to contact buyers.' },
    }))

    renderDeepLink({ buyerRequestId: 7, demandTitle: 'Used iPhone 13' })

    // The failure happens before a conversation is selected, so the error must
    // be visible on the empty state rather than only inside a thread.
    expect(await screen.findByText('Could not start this conversation')).toBeInTheDocument()
    expect(screen.getByText('Please fund your wallet to contact buyers.')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: /Retry/ }))

    await waitFor(() => expect(createConversation).toHaveBeenCalledTimes(2))
  })

  it('offers renewal in the empty state when creation fails for expired access', async () => {
    getContactAccess.mockResolvedValue({ has_access: false, fee: '500', duration_days: 3 })
    listConversations.mockResolvedValue([])
    createConversation.mockRejectedValueOnce(Object.assign(new Error('expired'), {
      status: 403,
      data: {
        detail: 'Your contact access has expired. Please renew to continue messaging.',
        code: 'contact_access_expired',
      },
    }))

    renderDeepLink({ buyerRequestId: 8, demandTitle: 'Used iPhone 13' })

    expect(await screen.findByText('Could not start this conversation')).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: /Renew access/ }).length).toBeGreaterThan(0)
  })
})
