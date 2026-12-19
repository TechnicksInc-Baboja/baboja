import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'

const feed = vi.hoisted(() => vi.fn())
const mine = vi.hoisted(() => vi.fn())
const like = vi.hoisted(() => vi.fn())
const unlike = vi.hoisted(() => vi.fn())
const save = vi.hoisted(() => vi.fn())
const unsave = vi.hoisted(() => vi.fn())
const share = vi.hoisted(() => vi.fn())
const view = vi.hoisted(() => vi.fn())
const remove = vi.hoisted(() => vi.fn())
const report = vi.hoisted(() => vi.fn())
const comments = vi.hoisted(() => vi.fn())
const comment = vi.hoisted(() => vi.fn())
const commentAccess = vi.hoisted(() => vi.fn())
const purchaseCommentAccess = vi.hoisted(() => vi.fn())
const listDemands = vi.hoisted(() => vi.fn())
const appState = vi.hoisted(() => ({
  isAuthenticated: true, isBuyer: false, isSeller: true,
  user: { id: 1, first_name: 'Sam', avatar: null },
}))

vi.mock('../services', () => ({
  reelsService: {
    feed, mine, like, unlike, save, unsave, share, view, remove, report,
    comments, comment, commentAccess, purchaseCommentAccess,
  },
  discoveryService: { trackEvents: vi.fn().mockResolvedValue({ recorded: 1 }) },
  buyerRequestService: { list: listDemands },
}))

vi.mock('../context/AppContext', () => ({
  useApp: () => appState,
}))

import ReelsPage from '../pages/Reels'

class FakeObserver {
  observe() {}
  disconnect() {}
}

const reel = (id, overrides = {}) => ({
  id,
  creator: { id: 5, name: `Buyer ${id}` },
  creator_name: `Buyer ${id}`,
  creator_avatar: null,
  creator_is_following: false,
  caption: `Reel caption ${id}`,
  video_url: `http://localhost/media/reels/${id}/clip.mp4`,
  thumbnail_url: `http://localhost/media/reels/${id}/poster.jpg`,
  duration_ms: 12000,
  demand: {
    id: 100 + id,
    title: `Demand ${id}`,
    status: 'open',
    status_display: 'Open',
    is_open: true,
    is_available_for_offers: true,
    action_label: 'Submit offer',
    location: 'Lagos',
    category_name: 'Electronics',
  },
  view_count: 0,
  like_count: 2,
  save_count: 1,
  share_count: 0,
  comment_count: 0,
  my_like: false,
  my_save: false,
  is_mine: false,
  moderation_status: 'approved',
  ...overrides,
})

function renderPage() {
  return render(
    <MemoryRouter>
      <ReelsPage />
    </MemoryRouter>,
  )
}

