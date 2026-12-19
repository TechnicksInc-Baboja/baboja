// Phase 12 · Area 2 — Supplier profile editing
//
// Target: src/pages/Profile/SupplierProfileSection.jsx.
// Editing fields must submit the updated profile through
// authService.updateSellerProfile with the correctly-shaped payload
// (availability, specializations, category_capacities,
// remove_category_capacities) and surface backend errors.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

const updateSellerProfile = vi.hoisted(() => vi.fn())
const listCategories = vi.hoisted(() => vi.fn())

vi.mock('../services', () => ({
  authService: { updateSellerProfile },
}))
vi.mock('../services/categoryService', () => ({
  categoryService: { list: listCategories },
}))

import SupplierProfileSection from '../pages/Profile/SupplierProfileSection'

const CATEGORIES = [
  { id: 1, name: 'Office Furniture' },
  { id: 2, name: 'Electronics' },
]

function renderSection(profile) {
  const onSaved = vi.fn()
  render(<SupplierProfileSection profile={profile} onSaved={onSaved} />)
  return { onSaved }
}

describe('SupplierProfileSection (Area 2 — supplier profile editing)', () => {
  beforeEach(() => {
    updateSellerProfile.mockReset().mockResolvedValue({})
    listCategories.mockReset().mockResolvedValue(CATEGORIES)
  })

  it('submits edited text fields via authService.updateSellerProfile with the right payload', async () => {
    const { onSaved } = renderSection({
      availability: 'busy',
      specializations: [1],
      secondary_categories: [],
      product_specializations: '',
      service_specializations: '',
      customisation_options: '',
      brands_supplied: '',
      operating_state: 'Lagos',
      operating_city: '',
      service_area: '',
      states_served: '',
      cities_served: '',
      delivery_coverage: '',
      supports_nationwide: false,
      max_concurrent_orders: '4',
      capacities: [
        {
          category_id: 2, max_supply_qty: '100', min_order_qty: '5',
          available_qty: '60', supports_partial_fulfilment: true,
          estimated_fulfilment_days: '3',
        },
      ],
    })
    const primaryChips = screen.getByRole('group', { name: 'Primary Categories' })
    expect(await within(primaryChips).findByRole('button', { name: 'Office Furniture' })).toBeInTheDocument()

    const productInput = screen.getByLabelText('Product Specialisations')
    await userEvent.type(productInput, 'ergonomic chairs')

    await userEvent.click(screen.getByRole('button', { name: /Save Supplier Profile/ }))

    await waitFor(() => expect(updateSellerProfile).toHaveBeenCalledTimes(1))
    expect(updateSellerProfile).toHaveBeenCalledWith(expect.objectContaining({
      availability: 'busy',
      specializations: [1],
      product_specializations: 'ergonomic chairs',
      operating_state: 'Lagos',
      max_concurrent_orders: 4, // numeric conversion
      supports_nationwide: false,
      category_capacities: [
        {
          category_id: 2,
          max_supply_qty: 100,
          min_order_qty: 5,
          available_qty: 60,
          supports_partial_fulfilment: true,
          estimated_fulfilment_days: 3,
        },
      ],
      remove_category_capacities: [],
    }))
    expect(onSaved).toHaveBeenCalledTimes(1)
  })

  it('picks up availability and newly-toggled category chips in the payload', async () => {
    renderSection({ availability: 'available' })
    const primaryChips = screen.getByRole('group', { name: 'Primary Categories' })
    expect(await within(primaryChips).findByRole('button', { name: 'Office Furniture' })).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: /^Limited Capacity/ }))
    const secChips = await screen.findByRole('group', { name: 'Secondary Categories' })
    await userEvent.click(within(secChips).getByRole('button', { name: 'Electronics' })) // secondary categories row

    await userEvent.click(screen.getByRole('button', { name: /Save Supplier Profile/ }))

    await waitFor(() => expect(updateSellerProfile).toHaveBeenCalled())
    expect(updateSellerProfile).toHaveBeenLastCalledWith(expect.objectContaining({
      availability: 'limited_capacity',
      secondary_categories: [2],
      specializations: [],
      category_capacities: [],
      remove_category_capacities: [],
    }))
  })

  it('adds a new category capacity row and submits it numbered', async () => {
    renderSection({ availability: 'available', capacities: [] })
    const primaryChips = screen.getByRole('group', { name: 'Primary Categories' })
    expect(await within(primaryChips).findByRole('button', { name: 'Office Furniture' })).toBeInTheDocument()

    const addGrid = document.querySelector('.pf-cap-add-grid')
    const selects = addGrid.querySelectorAll('select')
    const numberInputs = [...addGrid.querySelectorAll('input')]

    await userEvent.selectOptions(selects[0], '1')
    await userEvent.type(numberInputs[0], '50') // max supply
    await userEvent.type(numberInputs[1], '2') // min order
    await userEvent.click(screen.getByRole('button', { name: /Add/ }))

    // The new row shows the category name from the fetched categories.
    expect(await screen.findByText('Office Furniture', { selector: '.pf-cap-row-title' })).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: /Save Supplier Profile/ }))
    await waitFor(() => expect(updateSellerProfile).toHaveBeenCalled())
    expect(updateSellerProfile).toHaveBeenLastCalledWith(expect.objectContaining({
      category_capacities: [
        expect.objectContaining({
          category_id: 1,
          max_supply_qty: 50,
          min_order_qty: 2,
          supports_partial_fulfilment: false,
        }),
      ],
    }))
  })

  it('shows an error message when saving fails', async () => {
    updateSellerProfile.mockRejectedValue({ message: 'max_concurrent_orders: must be positive' })
    renderSection({ availability: 'available' })
    const primaryChips = screen.getByRole('group', { name: 'Primary Categories' })
    expect(await within(primaryChips).findByRole('button', { name: 'Office Furniture' })).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: /Save Supplier Profile/ }))

    const errEl = await screen.findByText(/max_concurrent_orders/)
    expect(errEl).toBeInTheDocument()
  })
})
