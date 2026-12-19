import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'

const feed = vi.hoisted(() => vi.fn())
const view = vi.hoisted(() => vi.fn())
const react = vi.hoisted(() => vi.fn())
const unreact = vi.hoisted(() => vi.fn())
const hide = vi.hoisted(() => vi.fn())
const remove = vi.hoisted(() => vi.fn())
const report = vi.hoisted(() => vi.fn())
const create = vi.hoisted(() => vi.fn())
const listDemands = vi.hoisted(() => vi.fn())
const getMyNotificationLogs = vi.hoisted(() => vi.fn())
const appState = vi.hoisted(() => ({
  isAuthenticated: true, isBuyer: false, isSeller: true,
  user: { id: 1, first_name: 'Sam', avatar: null },
}))

vi.mock('../services', () => ({
  storyService: { feed, view, react, unreact, hide, remove, report, create },
  matchingService: { getMyNotificationLogs },
  buyerRequestService: { list: listDemands },
  discoveryService: { trackEvents: vi.fn().mockResolvedValue({ recorded: 1 }) },
}))

vi.mock('../context/AppContext', () => ({
  useApp: () => appState,
}))

import { StoryTray } from '../components/Stories'

const now = Date.now()

const story = (id, overrides = {}) => ({
  id,
  creator_name: `Buyer ${id}`,
  creator_avatar: null,
  creator_is_following: false,
  body: `Story body ${id}`,
  media: [],
  demand: {
    id: 100 + id,
    title: `Demand ${id}`,
    status: 'open',
    status_display: 'Open',
    is_open: true,
    is_available_for_offers: true,
    action_label: 'View demand',
  },
  created_at: new Date(now - 60 * 60 * 1000).toISOString(),
  expires_at: new Date(now + 23 * 60 * 60 * 1000).toISOString(),
  view_count: 0,
  reaction_count: 0,
  my_reaction: null,
  is_viewed: false,
  is_hidden: false,
  is_mine: false,
  is_expired: false,
  ...overrides,
})

function renderTray() {
  return render(
    <MemoryRouter>
      <StoryTray />
    </MemoryRouter>,
  )
}