describe('Reels feed', () => {
  beforeEach(() => {
    global.IntersectionObserver = FakeObserver
    Object.defineProperty(navigator, 'share', { configurable: true, value: undefined })
    window.HTMLMediaElement.prototype.play = vi.fn().mockResolvedValue(undefined)
    window.HTMLMediaElement.prototype.pause = vi.fn()

    feed.mockReset().mockResolvedValue({
      count: 1,
      results: [reel(1)],
      max_duration_ms: 60000,
      max_video_bytes: 50 * 1024 * 1024,
      seller_post_fee: '200.00',
      seller_reel_duration_hours: 24,
      comment_access_fee: '200.00',
      comment_access_hours: 24,
    })
    mine.mockReset().mockResolvedValue({ count: 0, results: [] })
    like.mockReset().mockResolvedValue({ liked: true, like_count: 3 })
    unlike.mockReset().mockResolvedValue({ liked: false, like_count: 2 })
    save.mockReset().mockResolvedValue({ saved: true, save_count: 2 })
    unsave.mockReset().mockResolvedValue({ saved: false, save_count: 1 })
    share.mockReset().mockResolvedValue({ share_count: 1 })
    view.mockReset().mockResolvedValue({ recorded: true })
    remove.mockReset().mockResolvedValue(undefined)
    report.mockReset().mockResolvedValue({ id: 1 })
    comments.mockReset().mockResolvedValue({ count: 0, results: [] })
    comment.mockReset().mockResolvedValue({
      id: 11, user_name: 'Sam', content: 'Nice Reel', comment_count: 1,
    })
    commentAccess.mockReset().mockResolvedValue({
      has_access: false, fee: '200.00', duration_hours: 24,
    })
    purchaseCommentAccess.mockReset().mockResolvedValue({
      has_access: true, expires_at: '2026-11-25T10:00:00Z',
    })
    listDemands.mockReset().mockResolvedValue({
      results: [{ id: 11, title: 'Bulk chairs', status: 'open', moderation_status: 'approved' }],
    })

    appState.isBuyer = false
    appState.isSeller = true
  })

  it('renders Reels from the ranked feed with the linked demand', async () => {
    renderPage()

    expect(document.querySelector('.page-left.rl-page')).toBeInTheDocument()
    expect(await screen.findByText('Reel caption 1')).toBeInTheDocument()
    expect(screen.getByText('Demand 1')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Submit offer/i })).toBeEnabled()
    expect(document.querySelector('.rl-video')).toHaveAttribute('autoplay')
    expect(document.querySelector('.rl-video').muted).toBe(true)
    await waitFor(() => expect(window.HTMLMediaElement.prototype.play).toHaveBeenCalled())
    expect(feed).toHaveBeenCalledWith({ page: 1, page_size: 20 })
  })

  it('unmutes the active video from its sound control', async () => {
    renderPage()
    await screen.findByText('Reel caption 1')
    const video = document.querySelector('.rl-video')
    expect(video.muted).toBe(true)

    await userEvent.click(screen.getAllByRole('button', { name: 'Unmute Reels' })[1])

    expect(video.muted).toBe(false)
  })

  it('lets viewers retry playback when browser autoplay is blocked', async () => {
    const play = vi.fn()
      .mockRejectedValueOnce(new Error('Autoplay blocked'))
      .mockResolvedValue(undefined)
    window.HTMLMediaElement.prototype.play = play

    renderPage()
    const playButton = await screen.findByRole('button', { name: 'Play Reel' })
    await userEvent.click(playButton)

    await waitFor(() => expect(play).toHaveBeenCalledTimes(2))
  })

  it('lets a seller like a Reel and reflects the new count', async () => {
    renderPage()

    const likeBtn = await screen.findByRole('button', { name: 'Like Reel' })
    await userEvent.click(likeBtn)

    await waitFor(() => expect(like).toHaveBeenCalledWith(1))
    expect(await screen.findByText('3')).toBeInTheDocument()
  })

  it('records a share after copying the Reel link', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    })

    renderPage()
    await userEvent.click(await screen.findByRole('button', { name: 'Share Reel' }))

    await waitFor(() => expect(writeText).toHaveBeenCalledWith(
      `${window.location.origin}/reels#reel-1`,
    ))
    await waitFor(() => expect(share).toHaveBeenCalledWith(1))
    expect(await screen.findByText('Link copied to your clipboard.')).toBeInTheDocument()
  })

  it('offers a manual link-copy fallback when clipboard access fails', async () => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: vi.fn().mockRejectedValue(new Error('Clipboard unavailable')) },
    })

    renderPage()
    await userEvent.click(await screen.findByRole('button', { name: 'Share Reel' }))

    expect(await screen.findByRole('group', { name: 'Copy Reel link' })).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'Reel link' })).toHaveValue(
      `${window.location.origin}/reels#reel-1`,
    )
    expect(share).not.toHaveBeenCalled()

    await userEvent.click(screen.getByRole('button', { name: 'I copied the link' }))

    await waitFor(() => expect(share).toHaveBeenCalledWith(1))
    expect(screen.getByRole('button', { name: 'Share Reel' })).toHaveTextContent('1')
  })

  it('does not count a native share that the viewer cancels', async () => {
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      value: vi.fn().mockRejectedValue(Object.assign(new Error('Cancelled'), { name: 'AbortError' })),
    })
    const writeText = vi.fn()
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    })

    renderPage()
    await userEvent.click(await screen.findByRole('button', { name: 'Share Reel' }))

    expect(await screen.findByText('Share cancelled.')).toBeInTheDocument()
    expect(writeText).not.toHaveBeenCalled()
    expect(share).not.toHaveBeenCalled()
  })

  it('lets a viewer unlock paid buyer-Reel comments and post a comment', async () => {
    renderPage()

    await userEvent.click(await screen.findByRole('button', { name: 'Comment on Reel' }))
    expect(await screen.findByText(/Pay ₦200 once to comment/)).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: /Unlock comments · ₦200/ }))
    expect(await screen.findByPlaceholderText('Add a comment…')).toBeInTheDocument()
    await userEvent.type(screen.getByPlaceholderText('Add a comment…'), 'Nice Reel')
    await userEvent.click(screen.getByRole('button', { name: 'Post' }))

    await waitFor(() => expect(comment).toHaveBeenCalledWith(1, { content: 'Nice Reel' }))
    expect(await screen.findByText('Nice Reel')).toBeInTheDocument()
    expect(purchaseCommentAccess).toHaveBeenCalledTimes(1)
  })

  it('lets a buyer comment on their own Reel without a paid access pass', async () => {
    appState.isBuyer = true
    appState.isSeller = false
    mine.mockResolvedValue({
      count: 1,
      results: [reel(2, { is_mine: true })],
    })

    renderPage()
    await screen.findByText('Reel caption 1')
    await userEvent.click(screen.getByRole('tab', { name: 'My Reels' }))
    await screen.findByText('Your Reel')
    await userEvent.click(screen.getByRole('button', { name: 'Comment on Reel' }))

    expect(await screen.findByPlaceholderText('Add a comment…')).toBeInTheDocument()
    expect(screen.queryByText(/Pay ₦200 once to comment/)).not.toBeInTheDocument()
    expect(commentAccess).not.toHaveBeenCalled()
    expect(purchaseCommentAccess).not.toHaveBeenCalled()
  })

  it('does not promote a Reel whose demand has closed', async () => {
    feed.mockResolvedValue({
      count: 1,
      results: [reel(2, {
        demand: {
          id: 102,
          title: 'Closed demand',
          status: 'completed',
          status_display: 'Completed',
          is_open: false,
          is_available_for_offers: false,
          action_label: 'View demand',
        },
      })],
    })

    renderPage()

    const action = await screen.findByRole('button', { name: /View demand/i })
    expect(action).toBeDisabled()
    expect(screen.getByText(/no longer accepting offers/i)).toBeInTheDocument()
  })

  it('hides Reel creation and personal-Reel history from sellers', async () => {
    renderPage()
    await screen.findByText('Reel caption 1')
    expect(screen.queryByRole('button', { name: /New Reel/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('tab', { name: 'My Reels' })).not.toBeInTheDocument()
    expect(screen.getByText(/commenting requires a paid 24-hour access pass/i)).toBeInTheDocument()
  })

  it('allows buyers to create demand Reels', async () => {
    appState.isBuyer = true
    appState.isSeller = false
    renderPage()
    expect(await screen.findByRole('button', { name: /New Reel/i })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /New Reel/i }))
    expect(await screen.findByRole('dialog', { name: 'Create a demand Reel' })).toBeInTheDocument()
  })

  it('recovers when the Reel composer cannot load buyer demands', async () => {
    appState.isBuyer = true
    appState.isSeller = false
    listDemands
      .mockRejectedValueOnce(new Error('Demands offline'))
      .mockResolvedValue({
        results: [{ id: 11, title: 'Bulk chairs', status: 'open', moderation_status: 'approved' }],
      })

    renderPage()
    await userEvent.click(await screen.findByRole('button', { name: /New Reel/i }))

    expect(await screen.findByText('Demands offline')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /try again/i }))

    expect(await screen.findByText(/Bulk chairs/)).toBeInTheDocument()
    expect(listDemands).toHaveBeenCalledTimes(2)
  })

  it('keeps a creator’s history in My Reels even when the demand closed', async () => {
    appState.isBuyer = true
    appState.isSeller = false
    mine.mockResolvedValue({
      count: 1,
      results: [reel(3, {
        is_mine: true,
        demand: {
          id: 103,
          title: 'Archived demand',
          status: 'completed',
          status_display: 'Completed',
          is_open: false,
          is_available_for_offers: false,
          action_label: 'View demand',
        },
      })],
    })

    renderPage()
    await screen.findByText('Reel caption 1')
    await userEvent.click(screen.getByRole('tab', { name: 'My Reels' }))

    expect(await screen.findByText('Reel caption 3')).toBeInTheDocument()
    expect(screen.getByText('Your Reel')).toBeInTheDocument()
    expect(mine).toHaveBeenCalled()
  })
})
