// Section 10: the feed must present the buyer and seller experiences
// differently, and an API failure must surface an error rather than
// fabricated sample demands.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'

const feedMock = vi.hoisted(() => vi.fn())
const listCategories = vi.hoisted(() => vi.fn())
const appState = vi.hoisted(() => ({
  isSeller: false,
  isBuyer: false,
  isAuthenticated: true,
  user: { id: 7 },
}))

vi.mock('../services', () => ({
  buyerRequestService: { list: vi.fn().mockResolvedValue({ results: [] }) },
  categoryService: { list: listCategories },
  discoveryService: {
    feed: feedMock,
    categories: vi.fn().mockResolvedValue([]),
    locations: vi.fn().mockResolvedValue([]),
    trackEvents: vi.fn().mockResolvedValue({ recorded: 1 }),
  },
  walletService: { getContactAccess: vi.fn(), payContactFee: vi.fn() },
  followService: { toggle: vi.fn() },
}))

vi.mock('../context/AppContext', () => ({
  useApp: () => ({
    ...appState,
    refreshUser: vi.fn(),
  }),
}))

vi.mock('../components/DemandFeed', () => ({
  ComingSoonModal: () => null,
  DemandFeed: ({ demands, onOffer, offerLabel }) => (
    <ul>
      {demands.map((demand) => (
        <li key={demand.id}>
          {demand.title}
          {onOffer && <button onClick={() => onOffer(demand.id)}>{offerLabel}</button>}
        </li>
      ))}
    </ul>
  ),
}))

vi.mock('../components/Stories', () => ({ StoryTray: () => null }))

import AllDemands from '../pages/AllDemands/AllDemandsContent'

class FakeIntersectionObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}

function LocationProbe() {
  const location = useLocation()
  return <div data-testid="location">{location.pathname}{location.search}|{location.state?.from ?? ''}</div>
}

function renderPage() {
  return render(
    <MemoryRouter initialEntries={['/']}>
      <Routes>
        <Route path="/" element={<AllDemands />} />
        <Route path="/login" element={<LocationProbe />} />
        <Route path="/offers/create" element={<div>Offer form</div>} />
      </Routes>
    </MemoryRouter>,
  )
}

