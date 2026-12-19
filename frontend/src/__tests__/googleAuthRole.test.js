import { describe, it, expect, vi, beforeEach } from 'vitest'

const mocks = vi.hoisted(() => ({
  post: vi.fn(),
  authToken: { set: vi.fn(), remove: vi.fn() },
  refreshToken: { set: vi.fn(), remove: vi.fn() },
}))

vi.mock('../services/api', () => ({
  get: vi.fn(),
  post: mocks.post,
  patch: vi.fn(),
  uploadForm: vi.fn(),
  authToken: mocks.authToken,
  refreshToken: mocks.refreshToken,
}))

import { authService } from '../services/authService'

beforeEach(() => {
  mocks.post.mockReset()
  mocks.post.mockResolvedValue({ access: 'access-token', refresh: 'refresh-token', user: {} })
})

describe('authService.googleLogin', () => {
  it('sends the selected role when signing up with Google', async () => {
    await authService.googleLogin('google-token', 'seller')

    expect(mocks.post).toHaveBeenCalledWith('/auth/google/', {
      token: 'google-token',
      role: 'seller',
    })
  })

  it('omits the role for existing Google sign-ins', async () => {
    await authService.googleLogin('google-token')

    expect(mocks.post).toHaveBeenCalledWith('/auth/google/', {
      token: 'google-token',
    })
  })
})
