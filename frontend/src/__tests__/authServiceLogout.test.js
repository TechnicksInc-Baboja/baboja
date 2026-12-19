// Regression: logging out must revoke the refresh token server-side instead of
// only deleting it from localStorage, and must still sign the user out when
// the revocation request cannot reach the server.
import { describe, it, expect, vi, beforeEach } from 'vitest'

const post = vi.hoisted(() => vi.fn())
const removeToken = vi.hoisted(() => vi.fn())
const getRefresh = vi.hoisted(() => vi.fn(() => 'refresh-token'))

vi.mock('../services/api', () => ({
  get: vi.fn(),
  post,
  patch: vi.fn(),
  uploadForm: vi.fn(),
  authToken: { get: vi.fn(() => 'access-token'), set: vi.fn(), remove: removeToken },
  refreshToken: { get: getRefresh, set: vi.fn(), remove: removeToken },
}))

import { authService } from '../services/authService'

describe('authService.logout', () => {
  beforeEach(() => {
    post.mockReset()
    removeToken.mockReset()
    getRefresh.mockReset().mockReturnValue('refresh-token')
  })

  it('revokes the refresh token and clears the local session', async () => {
    post.mockResolvedValue(undefined)

    await authService.logout()

    expect(post).toHaveBeenCalledWith('/auth/logout/', { refresh: 'refresh-token' })
    expect(removeToken).toHaveBeenCalledTimes(2)
  })

  it('still clears the local session when revocation fails', async () => {
    post.mockRejectedValue(new Error('Network down'))

    await authService.logout()

    expect(removeToken).toHaveBeenCalledTimes(2)
  })

  it('clears the local session without a request when no refresh token exists', async () => {
    getRefresh.mockReturnValue(null)

    await authService.logout()

    expect(post).not.toHaveBeenCalled()
    expect(removeToken).toHaveBeenCalledTimes(2)
  })
})
