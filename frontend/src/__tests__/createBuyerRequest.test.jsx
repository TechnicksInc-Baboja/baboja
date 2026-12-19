// Bugfix — demand creation feedback + non-fatal image uploads
//
// Target: src/pages/BuyerRequests/CreateBuyerRequest.jsx. Creating a demand
// must show the "posted successfully" confirmation as soon as the POST
// succeeds. Image upload failures must NOT mask that success message — they
// surface as an extra warning inside the success banner instead.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import userEvent from '@testing-library/user-event'

const create = vi.hoisted(() => vi.fn())
const uploadImage = vi.hoisted(() => vi.fn())
const listCategories = vi.hoisted(() => vi.fn())

vi.mock('../services', () => ({
  buyerRequestService: { create, uploadImage },
  categoryService: { list: listCategories },
}))

import CreateBuyerRequest from '../pages/BuyerRequests/CreateBuyerRequest'

// jsdom does not implement URL.createObjectURL (used by the image previews).
beforeAll(() => {
  globalThis.URL.createObjectURL = vi.fn(() => 'blob:mock-preview')
})

describe('CreateBuyerRequest (demand creation feedback)', () => {
  beforeEach(() => {
    create.mockReset().mockResolvedValue({ id: 33 })
    uploadImage.mockReset().mockResolvedValue({ id: 1 })
    listCategories.mockReset().mockResolvedValue([{ id: 18, name: 'Electronics' }])
  })

  function renderPage() {
    return render(
      <MemoryRouter>
        <CreateBuyerRequest />
      </MemoryRouter>,
    )
  }

  async function fillForm() {
    await userEvent.type(screen.getByPlaceholderText(/Ergonomic office chair/), 'Test demand')
    await userEvent.type(screen.getByPlaceholderText('500.00'), '250')
  }

  async function fillFormAndSubmit() {
    await fillForm()
    await userEvent.click(screen.getByRole('button', { name: /Post Request/ }))
  }

  it('shows the success confirmation right after the demand is created', async () => {
    renderPage()
    await fillFormAndSubmit()

    await waitFor(() => expect(create).toHaveBeenCalledTimes(1))
    const banner = await screen.findByText('Your request has been submitted!')
    expect(banner).toBeInTheDocument()
    expect(screen.getByText('Submitted Successfully')).toBeInTheDocument()
  })

  it('lets buyers choose a Nigerian state for the request location', async () => {
    renderPage()
    await userEvent.selectOptions(screen.getByLabelText('Location'), 'Lagos')
    await fillFormAndSubmit()

    await waitFor(() => expect(create).toHaveBeenCalledWith(
      expect.objectContaining({ location: 'Lagos' }),
    ))
  })

  it('explains that a pending-review demand is not public yet', async () => {
    create.mockResolvedValue({ id: 34, moderation_status: 'pending_review' })
    renderPage()
    await fillFormAndSubmit()

    expect(await screen.findByText(/pending review and will appear publicly once approved/i)).toBeInTheDocument()
  })

  it('does not claim a pending-review demand is already public', async () => {
    create.mockResolvedValue({ id: 35, moderation_status: 'approved' })
    renderPage()
    await fillFormAndSubmit()

    expect(await screen.findByText('Redirecting to your request…')).toBeInTheDocument()
    expect(screen.queryByText(/pending review/i)).not.toBeInTheDocument()
  })

  it('does not block the success message when image uploads fail', async () => {
    uploadImage.mockRejectedValue(Object.assign(new Error('Upload failed with status 500'), { status: 500 }))
    renderPage()
    await fillForm()

    const fileInput = document.getElementById('brc-image-input')
    await userEvent.upload(fileInput, new File(['x'], 'spec.png', { type: 'image/png' }))
    await userEvent.click(screen.getByRole('button', { name: /Post Request/ }))

    const banner = await screen.findByText('Your request has been submitted!')
    expect(banner).toBeInTheDocument()
    expect(await screen.findByText(/1 of 1 image could not be uploaded/)).toBeInTheDocument()
  })

  it('shows no upload warning when all images upload', async () => {
    renderPage()
    await fillForm()

    const fileInput = document.getElementById('brc-image-input')
    await userEvent.upload(fileInput, new File(['x'], 'spec.png', { type: 'image/png' }))
    await userEvent.click(screen.getByRole('button', { name: /Post Request/ }))

    const banner = await screen.findByText('Your request has been submitted!')
    expect(banner).toBeInTheDocument()
    expect(screen.queryByText(/image could not be uploaded/)).not.toBeInTheDocument()
    expect(uploadImage).toHaveBeenCalledTimes(1)
  })

  it('shows a category loading error instead of offering stale category IDs', async () => {
    listCategories.mockRejectedValue(new Error('Categories are unavailable'))
    renderPage()

    expect(await screen.findByRole('alert')).toHaveTextContent('Categories are unavailable')
    expect(screen.queryByRole('option', { name: 'Office Furniture' })).not.toBeInTheDocument()
  })

  it('stays on the form with an error message when creation itself fails', async () => {
    create.mockRejectedValue(Object.assign(new Error('Only buyer accounts can create buyer requests.'), { status: 403 }))
    renderPage()
    await fillFormAndSubmit()

    const errorEl = await screen.findByText('Only buyer accounts can create buyer requests.')
    expect(errorEl).toBeInTheDocument()
    expect(screen.queryByText('Your request has been submitted!')).not.toBeInTheDocument()
  })
})
