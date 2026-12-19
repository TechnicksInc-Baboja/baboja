import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import CategoryExplorer from '../components/CategoryExplorer/CategoryExplorer'

const categories = [
  {
    id: 1,
    name: 'Electronics',
    slug: 'electronics',
    parent: null,
    description: 'Devices, computers, and gadgets.',
    icon: '',
    image_url: '',
  },
  {
    id: 2,
    name: 'Phones & Tablets',
    slug: 'phones-tablets',
    parent: 1,
    description: 'Mobile phones and tablet devices.',
    icon: '',
    image_url: '',
  },
  {
    id: 3,
    name: 'Property',
    slug: 'property',
    parent: null,
    description: 'Homes, land, and real estate.',
    icon: '',
    image_url: '',
  },
]

describe('CategoryExplorer', () => {
  it('shows popular categories, an alphabetical hierarchy, and synonym/typo suggestions', async () => {
    const onSelectCategory = vi.fn()
    const { container } = render(
      <CategoryExplorer
        categories={categories}
        popularCategories={[
          { id: 1, count: 4 },
          { id: 2, count: 2 },
          { id: 3, count: 7 },
        ]}
        onSelectCategory={onSelectCategory}
      />,
    )

    expect(container.querySelector('.ex-category-popular-grid .ex-category-select'))
      .toHaveTextContent('Property')
    const roots = container.querySelectorAll('.ex-category-root-grid > [data-category-root]')
    expect(roots[0]).toHaveTextContent('Electronics')
    expect(roots[1]).toHaveTextContent('Property')

    await userEvent.click(screen.getByRole('button', { name: 'Show subcategories for Electronics' }))
    expect(screen.getAllByRole('button', { name: /Phones & Tablets/ }).length).toBeGreaterThan(0)

    await userEvent.type(screen.getByRole('searchbox', { name: 'Search categories' }), 'moble')
    const suggestion = await screen.findByRole('option', { name: /Electronics \/ Phones & Tablets/ })
    expect(suggestion).toBeInTheDocument()
    await userEvent.click(suggestion)

    expect(onSelectCategory).toHaveBeenCalledWith(2)
  })
})
