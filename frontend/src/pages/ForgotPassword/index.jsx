import { useState, useEffect } from 'react'
import { Mail } from 'lucide-react'
import { Link } from 'react-router-dom'
import { ROUTES } from '../../utils/constants'
import { authService } from '../../services/authService'
import { adminService } from '../../services/adminService'

function apiError(err, fallback) {
  const data = err?.data ?? {}
  const first = (value) => (Array.isArray(value) ? value[0] : value)
  return first(data.email) || first(data.detail) || err?.message || fallback
}

export default function ForgotPasswordPage() {
  const [platformName, setPlatformName] = useState('BuyerDriven')
  const [email, setEmail] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [sent, setSent] = useState(false)
  const [expiresIn, setExpiresIn] = useState(60)
  const [error, setError] = useState(null)

  useEffect(() => {
    adminService.publicSettings().then((data) => {
      if (data?.platform_name) setPlatformName(data.platform_name)
    }).catch(() => {})
  }, [])

  const handleSubmit = async (e) => {
    e.preventDefault()
    setError(null)
    setSubmitting(true)
    try {
      const data = await authService.forgotPassword(email.trim())
      if (data?.expires_in_minutes) setExpiresIn(data.expires_in_minutes)
      setSent(true)
    } catch (err) {
      setError(apiError(err, 'Could not send the reset email. Please try again.'))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="auth-page login-page">
      <div className="auth-card">
        <div className="auth-logo">
          <img src="/logo-main.png" alt={platformName} />
        </div>
        <div className="auth-icon-wrap">
          <Mail size={24} color="#FF6B35" strokeWidth={1.5} />
        </div>

        {sent ? (
          <>
            <h1 className="auth-title">Check your email</h1>
            <p className="auth-subtitle">
              If an account exists for {email.trim()}, we've sent a link to reset your password.
              The link expires in {expiresIn} minutes.
            </p>
            <p className="auth-footer">
              <Link to={ROUTES.LOGIN} className="auth-link">Back to sign in</Link>
            </p>
          </>
        ) : (
          <>
            <h1 className="auth-title">Forgot password?</h1>
            <p className="auth-subtitle">
              Enter the email address for your account and we'll send you a link to choose a new password.
            </p>

            {error && <div className="auth-error">{error}</div>}

            <form className="auth-form" onSubmit={handleSubmit}>
              <div className="auth-field">
                <label className="auth-label">Email</label>
                <input
                  type="email"
                  className="auth-input"
                  placeholder="john@example.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                />
              </div>
              <button type="submit" className="auth-btn" disabled={submitting}>
                {submitting ? 'Sending…' : 'Send reset link'}
              </button>
            </form>

            <p className="auth-footer">
              Remembered it?{' '}
              <Link to={ROUTES.LOGIN} className="auth-link">Sign in</Link>
            </p>
          </>
        )}
      </div>
    </div>
  )
}
