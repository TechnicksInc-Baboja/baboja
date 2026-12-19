// Phase 12 · Area 9 — Loading states
//
// Target: src/components/DemandFeed/DemandCardSkeleton.tsx and
// src/components/DemandFeed/DemandFeed.tsx (skeletons/spinner while the
// service promise is pending, replaced by content after resolution).
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

const listDemands = vi.hoisted(() => vi.fn())

vi.mock('../services/buyerRequestService', () => ({
  buyerRequestService: { list: listDemands },
}))

import DemandCardSkeleton from '../components/DemandFeed/DemandCardSkeleton'
import DemandFeed from '../components/DemandFeed/DemandFeed'
import DemandCardFooter from '../components/DemandFeed/DemandCardFooter'
import DemandStatusTracker from '../pages/Dashboard/components/DemandStatusTracker'
import { MarketplaceCardSkeleton } from '../components/MarketplaceCard/MarketplaceCard'
import { CategoryRowSkeleton } from '../pages/BrowseDemands/CategoryRow'
import { OwnerPostCardSkeleton } from '../pages/BuyerRequests/OwnerPostCard'

// Minimal hook harness exercising the folder's own useDemands-style
// pattern: skeletons while the promise is pending, content after.
import { useState, useEffect } from 'react'
import { buyerRequestService } from '../services/buyerRequestService'

function FeedWithRealService() {
  const [demands, setDemands] = useState([])
  const [loading, setLoading] = useState(true)
  useEffect(() => {
    buyerRequestService.list().then((res) => {
      setDemands(res.results)
      setLoading(false)
    })
  }, [])
  return (
    <MemoryRouter>
      <DemandFeed
        demands={demands}
        loading={loading}
        viewMode="list"
        onViewDetails={vi.fn()}
        onSocialAction={vi.fn()}
        hasMore={false}
        loadingMore={false}
        newCount={0}
        onLoadNew={vi.fn()}
      />
    </MemoryRouter>
  )
}