describe('Story tray and viewer', () => {
  beforeEach(() => {
    feed.mockReset().mockResolvedValue({ results: [story(1)], expiry_hours: 24 })
    view.mockReset().mockResolvedValue({ viewed: true, view_count: 1 })
    react.mockReset().mockResolvedValue({ my_reaction: 'like', reaction_count: 1 })
    unreact.mockReset().mockResolvedValue({ my_reaction: null, reaction_count: 0 })
    hide.mockReset().mockResolvedValue({ hidden: true })
    remove.mockReset().mockResolvedValue(undefined)
    report.mockReset().mockResolvedValue({ id: 1, reason: 'spam', status: 'pending' })
    create.mockReset()
    getMyNotificationLogs.mockReset().mockResolvedValue([{ demand_id: 101 }])
    listDemands.mockReset().mockResolvedValue({
      results: [{ id: 11, title: 'Bulk chairs', status: 'open' }],
    })
    appState.isAuthenticated = true
    appState.isBuyer = false
    appState.isSeller = true
  })

  it('shows sellers a view-only tray and records a view when opened', async () => {
    renderTray()

    expect(await screen.findByText('Buyer')).toBeInTheDocument()
    expect(screen.queryByText('Add story')).not.toBeInTheDocument()
    expect(getMyNotificationLogs).toHaveBeenCalledTimes(1)

    await userEvent.click(screen.getByRole('button', { name: /Buyer/i }))

    expect(await screen.findByText('Story body 1')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /View demand/i })).toBeEnabled()
    await waitFor(() => expect(view).toHaveBeenCalledWith(1))
  })

  it('only shows seller Stories for demands in their matching notification logs', async () => {
    feed.mockResolvedValue({
      results: [
        story(1, { creator_name: 'Ada Buyer' }),
        story(2, { creator_name: 'Bola Buyer' }),
      ],
      expiry_hours: 24,
    })

    renderTray()

    expect(await screen.findByText('Ada')).toBeInTheDocument()
    expect(screen.queryByText('Bola')).not.toBeInTheDocument()
  })

  it('lets a buyer publish a Story tied to their own demand', async () => {
    appState.isBuyer = true
    appState.isSeller = false
    feed.mockResolvedValue({ results: [], expiry_hours: 24 })
    create.mockImplementation(async (formData) => story(50, {
      is_mine: true,
      body: formData.get('body'),
      creator_name: 'Sam',
    }))

    renderTray()
    await userEvent.click(await screen.findByText('Add story'))

    await waitFor(() => expect(listDemands).toHaveBeenCalledWith({ buyer: 'me', page_size: 100 }))
    await screen.findByText(/Bulk chairs/)
    await userEvent.type(screen.getByRole('textbox'), 'Budget updated')
    await userEvent.click(screen.getByRole('button', { name: /Publish Story/i }))

    await waitFor(() => expect(create).toHaveBeenCalledTimes(1))
    const formData = create.mock.calls[0][0]
    expect(formData.get('demand')).toBe('11')
    expect(formData.get('body')).toBe('Budget updated')
    expect(await screen.findByText('Budget updated')).toBeInTheDocument()
  })

  it('hides the tray and composer when Stories are disabled', async () => {
    appState.isBuyer = true
    appState.isSeller = false
    feed.mockResolvedValue({ results: [], enabled: false, expiry_hours: 24 })

    renderTray()

    await waitFor(() => expect(feed).toHaveBeenCalled())
    await waitFor(() => expect(screen.queryByText('Add story')).not.toBeInTheDocument())
    expect(screen.queryByLabelText('Buyer demand Stories')).not.toBeInTheDocument()
  })

  it('shows a retry instead of hiding when Stories fail to load', async () => {
    feed.mockReset()
    feed
      .mockRejectedValueOnce(new Error('Network down'))
      .mockResolvedValue({ results: [story(1)], expiry_hours: 24 })

    renderTray()

    expect(await screen.findByText('Network down')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /try again/i }))

    expect(await screen.findByText('Buyer')).toBeInTheDocument()
    expect(feed).toHaveBeenCalledTimes(2)
  })

  it('lets a buyer retry loading demands in the composer', async () => {
    appState.isBuyer = true
    appState.isSeller = false
    feed.mockResolvedValue({ results: [], expiry_hours: 24 })
    listDemands.mockReset()
    listDemands
      .mockRejectedValueOnce(new Error('Demands offline'))
      .mockResolvedValue({ results: [{ id: 11, title: 'Bulk chairs', status: 'open' }] })

    renderTray()
    await userEvent.click(await screen.findByText('Add story'))

    expect(await screen.findByText('Demands offline')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /try again/i }))

    expect(await screen.findByText(/Bulk chairs/)).toBeInTheDocument()
    expect(listDemands).toHaveBeenCalledTimes(2)
  })

  it('does not promote a demand that is no longer open', async () => {
    getMyNotificationLogs.mockResolvedValue([{ demand_id: 102 }])
    feed.mockResolvedValue({
      results: [story(2, {
        body: 'My demand was fulfilled.',
        demand: {
          id: 102,
          title: 'Demand 2',
          status: 'completed',
          status_display: 'Completed',
          is_open: false,
          is_available_for_offers: false,
          action_label: 'Demand fulfilled',
        },
      })],
      expiry_hours: 24,
    })
    renderTray()

    await userEvent.click(await screen.findByRole('button', { name: /Buyer/i }))
    await screen.findByText('My demand was fulfilled.')

    const action = screen.getByRole('button', { name: /Demand fulfilled/i })
    expect(action).toBeDisabled()
    expect(screen.getByText(/no longer accepting offers/i)).toBeInTheDocument()
  })

  it('records and clears a reaction', async () => {
    renderTray()
    await userEvent.click(await screen.findByRole('button', { name: /Buyer/i }))
    await screen.findByText('Story body 1')

    const like = screen.getByRole('button', { name: /^Like/i })
    await userEvent.click(like)

    await waitFor(() => expect(react).toHaveBeenCalledWith(1, 'like'))
    await waitFor(() => expect(like).toHaveAttribute('aria-pressed', 'true'))

    await userEvent.click(like)
    await waitFor(() => expect(unreact).toHaveBeenCalledWith(1))
  })

  it('hides a Story and removes it from the tray', async () => {
    renderTray()
    await userEvent.click(await screen.findByRole('button', { name: /Buyer/i }))
    await screen.findByText('Story body 1')

    await userEvent.click(screen.getByRole('button', { name: /Hide this Story/i }))

    await waitFor(() => expect(hide).toHaveBeenCalledWith(1))
    await waitFor(() => expect(screen.queryByText('Story body 1')).not.toBeInTheDocument())
  })

  it('submits a report with a reason', async () => {
    renderTray()
    await userEvent.click(await screen.findByRole('button', { name: /Buyer/i }))
    await screen.findByText('Story body 1')

    await userEvent.click(screen.getByRole('button', { name: /Report this Story/i }))
    await userEvent.click(screen.getByRole('button', { name: /^Report$/i }))

    await waitFor(() => expect(report).toHaveBeenCalledWith(1, { reason: 'spam' }))
    expect(await screen.findByText(/Our team will review/i)).toBeInTheDocument()
  })
})
