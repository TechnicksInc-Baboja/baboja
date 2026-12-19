// Phase 12 · Area 5 — Offer submission
//
// Target: src/pages/Dashboard/components/OfferSubmissionUI.jsx and
// src/pages/Offers/CreateOffer.jsx. Submitting the offer form must call
// offersService.create with the right payload and show success (or the
// displayed backend error on failure).
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import userEvent from '@testing-library/user-event'

const createOffer = vi.hoisted(() => vi.fn())
const uploadAttachment = vi.hoisted(() => vi.fn())
const getBuyerRequest = vi.hoisted(() => vi.fn())
const listCategories = vi.hoisted(() => vi.fn())

vi.mock('../services/offersService', () => ({
  offersService: { create: createOffer, uploadAttachment },
}))
vi.mock('../services', () => ({
  offersService: { create: createOffer, uploadAttachment },
  buyerRequestService: { getById: getBuyerRequest },
  categoryService: { list: listCategories },
}))

import OfferSubmissionUI from '../pages/Dashboard/components/OfferSubmissionUI'
import CreateOffer from '../pages/Offers/CreateOffer'

const DEMAND = {
  id: 42,
  title: 'Ergonomic office chair – mesh back',
  budget_max: '30000',
}

describe('OfferSubmissionUI (Area 5 — offer submission)', () => {
  beforeEach(() => {
    createOffer.mockReset().mockResolvedValue({ id: 9, price: '250' })
  })

  it('calls offersService.create(demandId, payload) on submit and reports success', async () => {
    const onSuccess = vi.fn()
    render(
      <OfferSubmissionUI demand={DEMAND} onSuccess={onSuccess} onClose={vi.fn()} />,
    )

    // Demand preview is shown.
    expect(screen.getByText('Ergonomic office chair – mesh back')).toBeInTheDocument()
    expect(screen.getByText(/Budget: up to ₦30,000/)).toBeInTheDocument()

    await userEvent.type(screen.getByLabelText(/Your Price/i), '250')
    await userEvent.type(screen.getByLabelText(/Delivery Days/i), '5')
    await userEvent.type(screen.getByLabelText(/Message to Buyer/i), 'I can deliver in 5 days')

    await userEvent.click(screen.getByRole('button', { name: /Submit Offer/ }))

    await waitFor(() => expect(createOffer).toHaveBeenCalledTimes(1))
    expect(createOffer).toHaveBeenCalledWith(42, {
      offered_price: '250.00',
      delivery_days: 5,
      message: 'I can deliver in 5 days',
    })
    await waitFor(() => expect(onSuccess).toHaveBeenCalledTimes(1))
  })

  it('blocks submission without a valid price and does not call the service', async () => {
    render(<OfferSubmissionUI demand={DEMAND} onClose={vi.fn()} />)

    await userEvent.click(screen.getByRole('button', { name: /Submit Offer/ }))

    expect(screen.getByText('Please enter a valid price')).toBeInTheDocument()
    expect(createOffer).not.toHaveBeenCalled()
  })

  it('displays the backend error message when the service rejects', async () => {
    createOffer.mockRejectedValue(
      Object.assign(new Error('Offer price is below the minimum'), { status: 400 }),
    )
    render(<OfferSubmissionUI demand={DEMAND} onClose={vi.fn()} />)

    await userEvent.type(screen.getByLabelText(/Your Price/i), '10')
    await userEvent.click(screen.getByRole('button', { name: /Submit Offer/ }))

    const errorEl = await screen.findByText('Offer price is below the minimum')
    expect(errorEl).toBeInTheDocument()
  })

  it('shows the submitting state while the request is pending', async () => {
    let resolveCreate
    createOffer.mockImplementation(() => new Promise((res) => { resolveCreate = res }))
    render(<OfferSubmissionUI demand={DEMAND} onSuccess={vi.fn()} onClose={vi.fn()} />)

    await userEvent.type(screen.getByLabelText(/Your Price/i), '100')
    await userEvent.click(screen.getByRole('button', { name: /Submit Offer/ }))

    expect(screen.getByRole('button', { name: /Submitting…/ })).toBeDisabled()

    await waitFor(() => {
      resolveCreate?.({ id: 9 })
    })
    await screen.findByRole('button', { name: /Submit Offer/ })
  })
})

