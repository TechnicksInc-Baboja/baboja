// Regression: the "N New Demands" banner never appeared with the backend on
// when an older demand was approved later, because the poll only watched the
// newest demand by `created_at`. It also incremented forever for the same ID.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, act } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

const listDemands = vi.hoisted(() => vi.fn())
const appState = vi.hoisted(() => ({
  isBuyer: true,
  isSeller: false,
  user: { id: 7 },
}))

vi.mock('../services', () => ({
  buyerRequestService: { list: listDemands },
  categoryService: { list: vi.fn().mockResolvedValue([]) },
  discoveryService: { feed: listDemands, trackEvents: vi.fn().mockResolvedValue({ recorded: 1 }) },
  walletService: { getContactAccess: vi.fn(), payContactFee: vi.fn() },
}))

vi.mock('../context/AppContext', () => ({
  useApp: () => ({
    ...appState,
    refreshUser: vi.fn(),
  }),
}))

// Lightweight stand-in for the feed: keeps the real banner contract
// (newCount + onLoadNew) without the heavy card tree.
vi.mock('../components/DemandFeed', () => ({
  ComingSoonModal: () => null,
  DemandFeed: ({ demands, newCount, onLoadNew }) => (
    <div>
      {newCount > 0 && (
        <button onClick={onLoadNew}>
          {newCount} New Demand{newCount !== 1 ? 's' : ''}
        </button>
      )}
      <ul>
        {demands.map((d) => (
          <li key={d.id}>{d.title}</li>
        ))}
      </ul>
    </div>
  ),
}))

import AllDemands from '../pages/AllDemands/AllDemandsContent'

const EXISTING_NEWEST = {
  id: 81,
  title: 'books',
  updated_at: '2026-07-11T14:07:48.932Z',
  images: [],
  offer_count: 0,
}
const EXISTING_OLDER = {
  id: 68,
  title: 'Old demand',
  updated_at: '2026-07-04T07:20:57.328Z',
  images: [],
  offer_count: 0,
}
const JUST_APPROVED = {
  id: 70,
  title: 'Newly approved demand',
  updated_at: '2026-11-12T09:00:00.000Z',
  images: [],
  offer_count: 0,
}
const OWN_JUST_APPROVED = {
  ...JUST_APPROVED,
  id: 72,
  title: 'My newly approved demand',
  buyer_id: 7,
  moderation_status: 'approved',
}
const OWN_PENDING = {
  ...JUST_APPROVED,
  id: 74,
  title: 'My pending demand',
  buyer_id: 7,
  moderation_status: 'pending_review',
}
const OTHER_JUST_APPROVED = {
  ...JUST_APPROVED,
  id: 73,
  title: "Another buyer's new demand",
  buyer_id: 8,
}

class FakeIntersectionObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}

async function renderPage() {
  render(
    <MemoryRouter>
      <AllDemands />
    </MemoryRouter>,
  )
  // Flush the initial list request.
  await act(async () => {})
}

async function advancePoll() {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(15000)
  })
}

describe('AllDemands — new demand banner', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.stubGlobal('IntersectionObserver', FakeIntersectionObserver)
    listDemands.mockReset()
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('polls by -updated_at and counts a newly approved older demand once', async () => {
    listDemands.mockImplementation((params) => {
      if (params?.ordering === '-updated_at') {
        return Promise.resolve({ results: [JUST_APPROVED, EXISTING_NEWEST, EXISTING_OLDER] })
      }
      return Promise.resolve({ results: [EXISTING_NEWEST, EXISTING_OLDER] })
    })

    await renderPage()
    expect(screen.getByText('books')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /New Demand/i })).toBeNull()

    await advancePoll()

    expect(screen.getByRole('button', { name: '1 New Demand' })).toBeInTheDocument()
    const pollCall = listDemands.mock.calls.find(([p]) => p.ordering === '-updated_at')
    expect(pollCall).toBeTruthy()

    // A second poll with the same result must not double-count.
    await advancePoll()
    expect(screen.getByRole('button', { name: '1 New Demand' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /2 New Demands/i })).toBeNull()

    // Clicking merges the exact fresh demand and clears the banner.
    fireEvent.click(screen.getByRole('button', { name: '1 New Demand' }))
    expect(screen.getByText('Newly approved demand')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /New Demand/i })).toBeNull()
  })

  it('does not show the banner when the poll returns only known demands', async () => {
    listDemands.mockImplementation((params) => {
      if (params?.ordering === '-updated_at') {
        return Promise.resolve({ results: [EXISTING_NEWEST, EXISTING_OLDER] })
      }
      return Promise.resolve({ results: [EXISTING_NEWEST, EXISTING_OLDER] })
    })

    await renderPage()
    await advancePoll()

    expect(screen.queryByRole('button', { name: /New Demand/i })).toBeNull()
  })

  it("shows the buyer's newly approved request automatically", async () => {
    const newestAlreadyKnown = {
      ...EXISTING_NEWEST,
      updated_at: '2026-11-20T14:07:48.932Z',
    }
    const ownerApprovedEarlier = {
      ...OWN_JUST_APPROVED,
      updated_at: '2026-11-12T09:00:00.000Z',
    }
    const otherApprovedLater = {
      ...OTHER_JUST_APPROVED,
      updated_at: '2026-11-21T09:00:00.000Z',
    }
    listDemands.mockImplementation((params) => {
      if (params?.ordering === '-updated_at') {
        return Promise.resolve({ results: [otherApprovedLater, newestAlreadyKnown, ownerApprovedEarlier, OWN_PENDING] })
      }
      return Promise.resolve({ results: [newestAlreadyKnown] })
    })

    await renderPage()
    await advancePoll()

    expect(screen.getByText('My newly approved demand')).toBeInTheDocument()
    expect(screen.queryByText('My pending demand')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: '1 New Demand' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '1 New Demand' }))
    expect(screen.getByText("Another buyer's new demand")).toBeInTheDocument()
  })
})
