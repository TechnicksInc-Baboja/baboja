// Section 13 — Admin discovery controls.
// Settings load from adminDiscoveryService; saving must PATCH the edited
// settings without derived fields. Analytics and moderation tabs reuse the
// same service, and moderation actions post the review decision.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, within, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

const svc = vi.hoisted(() => {
  const fns = {}
  return new Proxy(fns, {
    get(target, prop) {
      if (!(prop in target)) target[prop] = vi.fn().mockResolvedValue({})
      return target[prop]
    },
  })
})

vi.mock('../services/adminDiscoveryService', () => ({
  adminDiscoveryService: svc,
}))

import AdminDiscovery from '../pages/AdminDiscovery'

const SETTINGS = {
  id: 1,
  feed_enabled: true,
  explore_enabled: true,
  stories_enabled: true,
  reels_enabled: true,
  ranking_enabled: true,
  ranking_rollout_percent: 100,
  behavioural_personalisation_enabled: true,
  trending_demands_enabled: true,
  diversity_enabled: true,
  notifications_enabled: true,
  recent_window_hours: 48,
  growth_window_hours: 168,
  freshness_half_life_hours: 24,
  story_freshness_half_life_hours: 6,
  reel_freshness_half_life_hours: 72,
  story_expiry_hours: 24,
  max_trending_candidates: 200,
  min_trending_engagement: 1,
  diversity_soft_cap: 2,
  diversity_penalty: 4,
  diversity_exploration_ratio: 0.5,
  reel_max_upload_mb: 50,
  reel_max_duration_seconds: 60,
  reel_allowed_video_formats: ['mp4', 'webm', 'mov'],
  visibility_min_budget: 0,
  visibility_max_demand_age_days: 0,
  feed_buyer_weights: { interest: 0.25, follow: 0.15, location: 0.15, freshness: 0.15, activity: 0.15, trending: 0.15 },
  feed_buyer_cold_weights: { freshness: 0.4, activity: 0.3, trending: 0.3 },
  feed_seller_weights: { category: 0.3, location: 0.2, freshness: 0.2, activity: 0.3 },
  feed_anonymous_weights: { freshness: 0.5, trending: 0.5 },
  explore_weights: { interest: 0.3, trending: 0.25, freshness: 0.2, location: 0.25 },
  story_weights: { followed: 0.35, recency: 0.3, relevance: 0.2, location: 0.15 },
  reel_weights: { relevance: 0.25, watch_time: 0.15, completion: 0.15, share_rate: 0.15, save_rate: 0.1, freshness: 0.1, demand_activity: 0.1 },
  updated_at: '2026-11-21T09:00:00Z',
}

const ANALYTICS = {
  window_days: 30,
  since: '2026-10-22T09:00:00Z',
  attribution_note: 'Correlational view; not causal.',
  active_buyer_demands: { total: 8, impressed: 5 },
  impressions: { total: 40, by_surface: { feed: 30, explore: 10 }, feed: 30, explore: 10, search: 0 },
  demand_detail_views: 12,
  explore_engagement: { impressions: 10, demands: 4, interactions: 3 },
  story_views: { views: 6, impressions: 9 },
  reel_views: { views: 4, impressions: 7 },
  saves: { demand: 2, reel: 1, total: 3 },
  shares: { demand: 1, reel: 0, total: 1 },
  demand_to_offer: { demands_impressed: 5, demands_with_offers: 2, conversion_rate: 40, offers: 3 },
  offer_acceptance: { offers: 3, accepted: 1, rate: 33.3 },
  completed_orders: { on_impressed_demands: 1, impression_before_completion: 1 },
  by_category: [],
  by_location: [],
}

const COMPARISON = {
  viewer_role: 'anonymous',
  tab: 'for-you',
  served_mode: 'ranked',
  ranking_enabled: true,
  rollout_percent: 100,
  candidate_count: 2,
  limit: 10,
  metrics: { shared: 2, overlap_at_10: 0.5, overlap_at_25: 0.5, rank_changed: 1 },
  legacy: [{ id: 1, title: 'Newest demand' }, { id: 2, title: 'Older demand' }],
  ranked: [{ id: 2, title: 'Older demand' }, { id: 1, title: 'Newest demand' }],
}