describe('Loading states (Area 9)', () => {
  beforeEach(() => {
    listDemands.mockReset()
  })

  it('DemandCardSkeleton renders its shimmer placeholders', () => {
    const { container } = render(<DemandCardSkeleton />)

    const shimmerEls = container.querySelectorAll('.df-skeleton-shimmer')
    expect(shimmerEls.length).toBeGreaterThanOrEqual(5)
    expect(container.querySelector('.df-skeleton-avatar')).toBeInTheDocument()
    expect(container.querySelector('.df-skeleton-image')).toBeInTheDocument()
  })

  it('DemandCardSkeleton mirrors optional seller stats and card actions', () => {
    const { container } = render(
      <DemandCardSkeleton showFollow showMessage showReviews />,
    )

    expect(container.querySelectorAll('.df-footer-stat')).toHaveLength(4)
    expect(container.querySelectorAll('.df-skeleton-footer-action')).toHaveLength(4)
    expect(container.querySelector('.df-skeleton-footer-primary')).toBeInTheDocument()
  })

  it('DemandCardFooter keeps accessible labels when grid controls are icon-only', () => {
    const { container } = render(
      <div className="df-feed df-feed--grid">
        <DemandCardFooter
          totalViews={10}
          offerCount={2}
          onViewDetails={vi.fn()}
          onSocialAction={vi.fn()}
          onFollow={vi.fn()}
          onMessage={vi.fn()}
          onViewBuyerReviews={vi.fn()}
          isSeller
          canFollow
        />
      </div>,
    )

    expect(screen.getByRole('button', { name: 'Follow' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Like' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Repost' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Share' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'View demand details' })).toBeInTheDocument()
    expect(container.querySelector('[aria-label="View demand details"] svg')).toBeInTheDocument()
  })

  it('Marketplace and Browse skeletons use their live grid-card structures', () => {
    const { container } = render(
      <>
        <MarketplaceCardSkeleton viewMode="grid" />
        <CategoryRowSkeleton count={2} isSeller />
      </>,
    )

    expect(container.querySelector('.mpc-card-img-wrapper')).toBeInTheDocument()
    expect(container.querySelector('.mpc-card-body .mpc-card-meta')).toBeInTheDocument()
    expect(container.querySelector('.mpc-card-footer .mpc-card-actions')).toBeInTheDocument()
    expect(container.querySelectorAll('.bd-category-section--skeleton .mc-card--grid')).toHaveLength(2)
    expect(container.querySelector('.bd-category-section--skeleton .mc-img-wrap--grid')).toBeInTheDocument()
    expect(container.querySelector('.bd-category-section--skeleton .mc-grid-footer')).toBeInTheDocument()
    expect(container.querySelectorAll('.bd-category-section--skeleton .mc-skeleton-offer-action')).toHaveLength(2)
  })

  it('OwnerPostCardSkeleton includes desktop and mobile stats layouts', () => {
    const { container } = render(<OwnerPostCardSkeleton />)

    expect(container.querySelectorAll('.opc-stats-grid .opc-stat-item')).toHaveLength(5)
    expect(container.querySelectorAll('.opc-stats-strip .opc-stat-badge')).toHaveLength(5)
    expect(container.querySelectorAll('.opc-actions .opc-skeleton-action')).toHaveLength(4)
  })

  it('DemandFeed shows skeletons while loading and content after', async () => {
    listDemands.mockResolvedValue({
      results: [
        {
          id: 1,
          buyer_id: 2,
          buyer_name: 'Ugo Buyer',
          buyer_avatar: null,
          title: 'Demand number one',
          description: 'desc',
          budget: '2000',
          quantity: null,
          location: 'Lagos',
          category: 1,
          category_name: 'Electronics',
          urgency: 'normal',
          status: 'open',
          images: [],
          offer_count: 2,
          total_views: 20,
          is_public: true,
          has_new_offers: false,
          created_at: new Date().toISOString(),
        },
      ],
    })

    render(<FeedWithRealService />)

    // While the service promise is pending: 4 skeleton cards, no content.
    expect(listDemands).toHaveBeenCalled()
    expect(document.querySelectorAll('.df-skeleton').length).toBe(4)
    expect(screen.queryByText('Demand number one')).not.toBeInTheDocument()

    // After resolution: skeletons gone and all cards render.
    await waitFor(() => {
      expect(document.querySelectorAll('.df-skeleton').length).toBe(0)
    })
    const cards = await screen.findAllByText('Demand number one')
    expect(cards.length).toBeGreaterThan(0)
  })

  it('DemandFeed shows the load-more spinner while fetching the next page', async () => {
    const { rerender } = render(
      <MemoryRouter>
        <DemandFeed
          demands={[{ id: 1, title: 'Existing demand', created_at: new Date().toISOString() }]}
          loading={false}
          viewMode="list"
          onViewDetails={vi.fn()}
          onSocialAction={vi.fn()}
          hasMore={true}
          loadingMore={true}
          newCount={0}
          onLoadNew={vi.fn()}
        />
      </MemoryRouter>,
    )

    expect(screen.getByText('Loading more demands…')).toBeInTheDocument()
    expect(document.querySelector('.df-load-more-spinner')).toBeInTheDocument()

    rerender(
      <MemoryRouter>
        <DemandFeed
          demands={[{ id: 1, title: 'Existing demand', created_at: new Date().toISOString() }]}
          loading={false}
          viewMode="list"
          onViewDetails={vi.fn()}
          onSocialAction={vi.fn()}
          hasMore={true}
          loadingMore={false}
          newCount={0}
          onLoadNew={vi.fn()}
        />
      </MemoryRouter>,
    )
    await waitFor(() => {
      expect(screen.queryByText('Loading more demands…')).not.toBeInTheDocument()
    })
  })

  it('DemandStatusTracker spinner is replaced by the demands list', async () => {
    let resolveList
    listDemands.mockImplementation(
      () => new Promise((res) => { resolveList = res }))
    render(<DemandStatusTracker />)

    expect(screen.getByText('Loading demands…')).toBeInTheDocument()
    expect(document.querySelector('.dst-spin')).toBeInTheDocument()

    resolveList?.({
      results: [
        { id: 9, title: 'Spinner replaced by this demand', status: 'open', buyer_id: 7, created_at: new Date().toISOString() },
      ],
    })
    await screen.findByText('Spinner replaced by this demand')
  })
})
