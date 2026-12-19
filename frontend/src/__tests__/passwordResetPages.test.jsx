// Forgot/reset password pages call the auth API and report the outcome.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'

const forgotPassword = vi.hoisted(() => vi.fn())
const resetPassword = vi.hoisted(() => vi.fn())
const publicSettings = vi.hoisted(() => vi.fn())

vi.mock('../services/authService', () => ({
  authService: { forgotPassword, resetPassword },
}))

vi.mock('../services/adminService', () => ({
  adminService: { publicSettings },
}))

import ForgotPasswordPage from '../pages/ForgotPassword'
import ResetPasswordPage from '../pages/ResetPassword'

beforeEach(() => {
  vi.clearAllMocks()
  publicSettings.mockResolvedValue({ platform_name: 'BuyerDriven' })
})

describe('ForgotPasswordPage', () => {
  it('sends the email and shows the generic success message', async () => {
    forgotPassword.mockResolvedValue({ expires_in_minutes: 30 })
    render(
      <MemoryRouter>
        <ForgotPasswordPage />
      </MemoryRouter>,
    )

    await userEvent.type(screen.getByPlaceholderText('john@example.com'), 'buyer@example.com')
    await userEvent.click(screen.getByRole('button', { name: /send reset link/i }))

    expect(forgotPassword).toHaveBeenCalledWith('buyer@example.com')
    expect(await screen.findByText(/if an account exists for buyer@example.com/i)).toBeInTheDocument()
    expect(screen.getByText(/expires in 30 minutes/i)).toBeInTheDocument()
  })

  it('shows a server error without revealing account existence', async () => {
    forgotPassword.mockRejectedValue(Object.assign(new Error('Request failed'), {
      data: { detail: 'Something went wrong.' },
    }))
    render(
      <MemoryRouter>
        <ForgotPasswordPage />
      </MemoryRouter>,
    )

    await userEvent.type(screen.getByPlaceholderText('john@example.com'), 'buyer@example.com')
    await userEvent.click(screen.getByRole('button', { name: /send reset link/i }))

    expect(await screen.findByText('Something went wrong.')).toBeInTheDocument()
  })
})

describe('ResetPasswordPage', () => {
  function renderReset() {
    return render(
      <MemoryRouter initialEntries={['/reset-password/uid123/tok456']}>
        <Routes>
          <Route path="/reset-password/:uid/:token" element={<ResetPasswordPage />} />
        </Routes>
      </MemoryRouter>,
    )
  }

  it('submits uid, token and the new password', async () => {
    resetPassword.mockResolvedValue({ detail: 'ok' })
    renderReset()

    const [newPassword, confirmPassword] = screen.getAllByPlaceholderText('••••••••')
    await userEvent.type(newPassword, 'NewPass123!')
    await userEvent.type(confirmPassword, 'NewPass123!')
    await userEvent.click(screen.getByRole('button', { name: /reset password/i }))

    expect(resetPassword).toHaveBeenCalledWith({
      uid: 'uid123',
      token: 'tok456',
      password: 'NewPass123!',
      password2: 'NewPass123!',
    })
    expect(await screen.findByText(/password has been reset/i)).toBeInTheDocument()
  })

  it('stops mismatched passwords before calling the API', async () => {
    renderReset()

    const [newPassword, confirmPassword] = screen.getAllByPlaceholderText('••••••••')
    await userEvent.type(newPassword, 'NewPass123!')
    await userEvent.type(confirmPassword, 'Different123!')
    await userEvent.click(screen.getByRole('button', { name: /reset password/i }))

    expect(await screen.findByText('Passwords do not match.')).toBeInTheDocument()
    expect(resetPassword).not.toHaveBeenCalled()
  })

  it('shows the API rejection for an expired link', async () => {
    resetPassword.mockRejectedValue(Object.assign(new Error('Bad Request'), {
      data: { token: ['This password reset link is invalid or has expired.'] },
    }))
    renderReset()

    const [newPassword, confirmPassword] = screen.getAllByPlaceholderText('••••••••')
    await userEvent.type(newPassword, 'NewPass123!')
    await userEvent.type(confirmPassword, 'NewPass123!')
    await userEvent.click(screen.getByRole('button', { name: /reset password/i }))

    expect(await screen.findByText('This password reset link is invalid or has expired.')).toBeInTheDocument()
  })
})
