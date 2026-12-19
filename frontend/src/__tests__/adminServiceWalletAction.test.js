import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../services/api', () => ({
  get: vi.fn(),
  patch: vi.fn(),
  post: vi.fn(),
  put: vi.fn(),
}))

import { post } from '../services/api'
import { adminService } from '../services/adminService'

describe('admin wallet action service', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(post).mockResolvedValue({})
  })

  it('sends the idempotency key as a request header', async () => {
    const data = { reason: 'Approved manual adjustment', amount: '25.00' }

    await adminService.walletAction(23, 'credit', data, 'retry-key')

    expect(post).toHaveBeenCalledWith(
      '/admin/wallets/23/credit/',
      data,
      { headers: { 'Idempotency-Key': 'retry-key' } },
    )
  })
})
