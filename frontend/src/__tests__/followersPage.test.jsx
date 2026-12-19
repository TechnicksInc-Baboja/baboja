import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'

const followers = vi.hoisted(() => vi.fn())
const following = vi.hoisted(() => vi.fn())
const toggle = vi.hoisted(() => vi.fn())

vi.mock('../services', () => ({
  followService: { followers, following, toggle },
}))

vi.mock('../context/AppContext', () => ({
  useApp: () => ({ isBuyer: true, isSeller: false }),
}))

import FollowersFollowingPage from '../pages/FollowersFollowing'

const FOLLOWERS = [
  { id: 7, name: 'Tunde Stores', avatar: null, is_verified: true, is_following: false },
  { id: 9, name: 'Amaka Supplies', avatar: null, is_verified: false, is_following: false },
]

const FOLLOWING = [
  { id: 11, name: 'Kano Traders', avatar: null, is_verified: false, is_following: true },
]

function renderPage() {
  return render(
    <MemoryRouter initialEntries={['/followers']}>
      <FollowersFollowingPage />
    </MemoryRouter>,
  )
}

describe('Followers & Following page (buyer)', () => {
  beforeEach(() => {
    followers.mockReset().mockResolvedValue({ results: FOLLOWERS, count: 2 })
    following.mockReset().mockResolvedValue({ results: FOLLOWING, count: 1 })
    toggle.mockReset().mockResolvedValue({ following: true })
  })

  it('shows only the followers list on the followers tab', async () => {
    renderPage()

    expect(await screen.findByText('Sellers following you (2)')).toBeInTheDocument()
    expect(screen.getByText('Tunde Stores')).toBeInTheDocument()
    expect(screen.queryByText('Kano Traders')).not.toBeInTheDocument()
    expect(screen.queryByText('Sellers you follow (1)')).not.toBeInTheDocument()
    expect(screen.getByRole('tab', { name: /sellers following you/i }))
      .toHaveAttribute('aria-selected', 'true')
    expect(followers).toHaveBeenCalledWith({ page_size: 100 })
    expect(following).toHaveBeenCalledWith({ page_size: 100 })
  })

  it('switches to the following list when its tab is clicked', async () => {
    renderPage()
    await screen.findByText('Sellers following you (2)')

    await userEvent.click(screen.getByRole('tab', { name: /sellers you follow/i }))

    expect(await screen.findByText('Sellers you follow (1)')).toBeInTheDocument()
    expect(screen.getByText('Kano Traders')).toBeInTheDocument()
    expect(screen.queryByText('Tunde Stores')).not.toBeInTheDocument()
    expect(screen.queryByText('Sellers following you (2)')).not.toBeInTheDocument()
    expect(screen.getByRole('tab', { name: /sellers you follow/i }))
      .toHaveAttribute('aria-selected', 'true')
  })

  it('follows back a seller from the followers list', async () => {
    renderPage()

    const row = (await screen.findByText('Tunde Stores')).closest('.sp-follower-row')
    await userEvent.click(within(row).getByRole('button', { name: /follow back/i }))

    expect(toggle).toHaveBeenCalledWith(7)
    expect(await within(row).findByRole('button', { name: /following/i }))
      .toHaveAttribute('aria-pressed', 'true')

    await userEvent.click(screen.getByRole('tab', { name: /sellers you follow/i }))
    expect(await screen.findByText('Sellers you follow (2)')).toBeInTheDocument()
    expect(screen.getByText('Tunde Stores')).toBeInTheDocument()
  })

  it('unfollows a seller from the following list', async () => {
    toggle.mockResolvedValue({ following: false })
    renderPage()

    await userEvent.click(await screen.findByRole('tab', { name: /sellers you follow/i }))
    const row = (await screen.findByText('Kano Traders')).closest('.sp-follower-row')
    await userEvent.click(within(row).getByRole('button', { name: /following/i }))

    expect(toggle).toHaveBeenCalledWith(11)
    expect(await screen.findByText('Sellers you follow (0)')).toBeInTheDocument()
  })
})
