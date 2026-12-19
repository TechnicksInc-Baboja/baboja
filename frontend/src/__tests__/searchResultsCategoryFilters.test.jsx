import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'

const searchDemands = vi.hoisted(() => vi.fn())
const listCategories = vi.hoisted(() => vi.fn())

vi.mock('../services/searchService', () => ({
  searchService: { search: searchDemands },
}))

vi.mock('../services', () => ({
  categoryService: { list: listCategories },
  followService: { toggle: vi.fn() },
}))

vi.mock('../context/AppContext', () => ({
  useApp: () => ({ isAuthenticated: false, isSeller: true, user: null }),
}))

import SearchResults from '../pages/SearchResults/SearchResults'

describe('SearchResults category filters', () => {
  beforeEach(() => {
    searchDemands.mockReset().mockResolvedValue([])
    listCategories.mockReset().mockResolvedValue([
      { id: 20, name: 'Jobs', slug: 'jobs', parent: null },
      { id: 21, name: 'Full-Time Jobs', slug: 'jobs-full-time-jobs', parent: 20 },
    ])
  })

  it('uses taxonomy categories and submits the parent ID to search', async () => {
    render(
      <MemoryRouter initialEntries={['/search?q=engineer']}>
        <SearchResults />
      </MemoryRouter>,
    )

    await userEvent.click(screen.getByRole('button', { name: /Filters/ }))
    await userEvent.selectOptions(await screen.findByLabelText('Category'), '20')

    await waitFor(() => expect(searchDemands).toHaveBeenLastCalledWith(
      expect.objectContaining({ category: '20', q: 'engineer' }),
    ))
  })
})
