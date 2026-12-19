import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import DemandCardFooter from '../components/DemandFeed/DemandCardFooter'

function renderFooter(props = {}) {
  return render(
    <DemandCardFooter
      totalViews={4}
      offerCount={2}
      onViewDetails={() => {}}
      onSocialAction={() => {}}
      {...props}
    />,
  )
}

describe('DemandCardFooter follow action', () => {
  it('shows Follow and calls onFollow when not following', async () => {
    const onFollow = vi.fn()
    renderFooter({ onFollow, isSeller: true, canFollow: true })

    const button = screen.getByRole('button', { name: /follow/i })
    expect(button).toHaveTextContent('Follow')
    expect(button).toHaveAttribute('aria-pressed', 'false')

    await userEvent.click(button)
    expect(onFollow).toHaveBeenCalledTimes(1)
  })

  it('shows Following and remains clickable when following', async () => {
    const onFollow = vi.fn()
    renderFooter({ onFollow, isSeller: true, canFollow: true, isFollowing: true })

    const button = screen.getByRole('button', { name: /following/i })
    expect(button).toHaveTextContent('Following')
    expect(button).toHaveAttribute('aria-pressed', 'true')

    await userEvent.click(button)
    expect(onFollow).toHaveBeenCalledTimes(1)
  })

  it('is hidden for buyers', () => {
    renderFooter({ onFollow: vi.fn(), isSeller: false, canFollow: true })
    expect(screen.queryByRole('button', { name: /^follow/i })).not.toBeInTheDocument()
  })

  it('is hidden for sellers with no completed order with the buyer', () => {
    renderFooter({ onFollow: vi.fn(), isSeller: true, canFollow: false })
    expect(screen.queryByRole('button', { name: /^follow/i })).not.toBeInTheDocument()
  })

  it('is hidden for sellers without a follow handler', () => {
    renderFooter({ isSeller: true })
    expect(screen.queryByRole('button', { name: /^follow/i })).not.toBeInTheDocument()
  })
})
