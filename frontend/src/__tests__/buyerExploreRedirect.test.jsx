import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'

const appState = vi.hoisted(() => ({ isBuyer: false, isSeller: false, initializing: false }))

vi.mock('../context/AppContext', () => ({
  useApp: () => appState,
}))

import BuyerExploreRedirect from '../components/BuyerExploreRedirect'

function renderProtectedPage(path = '/') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route
          path="/"
          element={<BuyerExploreRedirect><p>All Demands</p></BuyerExploreRedirect>}
        />
        <Route path="/browse" element={<BuyerExploreRedirect><p>Browse Demands</p></BuyerExploreRedirect>} />
        <Route path="/explore" element={<p>Explore</p>} />
      </Routes>
    </MemoryRouter>,
  )
}

describe('buyer All Demands access', () => {
  beforeEach(() => {
    appState.isBuyer = false
    appState.isSeller = false
    appState.initializing = false
  })

  it.each(['/', '/browse'])('redirects buyer-only accounts from %s to Explore', (path) => {
    appState.isBuyer = true

    renderProtectedPage(path)

    expect(screen.getByText('Explore')).toBeInTheDocument()
    expect(screen.queryByText(/demands/i)).not.toBeInTheDocument()
  })

  it.each([
    ['guest', '/', false, false, 'All Demands'],
    ['seller', '/browse', false, true, 'Browse Demands'],
    ['dual-role seller', '/browse', true, true, 'Browse Demands'],
  ])('keeps %s access to marketplace demands', (_role, path, isBuyer, isSeller, page) => {
    appState.isBuyer = isBuyer
    appState.isSeller = isSeller

    renderProtectedPage(path)

    expect(screen.getByText(page)).toBeInTheDocument()
  })
})
