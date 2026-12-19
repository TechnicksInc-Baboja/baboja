import { useState, useEffect } from 'react'
import { KeyRound } from 'lucide-react'
import { Link, useParams } from 'react-router-dom'
import { ROUTES } from '../../utils/constants'
import { authService } from '../../services/authService'
import { adminService } from '../../services/adminService'

function splitName(name) {
  const pascal = name.match(/^([A-Z][a-z]+)([A-Z].*)$/)
  if (pascal) return [pascal[1], pascal[2]]
  const mid = Math.max(1, Math.floor(name.length / 2))
  return [name.slice(0, mid), name.slice(mid) || name.slice(0, 1)]
}

function apiError(err, fallback) {
  const data = err?.data ?? {}
  const first = (value) => (Array.isArray(value) ? value[0] : value)
  return first(data.token) || first(data.password2) || first(data.password)
    || first(data.detail) || err?.message || fallback
}

export default function ResetPasswordPage() {
  const { uid, token } = useParams()
  const [platformName, setPlatformName] = useState('BuyerDriven')
  const logoParts = splitName(platformName)
  const [password, setPassword] = useState('')
  const [password2, setPassword2] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [done, setDone] = useState(false)
  const [error, setError] = useState(null)

  useEffect(() => {
    adminService.publicSettings().then((data) => {
      if (data?.platform_name) setPlatformName(data.platform_name)
    }).catch(() => {})
  }, [])

  useEffect(() => {
    if (!uid || !token) {
      setError('This password reset link is invalid or has expired.')
    }
  }, [uid, token])

  const handleSubmit = async (e) => {
    e.preventDefault()
    setError(null)
    if (password !== password2) {
      setError('Passwords do not match.')
      return
    }
    setSubmitting(true)
    try {
      await authService.resetPassword({ uid, token, password, password2 })
      setDone(true)
    } catch (err) {
      setError(apiError(err, 'Could not reset your password. Please request a new link.'))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="auth-page login-page">
      <div className="auth-card">
        <div className="auth-logo">
          <span className="sb-logo-buyer">{logoParts[0]}</span><span className="sb-logo-driven">{logoParts[1]}</span>
        </div>
        <div className="auth-icon-wrap">
          <KeyRound size={24} color="#FF6B35" strokeWidth={1.5} />
        </div>

        {done ? (
          <>
            <h1 className="auth-title">Password changed</h1>
            <p className="auth-subtitle">
              Your password has been reset. You can now sign in with the new password.
            </p>
            <p className="auth-footer">
              <Link to={ROUTES.LOGIN} className="auth-link">Go to sign in</Link>
            </p>
          </>
        ) : (
          <>
            <h1 className="auth-title">Choose a new password</h1>
            <p className="auth-subtitle">Set a new password for your account.</p>

            {error && <div className="auth-error">{error}</div>}

            <form className="auth-form" onSubmit={handleSubmit}>
              <div className="auth-field">
                <label className="auth-label">New password</label>
                <input
                  type="password"
                  className="auth-input"
                  placeholder="••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  minLength={8}
                  required
                />
              </div>
              <div className="auth-field">
                <label className="auth-label">Confirm password</label>
                <input
                  type="password"
                  className="auth-input"
                  placeholder="••••••••"
                  value={password2}
                  onChange={(e) => setPassword2(e.target.value)}
                  minLength={8}
                  required
                />
              </div>
              <button type="submit" className="auth-btn" disabled={submitting}>
                {submitting ? 'Saving…' : 'Reset password'}
              </button>
            </form>

            <p className="auth-footer">
              <Link to={ROUTES.FORGOT_PASSWORD} className="auth-link">Request a new link</Link>
            </p>
          </>
        )}
      </div>
    </div>
  )
}
