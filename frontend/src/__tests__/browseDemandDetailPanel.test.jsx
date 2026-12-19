// Browse Demands — detail panel regression tests.
//
// Clicking a demand card must publish the detail into the shared right panel
// (replacing Categories), and closing it must restore Categories. The detail
// must also use the API's real buyer/offer fields instead of the old demo data.
import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import userEvent from '@testing-library/user-event'

const listDemands = vi.hoisted(() => vi.fn())
const listCategories = vi.hoisted(() => vi.fn())
const getMyTrustScore = vi.hoisted(() => vi.fn())

vi.mock('../services', () => ({
  buyerRequestService: { list: listDemands },
  categoryService: { list: listCategories },
  discoveryService: { trackEvents: vi.fn().mockResolvedValue({ recorded: 1 }) },
}))

vi.mock('../services/adminMatchingService', () => ({
  matchingService: { getMyTrustScore },
}))

vi.mock('../context/AppContext', () => ({
  useApp: () => ({
    user: { email: 'seller@example.com' },
    isAuthenticated: true,
    isSeller: true,
  }),
}))

import BrowseDemands from '../pages/BrowseDemands'
import MarketplaceCard from '../pages/BrowseDemands/MarketplaceCard'
import RightPanel from '../components/RightPanel'
import { RightPanelProvider } from '../context/RightPanelContext'

const DEMAND = {
  id: 7,
  title: 'Ergonomic mesh office chair',
  description: 'Need 12 mesh-back chairs with lumbar support.',
  budget: '450000.00',
  quantity: 12,
  unit_of_measurement: 'units',
  location: 'Lagos, NG',
  category_name: 'Office Furniture',
  urgency: 'high',
  status: 'open',
  buyer: 'ada@example.com',
  buyer_name: 'Ada Buyer',
  buyer_avatar: '',
  offer_count: 4,
  created_at: new Date(Date.now() - 3600000).toISOString(),
  images: [],
}

function renderPage() {
  return render(
    <MemoryRouter initialEntries={['/browse']}>
      <RightPanelProvider>
        <BrowseDemands />
        <RightPanel />
      </RightPanelProvider>
    </MemoryRouter>,
  )
}

beforeAll(() => {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: vi.fn().mockImplementation((query) => ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  })

  class Observer {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  window.IntersectionObserver = Observer
  window.ResizeObserver = Observer
  globalThis.IntersectionObserver = Observer
  globalThis.ResizeObserver = Observer
})

beforeEach(() => {
  vi.clearAllMocks()
  listDemands.mockResolvedValue({ results: [DEMAND], count: 1 })
  listCategories.mockResolvedValue({ results: [] })
  getMyTrustScore.mockResolvedValue({ trust_score: 72 })
})

describe('BrowseDemands right-panel detail', () => {
  it('opens the demand detail in the right panel and restores Categories on close', async () => {
    renderPage()

    await userEvent.click(await screen.findByText(DEMAND.title))

    const panel = await waitFor(() => {
      const node = document.querySelector('.page-right.page-right--detail')
      expect(node).not.toBeNull()
      return node
    })

    expect(within(panel).getByText(DEMAND.title)).toBeInTheDocument()
    expect(within(panel).getByText('Ada Buyer')).toBeInTheDocument()
    // Public demand data must never surface the buyer's email address.
    expect(within(panel).queryByText('ada@example.com')).not.toBeInTheDocument()
    expect(within(panel).getByText(DEMAND.description)).toBeInTheDocument()
    expect(within(panel).getByText(/12 units/)).toBeInTheDocument()
    expect(within(panel).getByText(/4 offers/)).toBeInTheDocument()
    expect(within(panel).queryByText('Alex Reyes')).not.toBeInTheDocument()

    await userEvent.click(within(panel).getByLabelText('Close demand details'))

    await waitFor(() => {
      expect(document.querySelector('.page-right--detail')).toBeNull()
    })
    expect(document.querySelector('.page-right .adr-panels')).not.toBeNull()
  })

  it('shows the API offer_count in list cards', () => {
    render(
      <MemoryRouter>
        <MarketplaceCard demand={DEMAND} viewMode="list" matchScore={80} />
      </MemoryRouter>,
    )

    expect(screen.getByText(/4 offers/)).toBeInTheDocument()
  })
})