describe('AllDemands - role-aware feed', () => {
  beforeEach(() => {
    vi.stubGlobal('IntersectionObserver', FakeIntersectionObserver)
    feedMock.mockReset()
    listCategories.mockReset().mockResolvedValue([])
    appState.isBuyer = false
    appState.isSeller = false
    appState.isAuthenticated = true
    appState.user = { id: 7 }
    feedMock.mockResolvedValue({
      count: 1,
      results: [{ id: 1, title: 'Open demand', updated_at: new Date().toISOString(), images: [] }],
    })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('shows the buyer experience and requests the ranked For You tab', async () => {
    appState.isSeller = false
    renderPage()

    expect(await screen.findByText('Demand Feed')).toBeInTheDocument()
    await waitFor(() => {
      expect(feedMock).toHaveBeenCalledWith(expect.objectContaining({ tab: 'for-you' }))
    })
    expect(await screen.findByText('Open demand')).toBeInTheDocument()
    expect(feedMock.mock.calls[0][0]).not.toHaveProperty('shuffle')
  })

  it('shows the seller opportunity experience', async () => {
    appState.isSeller = true
    renderPage()

    expect(await screen.findByText('Buyer Opportunities')).toBeInTheDocument()
    expect(screen.getByText(/eligibility checks and the existing offer workflow are unchanged/i))
      .toBeInTheDocument()
  })

  it('applies a parent category selected in the mobile filter sheet', async () => {
    listCategories.mockResolvedValue([
      { id: 20, name: 'Jobs', slug: 'jobs', parent: null },
      { id: 21, name: 'Full-Time Jobs', slug: 'jobs-full-time-jobs', parent: 20 },
    ])
    renderPage()

    fireEvent.click(await screen.findByRole('button', { name: 'Filters' }))
    await screen.findAllByRole('option', { name: 'Jobs / Full-Time Jobs' })
    fireEvent.change(screen.getByLabelText('Category'), { target: { value: '20' } })
    fireEvent.click(screen.getByRole('button', { name: 'Apply Filters' }))

    await waitFor(() => {
      expect(feedMock).toHaveBeenLastCalledWith(expect.objectContaining({ category: '20' }))
    })
  })

  it('sends guests from a feed card to login with the selected offer destination', async () => {
    appState.isAuthenticated = false
    appState.user = null
    renderPage()

    await screen.findByText('Open demand')
    fireEvent.click(screen.getByRole('button', { name: 'Sign in to Offer' }))

    expect(screen.getByTestId('location')).toHaveTextContent('/login|/offers/create?buyer_request=1')
  })

  it('uses one stable valid shuffle seed for guest feed requests', async () => {
    appState.isAuthenticated = false
    appState.user = null
    renderPage()

    await screen.findByText('Open demand')
    const seed = feedMock.mock.calls[0][0].shuffle
    expect(seed).toMatch(/^[A-Za-z0-9_-]{8,64}$/)

    fireEvent.click(screen.getByRole('tab', { name: /Nearby/i }))
    await waitFor(() => {
      expect(feedMock).toHaveBeenLastCalledWith(expect.objectContaining({
        tab: 'nearby',
        shuffle: seed,
      }))
    })
  })

  it('creates a new shuffle seed on a new guest visit', async () => {
    appState.isAuthenticated = false
    appState.user = null
    const firstVisit = renderPage()
    await screen.findByText('Open demand')
    const firstSeed = feedMock.mock.calls[0][0].shuffle
    firstVisit.unmount()

    renderPage()
    await screen.findByText('Open demand')
    expect(feedMock.mock.calls.at(-1)[0].shuffle).not.toBe(firstSeed)
  })

  it('keeps guest Latest requests chronological without a shuffle seed', async () => {
    appState.isAuthenticated = false
    appState.user = null
    renderPage()
    await screen.findByText('Open demand')

    fireEvent.click(screen.getByRole('tab', { name: /Latest/i }))
    await waitFor(() => {
      expect(feedMock).toHaveBeenLastCalledWith(expect.objectContaining({ tab: 'latest' }))
    })
    expect(feedMock.mock.calls.at(-1)[0]).not.toHaveProperty('shuffle')
  })

  it('sends sellers from a feed card directly to the selected offer form', async () => {
    appState.isSeller = true
    renderPage()

    await screen.findByText('Open demand')
    fireEvent.click(screen.getByRole('button', { name: 'Offer' }))

    expect(screen.getByText('Offer form')).toBeInTheDocument()
  })

  it('does not show an Offer action to authenticated buyers', async () => {
    appState.isBuyer = true
    renderPage()

    await screen.findByText('Open demand')

    expect(screen.queryByRole('button', { name: 'Offer' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Sign in to Offer' })).not.toBeInTheDocument()
  })

  it("shows a buyer's approved demand and keeps pending demands hidden", async () => {
    appState.isBuyer = true
    feedMock.mockResolvedValue({
      count: 3,
      results: [
        { id: 2, title: 'My approved request', buyer_id: 7, moderation_status: 'approved', updated_at: new Date().toISOString(), images: [] },
        { id: 3, title: 'My pending request', buyer_id: 7, moderation_status: 'pending_review', updated_at: new Date().toISOString(), images: [] },
        { id: 4, title: 'Another buyer request', buyer_id: 8, moderation_status: 'approved', updated_at: new Date().toISOString(), images: [] },
      ],
    })

    renderPage()

    expect(await screen.findByText('My approved request')).toBeInTheDocument()
    expect(await screen.findByText('Another buyer request')).toBeInTheDocument()
    expect(screen.queryByText('My pending request')).not.toBeInTheDocument()
  })

  it('switches to the Latest tab with an explicit chronological request', async () => {
    appState.isSeller = false
    renderPage()
    await waitFor(() => expect(feedMock).toHaveBeenCalled())

    fireEvent.click(screen.getByRole('tab', { name: /Latest/i }))

    await waitFor(() => {
      expect(feedMock).toHaveBeenLastCalledWith(expect.objectContaining({ tab: 'latest' }))
    })
  })

  it('shows a real error instead of sample demands when the feed fails', async () => {
    appState.isSeller = false
    feedMock.mockRejectedValue(new Error('Service unavailable'))
    renderPage()

    expect(await screen.findByText('Service unavailable')).toBeInTheDocument()
    expect(screen.queryByText(/sample data/i)).toBeNull()
  })

  it('shows the paused state when an administrator disables the feed', async () => {
    appState.isSeller = false
    feedMock.mockResolvedValue({ count: 0, results: [], feed_enabled: false })
    renderPage()

    expect(await screen.findByText('Discovery is paused')).toBeInTheDocument()
    expect(await screen.findByText(/temporarily unavailable/i)).toBeInTheDocument()
    expect(screen.queryByText('No demands found')).toBeNull()
  })
})
