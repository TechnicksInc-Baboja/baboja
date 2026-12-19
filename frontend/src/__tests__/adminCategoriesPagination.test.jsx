import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

const listCategories = vi.hoisted(() => vi.fn())

vi.mock('../services/categoryService', () => ({
  categoryService: {
    list: listCategories,
    create: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
    listAttributes: vi.fn(),
    createAttribute: vi.fn(),
    updateAttribute: vi.fn(),
    deleteAttribute: vi.fn(),
  },
}))

import AdminCategories from '../pages/AdminCategories'

const categories = Array.from({ length: 25 }, (_, index) => {
  const number = String(index + 1).padStart(2, '0')
  return {
    id: index + 1,
    name: `Category ${number}`,
    slug: `category-${number}`,
    parent: null,
    description: '',
    display_order: index,
    icon: '',
    image_url: '',
    is_active: true,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  }
})

describe('Admin categories pagination', () => {
  beforeEach(() => {
    listCategories.mockReset().mockResolvedValue(categories)
  })

  it('paginates categories and resets to the first page when searching', async () => {
    render(<AdminCategories />)

    expect(await screen.findByText('Category 01')).toBeInTheDocument()
    expect(screen.getByText('Category 20')).toBeInTheDocument()
    expect(screen.queryByText('Category 21')).not.toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: /Next/i }))
    expect(await screen.findByText('Category 21')).toBeInTheDocument()
    expect(screen.queryByText('Category 01')).not.toBeInTheDocument()

    await userEvent.type(screen.getByPlaceholderText('Search categories…'), 'Category 05')

    expect(await screen.findByText('Category 05')).toBeInTheDocument()
    expect(screen.getByText(/Showing 1–1 of 1/)).toBeInTheDocument()
  })
})
