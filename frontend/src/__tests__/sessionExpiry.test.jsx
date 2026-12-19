// Regression: when the API client gives up on a token refresh it clears the
// stored session and broadcasts SESSION_EXPIRED_EVENT. The app must drop its
// in-memory user, otherwise the sidebar keeps polling
// /conversations/unread-count/ with no token and the server logs a 401 every
// 30 seconds.
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen, waitFor, act } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

import { AppProvider, useApp } from '../context/AppContext'
import { authToken, refreshToken, SESSION_EXPIRED_EVENT } from '../services/api'

function Probe() {
  const { user, isAuthenticated } = useApp()
  return (
    <div data-testid="state">
      {user ? `user:${user.id}` : 'none'}|{String(isAuthenticated)}
    </div>
  )
}

describe('session expiry', () => {
  beforeEach(() => {
    localStorage.clear()
    // jsdom does not implement matchMedia; AppProvider reads it on mount.
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      value: vi.fn().mockImplementation((query) => ({
        matches: false,
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })),
    })
    authToken.set('expired-access')
    refreshToken.set('expired-refresh')
    localStorage.setItem(
      'rd_user',
      JSON.stringify({ id: 1, is_staff: false, role: 'buyer' }),
    )
  })

  it('clears the in-memory user when the session expires', async () => {
    render(
      <MemoryRouter>
        <AppProvider>
          <Probe />
        </AppProvider>
      </MemoryRouter>,
    )

    await waitFor(() => {
      expect(screen.getByTestId('state')).toHaveTextContent('user:1|true')
    })

    act(() => {
      authToken.remove()
      refreshToken.remove()
      window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT))
    })

    await waitFor(() => {
      expect(screen.getByTestId('state')).toHaveTextContent('none|false')
    })
  })
})
