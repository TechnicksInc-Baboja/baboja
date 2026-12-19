// Regression: the profile page must never edit or save demo/sample user data.
//
// A transient /auth/profile/ failure used to populate the form with a stored
// demo user ("Alex Reyes"). Pressing Save then wrote those values through to
// the signed-in account. A failed load must instead show an error with Retry,
// and Save must only submit fields the user actually changed after a
// successful load.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'

const getMe = vi.hoisted(() => vi.fn())
const updateBuyerProfile = vi.hoisted(() => vi.fn())
const updateSellerProfile = vi.hoisted(() => vi.fn())
const updateUser = vi.hoisted(() => vi.fn())
const setUser = vi.hoisted(() => vi.fn())
const setPanelContent = vi.hoisted(() => vi.fn())
const getMyScore = vi.hoisted(() => vi.fn())
const listRequests = vi.hoisted(() => vi.fn())

vi.mock('../services', () => ({
  authService: { getMe, updateBuyerProfile, updateSellerProfile, uploadAvatar: vi.fn() },
  trustService: { getMyScore },
  buyerRequestService: { list: listRequests },
  followService: {
    buyerFollowers: vi.fn().mockResolvedValue({ results: [], count: 0 }),
    sellerFollowers: vi.fn().mockResolvedValue({ results: [], count: 0 }),
    toggle: vi.fn(),
  },
}))

vi.mock('../context/AppContext', () => ({
  useApp: () => ({ user: null, updateUser, setUser }),
}))

vi.mock('../context/RightPanelContext', () => ({
  useRightPanel: () => ({ setPanelContent }),
}))

import ProfilePage from '../pages/Profile'

const REAL_BUYER = {
  id: 42,
  email: 'ada@realmarket.ng',
  first_name: 'Ada',
  last_name: 'Okafor',
  is_buyer: true,
  is_seller: false,
  buyer_profile: { bio: 'I source office furniture for a 200-person team.' },
  seller_profile: null,
}

function renderProfile() {
  return render(
    <MemoryRouter>
      <ProfilePage />
    </MemoryRouter>,
  )
}

describe('Profile page — no demo fallback', () => {
  beforeEach(() => {
    getMe.mockReset()
    updateBuyerProfile.mockReset().mockResolvedValue({})
    updateSellerProfile.mockReset().mockResolvedValue({})
    updateUser.mockReset()
    setUser.mockReset()
    setPanelContent.mockReset()
    getMyScore.mockReset().mockResolvedValue({ score: '80.00' })
    listRequests.mockReset().mockResolvedValue({ results: [] })
  })

  it('shows an error with Retry and no editable demo details when loading fails', async () => {
    getMe.mockRejectedValue(new Error('Network error'))

    renderProfile()

    expect(await screen.findByText('Network error')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Retry/ })).toBeInTheDocument()

    // No sample identity and no way to save it over the real account.
    expect(screen.queryByText(/Alex/)).not.toBeInTheDocument()
    expect(screen.queryByText('Reyes')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Save Changes/ })).not.toBeInTheDocument()
    expect(screen.queryByDisplayValue('Alex')).not.toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: /Retry/ }))
    expect(getMe).toHaveBeenCalledTimes(2)

    // A later successful retry loads the real account.
    getMe.mockResolvedValue({ user: REAL_BUYER })
    await userEvent.click(screen.getByRole('button', { name: /Retry/ }))

    expect(await screen.findByDisplayValue('Ada')).toBeInTheDocument()
    expect(updateUser).not.toHaveBeenCalled()
    expect(updateBuyerProfile).not.toHaveBeenCalled()
  })

  it('does not write anything when Save is pressed without edits', async () => {
    getMe.mockResolvedValue({ user: REAL_BUYER })

    renderProfile()
    expect(await screen.findByDisplayValue('Ada')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: /Save Changes/ }))

    expect(await screen.findByText('Changes saved.')).toBeInTheDocument()
    expect(updateUser).not.toHaveBeenCalled()
    expect(updateBuyerProfile).not.toHaveBeenCalled()
    expect(updateSellerProfile).not.toHaveBeenCalled()
  })

  it('saves only the fields the user edited, using the real profile values', async () => {
    getMe.mockResolvedValue({ user: REAL_BUYER })
    updateUser.mockResolvedValue({ ...REAL_BUYER, first_name: 'Adaeze' })

    renderProfile()
    const firstName = await screen.findByDisplayValue('Ada')

    await userEvent.clear(firstName)
    await userEvent.type(firstName, 'Adaeze')

    await userEvent.click(screen.getByRole('button', { name: /Save Changes/ }))

    await waitFor(() => expect(updateUser).toHaveBeenCalledTimes(1))
    expect(updateUser).toHaveBeenCalledWith({ first_name: 'Adaeze', last_name: 'Okafor' })
    // The untouched bio must not be resent.
    expect(updateBuyerProfile).not.toHaveBeenCalled()
  })

  it('shows the backend error and keeps the loaded profile when saving fails', async () => {
    getMe.mockResolvedValue({ user: REAL_BUYER })
    updateBuyerProfile.mockRejectedValue(new Error('bio: cannot be blank'))

    renderProfile()
    const bio = await screen.findByDisplayValue(REAL_BUYER.buyer_profile.bio)

    await userEvent.clear(bio)
    await userEvent.click(screen.getByRole('button', { name: /Save Changes/ }))

    expect(await screen.findByText('bio: cannot be blank')).toBeInTheDocument()
    expect(screen.getByDisplayValue('Ada')).toBeInTheDocument()
  })

  it("loads the buyer's own requests, never sample ones", async () => {
    getMe.mockResolvedValue({ user: REAL_BUYER })
    listRequests.mockResolvedValue({
      results: [{ id: 7, title: 'Ergonomic chairs', budget: '120000.00', status: 'open', created_at: '2026-11-01T10:00:00Z' }],
    })

    renderProfile()

    expect(await screen.findByText('Ergonomic chairs')).toBeInTheDocument()
    expect(listRequests).toHaveBeenCalledWith({ buyer: 'me', page_size: 5, ordering: '-created_at' })
    expect(screen.queryByText(/Standing desk/)).not.toBeInTheDocument()
  })
})