describe('CreateOffer page (Area 5 — offer submission from the offers flow)', () => {
  beforeEach(() => {
    createOffer.mockReset().mockResolvedValue({ id: 9 })
    uploadAttachment.mockReset().mockResolvedValue({ id: 1 })
    getBuyerRequest.mockReset().mockResolvedValue({
      id: 77,
      title: 'Laptop for office',
      category: 4,
      category_name: 'Electronics',
      category_attribute_values: { brand: 'Acme' },
    })
    listCategories.mockReset().mockResolvedValue([{
      id: 4,
      name: 'Electronics',
      slug: 'electronics',
      parent: null,
      attributes: [{ key: 'brand', name: 'Brand' }],
    }])
  })

  it('shows the request category and its specifications while composing an offer', async () => {
    renderWithRoute('/offers/create?buyer_request=77')

    expect(await screen.findByText('Electronics')).toBeInTheDocument()
    expect(screen.getByRole('listitem')).toHaveTextContent(/Brand\s*:\s*Acme/)
  })

  it('reads the buyer_request query param and submits via offersService.create', async () => {
    createOffer.mockImplementation(() => new Promise(() => {})) // pending; we only assert the call
    renderWithRoute('/offers/create?buyer_request=77')

    // jsdom enforces `required` fields, so fill all of them.
    await fillOfferForm()

    expect(createOffer).not.toHaveBeenCalled() // nothing submitted yet

    await userEvent.click(screen.getByRole('button', { name: /Submit Offer/ }))

    await waitFor(() => expect(createOffer).toHaveBeenCalledTimes(1))
    expect(createOffer.mock.calls[0][0]).toBe('77')
    expect(createOffer.mock.calls[0][1]).toEqual(expect.objectContaining({
      offered_price: '5000',
      delivery_days: 14,
      message: 'Full spec available',
    }))
  })

  it('creates the offer before uploading a selected attachment', async () => {
    const file = new File(['specification'], 'spec.pdf', { type: 'application/pdf' })
    renderWithRoute('/offers/create?buyer_request=77')
    await fillOfferForm()
    await userEvent.upload(screen.getByLabelText('Offer attachments'), file)

    expect(screen.getByText('spec.pdf')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /Submit Offer/ }))

    await waitFor(() => expect(createOffer).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(uploadAttachment).toHaveBeenCalledWith(9, file))
    expect(createOffer.mock.invocationCallOrder[0]).toBeLessThan(uploadAttachment.mock.invocationCallOrder[0])
  })

  it('rejects unsupported and oversized attachments before creating an offer', async () => {
    const unsupported = new File(['not allowed'], 'program.exe', { type: 'application/x-msdownload' })
    const oversized = new File([new Uint8Array(2 * 1024 * 1024 + 1)], 'large.pdf', { type: 'application/pdf' })
    renderWithRoute('/offers/create?buyer_request=77')
    await fillOfferForm()
    const input = screen.getByLabelText('Offer attachments')

    await userEvent.upload(input, unsupported, { applyAccept: false })
    expect(screen.getByRole('alert')).toHaveTextContent('Attachments must be a photo, PDF, Word document or text file.')

    await userEvent.upload(input, oversized, { applyAccept: false })
    expect(screen.getByRole('alert')).toHaveTextContent('Attachments must be 2 MB or smaller.')
    expect(createOffer).not.toHaveBeenCalled()
    expect(uploadAttachment).not.toHaveBeenCalled()
  })

  it('retries only the failed attachment without creating another offer', async () => {
    const first = new File(['first'], 'first.pdf', { type: 'application/pdf' })
    const second = new File(['second'], 'second.pdf', { type: 'application/pdf' })
    uploadAttachment
      .mockResolvedValueOnce({ id: 1 })
      .mockRejectedValueOnce(new Error('Upload failed'))
      .mockResolvedValueOnce({ id: 2 })

    renderWithRoute('/offers/create?buyer_request=77')
    await fillOfferForm()
    await userEvent.upload(screen.getByLabelText('Offer attachments'), [first, second])
    await userEvent.click(screen.getByRole('button', { name: /Submit Offer/ }))

    expect(await screen.findByText(/The offer itself was saved/)).toBeInTheDocument()
    await waitFor(() => expect(uploadAttachment).toHaveBeenCalledTimes(2))
    expect(screen.queryByText('first.pdf')).not.toBeInTheDocument()
    expect(screen.getByText('second.pdf')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Retry attachments' }))

    await waitFor(() => expect(uploadAttachment).toHaveBeenCalledTimes(3))
    expect(uploadAttachment.mock.calls.map(([offerId]) => offerId)).toEqual([9, 9, 9])
    expect(uploadAttachment.mock.calls[2][1]).toBe(second)
    expect(createOffer).toHaveBeenCalledTimes(1)
  })

  it('shows the guard screen when no buyer_request is present', () => {
    createOffer.mockResolvedValue({ id: 9 })
    renderWithRoute('/offers/create')

    expect(
      screen.getByText(/No buyer request selected/),
    ).toBeInTheDocument()
    expect(createOffer).not.toHaveBeenCalled()
  })
})

async function fillOfferForm() {
  await userEvent.type(await screen.findByLabelText(/Offered Price/), '5000')
  await userEvent.type(screen.getByLabelText(/Delivery Days/), '14')
  await userEvent.type(screen.getByLabelText(/Message \*/), 'Full spec available')
}

function renderWithRoute(path) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <CreateOffer />
    </MemoryRouter>,
  )
}
