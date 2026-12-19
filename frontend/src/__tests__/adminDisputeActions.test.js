// Regression: the admin dispute UI used the raw action name in the URL.
// "partial_refund" hit /partial_refund/ (404), while the backend route is
// /partial-refund/. This test pins the action -> URL mapping.
import { describe, it, expect, vi, beforeEach } from 'vitest'

const { post } = vi.hoisted(() => ({ post: vi.fn() }))

vi.mock('../services/api', () => ({
  get: vi.fn(),
  patch: vi.fn(),
  put: vi.fn(),
  post,
}))

import { adminService } from '../services/adminService'

describe('adminService.disputeAction', () => {
  beforeEach(() => {
    post.mockReset()
  })

  it('maps partial_refund to the backend partial-refund route', () => {
    adminService.disputeAction(7, 'partial_refund', { note: 'settle it' })

    expect(post).toHaveBeenCalledWith('/admin/disputes/7/partial-refund/', {
      note: 'settle it',
    })
  })

  it.each(['release', 'refund', 'escalate'])(
    'passes the %s action through unchanged',
    (action) => {
      adminService.disputeAction(7, action, { note: 'ok' })

      expect(post).toHaveBeenCalledWith(`/admin/disputes/7/${action}/`, {
        note: 'ok',
      })
    },
  )
})