const REPORT = {
  id: 4,
  content: 'story',
  reason: 'misleading',
  details: 'Wrong quantity',
  status: 'pending',
  created_at: '2026-11-20T10:00:00Z',
  reporter: 'seller@example.com',
  target: {
    id: 6,
    label: 'Updated quantity',
    creator: 'buyer@example.com',
    demand: 42,
    demand_title: 'Office chairs',
    demand_status: 'open',
  },
}

describe('AdminDiscovery', () => {
  beforeEach(() => {
    for (const key of Object.keys(svc)) {
      svc[key].mockReset()
      svc[key].mockResolvedValue({})
    }
    svc.getSettings.mockResolvedValue({ ...SETTINGS })
    svc.updateSettings.mockResolvedValue({ ...SETTINGS })
    svc.getAnalytics.mockResolvedValue(ANALYTICS)
    svc.compareRanking.mockResolvedValue(COMPARISON)
    svc.getReports.mockResolvedValue({ count: 1, results: [REPORT] })
    svc.getUnavailable.mockResolvedValue({ count: 0, results: [] })
    svc.getSuspiciousEngagement.mockResolvedValue({ note: 'Flag-only.', reels: [], stories: [] })
    svc.reviewReport.mockResolvedValue({ ...REPORT, status: 'actioned' })
  })

  it('loads settings and saves changes without derived fields', async () => {
    render(<AdminDiscovery />)

    expect(await screen.findByText('Discovery controls')).toBeInTheDocument()
    expect(svc.getSettings).toHaveBeenCalledTimes(1)
    expect(await screen.findByRole('heading', { name: 'Ranking weights' })).toBeInTheDocument()

    const flag = screen.getByRole('checkbox', { name: 'Feed' })
    await userEvent.click(flag)

    await userEvent.click(screen.getByRole('button', { name: 'Save settings' }))

    await waitFor(() => expect(svc.updateSettings).toHaveBeenCalledTimes(1))
    const payload = svc.updateSettings.mock.calls[0][0]
    expect(payload.feed_enabled).toBe(false)
    expect(payload.story_expiry_hours).toBe(24)
    expect(payload.id).toBeUndefined()
    expect(payload.updated_at).toBeUndefined()
    expect(await screen.findByText('Discovery settings saved.')).toBeInTheDocument()
  })

  it('renders the ranking comparison for the configured rollout', async () => {
    render(<AdminDiscovery />)
    await screen.findByRole('heading', { name: 'Ranking weights' })

    expect(screen.getByRole('checkbox', { name: 'Ranked feed' })).toBeChecked()
    expect(screen.getByText('Ranked rollout share (0–100%)')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('tab', { name: /ranking comparison/i }))

    expect(await screen.findByText('Positions changed')).toBeInTheDocument()
    expect(svc.compareRanking).toHaveBeenCalledWith({ tab: 'for-you', limit: 10 })
    expect(screen.getByText('Original (newest first)')).toBeInTheDocument()
    expect(screen.getByText('Ranked')).toBeInTheDocument()
  })

  it('renders the analytics report on the analytics tab', async () => {
    render(<AdminDiscovery />)
    await screen.findByRole('heading', { name: 'Ranking weights' })

    await userEvent.click(screen.getByRole('tab', { name: /analytics/i }))

    expect(await screen.findByText('Correlational view; not causal.')).toBeInTheDocument()
    expect(svc.getAnalytics).toHaveBeenCalledWith(30)
    expect(screen.getByText('Feed impressions')).toBeInTheDocument()
    expect(screen.getByText('40%')).toBeInTheDocument()
  })

  it('lists reported content and posts a removal decision', async () => {
    render(<AdminDiscovery />)
    await screen.findByRole('heading', { name: 'Ranking weights' })

    await userEvent.click(screen.getByRole('tab', { name: /moderation/i }))

    expect(await screen.findByText('Updated quantity')).toBeInTheDocument()
    const row = screen.getByText('Updated quantity').closest('article')
    await userEvent.click(within(row).getByRole('button', { name: /remove media/i }))

    await waitFor(() => expect(svc.reviewReport).toHaveBeenCalledWith(
      'story', 4, { action: 'remove' },
    ))
    expect(svc.getReports).toHaveBeenLastCalledWith({ content: 'all', status: 'pending' })
  })
})
