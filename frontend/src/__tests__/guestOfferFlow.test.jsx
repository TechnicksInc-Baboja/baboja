import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'

const session = vi.hoisted(() => ({ current: null }))

vi.mock('../context/AppContext', () => ({
  useApp: () => session.current,
}))

vi.mock('@react-oauth/google', () => ({
  useGoogleLogin: () => vi.fn(),
}))

vi.mock('../services/adminService', () => ({
  adminService: { publicSettings: vi.fn().mockResolvedValue({}) },
}))

import LoginPage from '../pages/Login'
import MarketplaceCard from '../pages/BrowseDemands/MarketplaceCard'
import DemandDetailPreview from '../pages/BrowseDemands/DemandDetailPreview'
import SellerRoute from '../components/SellerRoute'
import ProtectedRoute from '../components/ProtectedRoute'
import DemandFeed from '../components/DemandFeed/DemandFeed'

const DEMAND = {
  id: 7,
  title: 'Ergonomic mesh office chair',
  description: 'Need 12 mesh-back chairs with lumbar support.',
  budget: '450000.00',
  quantity: 12,
  location: 'Lagos, NG',
  category_name: 'Office Furniture',
  status: 'open',
  buyer_name: 'Ada Buyer',
  offer_count: 4,
  created_at: new Date().toISOString(),
  images: [],
}

const GUEST = { isAuthenticated: false, isSeller: false, user: null }
const SELLER = { isAuthenticated: true, isSeller: true, user: { id: 3 } }
const BUYER = { isAuthenticated: true, isSeller: false, user: { id: 4 } }

function LocationProbe() {
  const location = useLocation()
  return (
    <div data-testid="location">
      {location.pathname}{location.search}|{location.state?.from ?? ''}
    </div>
  )
}

function renderRoutes(entry, element) {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <Routes>
        <Route path="/browse" element={element} />
        <Route path="/" element={element} />
        <Route path="/login" element={<LocationProbe />} />
        <Route path="/offers/create" element={<div>Offer form</div>} />
        <Route path="/dashboard" element={<div>Dashboard</div>} />
      </Routes>
    </MemoryRouter>,
  )
}

function renderLogin(from) {
  return render(
    <MemoryRouter initialEntries={[{ pathname: '/login', state: { from } }]}>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/offers/create" element={<div>Offer form</div>} />
        <Route path="/dashboard" element={<div>Dashboard</div>} />
      </Routes>
    </MemoryRouter>,
  )
}

beforeEach(() => {
  session.current = GUEST
})

describe('guest Offer continuation', () => {
  it('renders the guest Offer action on public demand feed cards', async () => {
    const onOffer = vi.fn()
    renderRoutes('/', (
      <DemandFeed
        demands={[DEMAND]}
        loading={false}
        viewMode="list"
        hasMore={false}
        loadingMore={false}
        newCount={0}
        onLoadNew={vi.fn()}
        onViewDetails={vi.fn()}
        onOffer={onOffer}
        offerLabel="Sign in to Offer"
        onSocialAction={vi.fn()}
      />
    ))

    await userEvent.click(screen.getByRole('button', { name: 'Sign in to Offer' }))

    expect(onOffer).toHaveBeenCalledWith(7)
  })

  it('shows a guest Offer action on marketplace cards and preserves the offer destination', async () => {
    renderRoutes('/browse', <MarketplaceCard demand={DEMAND} viewMode="grid" matchScore={80} />)

    await userEvent.click(screen.getByRole('button', { name: 'Sign in to Offer' }))

    expect(screen.getByTestId('location')).toHaveTextContent('/login|/offers/create?buyer_request=7')
  })

  it('shows the same guest action in the demand detail preview', async () => {
    const onClose = vi.fn()
    renderRoutes('/browse', <DemandDetailPreview demand={DEMAND} onClose={onClose} />)

    await userEvent.click(screen.getByRole('button', { name: 'Sign in to Offer' }))

    expect(screen.getByTestId('location')).toHaveTextContent('/login|/offers/create?buyer_request=7')
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('keeps authenticated sellers going directly to the offer form', async () => {
    session.current = SELLER
    renderRoutes('/browse', <MarketplaceCard demand={DEMAND} viewMode="list" matchScore={80} />)

    await userEvent.click(screen.getByRole('button', { name: 'Offer' }))

    expect(screen.getByText('Offer form')).toBeInTheDocument()
  })

  it('preserves direct seller-route links when redirecting a guest to login', () => {
    render(
      <MemoryRouter initialEntries={['/offers/create?buyer_request=7']}>
        <Routes>
          <Route element={<ProtectedRoute />}>
            <Route element={<SellerRoute />}>
              <Route path="/offers/create" element={<div>Offer form</div>} />
            </Route>
          </Route>
          <Route path="/login" element={<LocationProbe />} />
        </Routes>
      </MemoryRouter>,
    )

    expect(screen.getByTestId('location')).toHaveTextContent('/login|/offers/create?buyer_request=7')
  })

  it('resumes the saved offer destination after seller authentication', async () => {
    const view = renderLogin('/offers/create?buyer_request=7')
    session.current = SELLER

    view.rerender(
      <MemoryRouter initialEntries={[{ pathname: '/login', state: { from: '/offers/create?buyer_request=7' } }]}>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/offers/create" element={<div>Offer form</div>} />
          <Route path="/dashboard" element={<div>Dashboard</div>} />
        </Routes>
      </MemoryRouter>,
    )

    expect(await screen.findByText('Offer form')).toBeInTheDocument()
  })

  it('sends authenticated buyers to Dashboard instead of the seller offer form', async () => {
    session.current = BUYER
    renderLogin('/offers/create?buyer_request=7')

    expect(await screen.findByText('Dashboard')).toBeInTheDocument()
  })

  it('rejects external or malformed return destinations', async () => {
    session.current = SELLER
    renderLogin('https://example.com/offers/create')

    expect(await screen.findByText('Dashboard')).toBeInTheDocument()
  })
})
