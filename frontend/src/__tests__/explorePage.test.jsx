import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'

const explore = vi.hoisted(() => vi.fn())
const section = vi.hoisted(() => vi.fn())
const toggleFollow = vi.hoisted(() => vi.fn())
const listCategories = vi.hoisted(() => vi.fn())
const appState = vi.hoisted(() => ({
  isBuyer: true,
  isSeller: false,
  discoveryFlags: { stories_enabled: true },
}))

vi.mock('../services', () => ({
  discoveryService: {
    explore,
    section,
    trackEvents: vi.fn().mockResolvedValue({ recorded: 1 }),
  },
  categoryService: { list: listCategories },
  followService: { toggle: toggleFollow },
}))

vi.mock('../context/AppContext', () => ({
  useApp: () => appState,
}))

vi.mock('../components/Stories', () => ({
  StoryTray: () => <div data-testid="explore-story-tray" />,
}))

import ExplorePage from '../pages/Explore'

const demand = (id, overrides = {}) => ({
  id,
  buyer_id: 10 + id,
  buyer_name: `Buyer ${id}`,
  buyer_avatar: null,
  buyer_is_following: false,
  buyer_can_follow: true,
  title: `Demand ${id}`,
  description: 'Looking for supplies',
  budget: '250.00',
  quantity: 2,
  location: 'Lagos, NG',
  category: 1,
  category_name: 'Electronics',
  urgency: 'high',
  status: 'open',
  images: [],
  offer_count: 1,
  total_views: 12,
  is_public: true,
  has_new_offers: false,
  created_at: '2026-11-19T08:00:00Z',
  ...overrides,
})

const OVERVIEW = {
  location: 'Lagos',
  locations: [{ name: 'Lagos, NG', count: 4 }],
  categories: [
    { id: 2, name: 'Furniture', slug: 'furniture', count: 1 },
    { id: 1, name: 'Electronics', slug: 'electronics', count: 3 },
  ],
  trending: [demand(1)],
  near_you: [demand(2)],
  recommended: [demand(3)],
  recent: [demand(4)],
  diverse: [demand(5)],
}

function renderPage() {
  return render(
    <MemoryRouter initialEntries={['/explore']}>
      <Routes>
        <Route path="/explore" element={<ExplorePage />} />
      </Routes>
    </MemoryRouter>,
  )
}

describe('Explore page', () => {
  beforeEach(() => {
    explore.mockReset().mockResolvedValue(OVERVIEW)
    section.mockReset().mockResolvedValue({ count: 1, results: [demand(9)] })
    listCategories.mockReset().mockResolvedValue([
      { id: 1, name: 'Electronics', slug: 'electronics', parent: null, description: 'Devices and gadgets', icon: '' },
      { id: 2, name: 'Furniture', slug: 'furniture', parent: null, description: 'Home furniture', icon: '' },
    ])
    toggleFollow.mockReset().mockResolvedValue({ following: true })
    appState.isBuyer = true
    appState.isSeller = false
    appState.discoveryFlags = { stories_enabled: true }
  })

  it('renders the discovery sections from the overview payload', async () => {
    renderPage()

    expect(document.querySelector('.page-left.ex-page')).toBeInTheDocument()
    expect(await screen.findByText('Trending Demands')).toBeInTheDocument()
    expect(screen.getByText('Demands Near You')).toBeInTheDocument()
    expect(screen.getByText('Recommended Demands')).toBeInTheDocument()
    expect(screen.getByText('Diverse Discovery')).toBeInTheDocument()
    expect(screen.getByText('Recently Published')).toBeInTheDocument()
    expect(screen.getByText('Demand 1')).toBeInTheDocument()
  })

  it('shows categories alphabetically and ranks popular categories by demand count', async () => {
    const { container } = renderPage()

    await screen.findByText('Browse categories')
    const roots = container.querySelectorAll('.ex-category-root-grid > [data-category-root]')

    expect(roots[0]).toHaveTextContent('Electronics')
    expect(roots[1]).toHaveTextContent('Furniture')
    expect(container.querySelector('.ex-category-popular-grid .ex-category-select'))
      .toHaveTextContent('Electronics')
  })

  it('leads sellers with business-fit recommendations', async () => {
    appState.isSeller = true
    appState.isBuyer = false
    renderPage()

    expect(await screen.findByText('Recommended Opportunities')).toBeInTheDocument()
    expect(screen.queryByText('Recommended Demands')).not.toBeInTheDocument()
    expect(document.querySelector('.ex-section-title')).toHaveTextContent('Recommended Opportunities')
  })

  it('shows Stories to buyers but not sellers, and respects the Stories feature flag', async () => {
    const { unmount } = renderPage()
    expect(await screen.findByTestId('explore-story-tray')).toBeInTheDocument()

    unmount()
    appState.isBuyer = false
    appState.isSeller = true
    renderPage()
    await screen.findByText('Trending Demands')
    expect(screen.queryByTestId('explore-story-tray')).not.toBeInTheDocument()

    appState.isBuyer = true
    appState.isSeller = false
    appState.discoveryFlags = { stories_enabled: false }
    const buyerWithStoriesDisabled = renderPage()
    await screen.findByText('Trending Demands')
    expect(screen.queryByTestId('explore-story-tray')).not.toBeInTheDocument()
    buyerWithStoriesDisabled.unmount()
  })

  it('hides Follow from buyers and shows it to sellers', async () => {
    const { unmount } = renderPage()
    await screen.findByText('Demand 1')
    expect(screen.queryByRole('button', { name: /^follow$/i })).not.toBeInTheDocument()

    unmount()
    appState.isSeller = true
    renderPage()
    await screen.findByText('Demand 1')
    expect(screen.getAllByRole('button', { name: /^follow$/i }).length).toBeGreaterThan(0)
  })

  it('hides Follow for sellers with no completed order with the buyer', async () => {
    appState.isSeller = true
    explore.mockResolvedValue({
      ...OVERVIEW,
      trending: [demand(1, { buyer_can_follow: false })],
      near_you: [],
      recommended: [],
      recent: [],
      diverse: [],
    })
    renderPage()

    await screen.findByText('Demand 1')
    expect(screen.queryByRole('button', { name: /^follow$/i })).not.toBeInTheDocument()
  })

  it('shows a safe unavailable state when Explore is disabled', async () => {
    explore.mockResolvedValue({
      enabled: false,
      sections: [],
      locations: [],
      categories: [],
      trending: [],
      near_you: [],
      recommended: [],
      recent: [],
      diverse: [],
    })
    renderPage()

    expect(await screen.findByText('Explore is unavailable')).toBeInTheDocument()
    expect(screen.getByText(/Feed and buyer demands are unaffected/i)).toBeInTheDocument()
    expect(screen.queryByText('Trending Demands')).not.toBeInTheDocument()
  })

  it('opens a category as a paginated section', async () => {
    renderPage()
    await screen.findByText('Browse categories')
    await userEvent.click(document.querySelector('.ex-category-popular-grid .ex-category-select'))

    await waitFor(() => {
      expect(section).toHaveBeenCalledWith(
        'recent',
        expect.objectContaining({ category: '1' }),
      )
    })
    expect(await screen.findByText('Demand 9')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /back to explore/i })).toBeInTheDocument()
  })
})
