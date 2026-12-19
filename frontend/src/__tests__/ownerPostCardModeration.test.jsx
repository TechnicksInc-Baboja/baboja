// Buyer demand card — moderation badge
//
// A demand under review is hidden from the seller feed, so the owner needs
// a visible "Pending review" signal explaining why no offers are arriving.
import { describe, it, expect, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

import OwnerPostCard from '../pages/BuyerRequests/OwnerPostCard'

const BASE_POST = {
  id: 501,
  title: 'I need a toyota Camry',
  budget: '5000.00',
  quantity: 1,
  location: 'Lagos',
  category_name: 'Electronics',
  status: 'open',
  is_public: true,
  negotiation_status: 'open',
  created_at: new Date().toISOString(),
  offer_count: 0,
  images: [],
}

function renderCard(post) {
  return render(
    <MemoryRouter>
      <OwnerPostCard post={{ ...BASE_POST, ...post }} />
    </MemoryRouter>
  )
}

describe('OwnerPostCard moderation badge', () => {
  beforeEach(() => {
    delete window.__brStatusCache
  })

  it('shows "Pending review" while the demand awaits moderation', () => {
    renderCard({ moderation_status: 'pending_review' })
    expect(screen.getByText('Pending review')).toBeInTheDocument()
  })

  it('shows revision and review states with specific labels', () => {
    renderCard({ moderation_status: 'revision_requested' })
    expect(screen.getByText('Revision requested')).toBeInTheDocument()
  })

  it('shows no moderation badge once approved', () => {
    renderCard({ moderation_status: 'approved' })
    expect(screen.queryByText('Pending review')).not.toBeInTheDocument()
    expect(screen.queryByText('Revision requested')).not.toBeInTheDocument()
  })

  it('does not add a moderation badge to a completed demand', () => {
    renderCard({ moderation_status: 'pending_review', status: 'completed' })
    expect(screen.queryByText('Pending review')).not.toBeInTheDocument()
  })
})
