import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'

const preferences = vi.hoisted(() => vi.fn())
const updatePreferences = vi.hoisted(() => vi.fn())
const resetPreferences = vi.hoisted(() => vi.fn())

vi.mock('../services', () => ({
  discoveryService: { preferences, updatePreferences, resetPreferences },
}))

import RecommendationPreferencesPage from '../pages/RecommendationPreferences'

const SUMMARY = {
  personalisation_enabled: true,
  reset_at: null,
  window_days: 30,
  half_life_days: 14,
  interests: [
    { category_id: 1, name: 'Electronics', score: 6.4 },
    { category_id: 2, name: 'Furniture', score: 2.1 },
  ],
  signals: {
    detail_views: 4,
    saves: 1,
    offers: 0,
    category_selections: 2,
    searches: 3,
  },
}

function renderPage() {
  return render(
    <MemoryRouter>
      <RecommendationPreferencesPage />
    </MemoryRouter>,
  )
}

describe('Recommendation preferences page', () => {
  beforeEach(() => {
    preferences.mockReset().mockResolvedValue(SUMMARY)
    updatePreferences.mockReset().mockImplementation((payload) => Promise.resolve({
      ...SUMMARY,
      ...payload,
    }))
    resetPreferences.mockReset().mockResolvedValue({
      ...SUMMARY,
      reset_at: '2026-11-20T10:00:00Z',
      interests: [],
      signals: { detail_views: 0, saves: 0, offers: 0, category_selections: 0, searches: 0 },
    })
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('shows learned interests and the signals behind them', async () => {
    renderPage()

    expect(await screen.findByText('Electronics')).toBeInTheDocument()
    expect(document.querySelector('.page-left')).toBeInTheDocument()
    expect(document.querySelector('.rp-grid')).toBeInTheDocument()
    expect(screen.getByText('Furniture')).toBeInTheDocument()
    expect(screen.getByText('Demand views')).toBeInTheDocument()
    expect(screen.getByText('Searches')).toBeInTheDocument()
    expect(screen.getByRole('switch')).toHaveAttribute('aria-checked', 'true')
  })

  it('turns personalisation off without deleting anything', async () => {
    renderPage()
    await screen.findByText('Electronics')

    await userEvent.click(screen.getByRole('switch'))

    expect(updatePreferences).toHaveBeenCalledWith({ personalisation_enabled: false })
    await waitFor(() => {
      expect(screen.getByRole('switch')).toHaveAttribute('aria-checked', 'false')
    })
    expect(resetPreferences).not.toHaveBeenCalled()
  })

  it('resets only after confirmation and clears the learned interests', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
    renderPage()
    await screen.findByText('Electronics')

    await userEvent.click(screen.getByRole('button', { name: /reset/i }))
    expect(confirm).toHaveBeenCalled()
    expect(resetPreferences).not.toHaveBeenCalled()

    confirm.mockReturnValue(true)
    await userEvent.click(screen.getByRole('button', { name: /reset/i }))

    expect(resetPreferences).toHaveBeenCalledTimes(1)
    expect(await screen.findByText(/activity cleared/i)).toBeInTheDocument()
    expect(screen.queryByText('Electronics')).not.toBeInTheDocument()
  })
})
