import { useState, useEffect } from 'react'
import { Lock } from 'lucide-react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { useGoogleLogin } from '@react-oauth/google'
import { ROUTES } from '../../utils/constants'
import { useApp } from '../../context/AppContext'
import { adminService } from '../../services/adminService'

export default function LoginPage() {
  const { login, googleLogin, submitting, error, setError, clearError, isAuthenticated, isBuyer, isSeller, isStaffOnly } = useApp()
  const [platformName, setPlatformName] = useState('BuyerDriven')

  useEffect(() => {
    adminService.publicSettings().then((data) => {
      if (data?.platform_name) setPlatformName(data.platform_name)
    }).catch(() => {})
  }, [])

  const nav = useNavigate()
  const location = useLocation()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const requestedReturn = location.state?.from
  const loginDestination = typeof requestedReturn === 'string'
    && /^\/offers\/create\?buyer_request=\d+(?:&|$)/.test(requestedReturn)
    ? requestedReturn
    : '/dashboard'

  useEffect(() => {
    if (isAuthenticated) {
      nav(isStaffOnly ? '/admin' : isSeller ? loginDestination : '/dashboard', { replace: true })
    }
  }, [isAuthenticated, isBuyer, isSeller, isStaffOnly, loginDestination, nav])

  const handleGoogle = useGoogleLogin({
    onSuccess: async (tokenResponse) => {
      const token = tokenResponse.id_token || tokenResponse.access_token
      if (!token) {
        setError('Google sign-in failed. No token received.')
        return
      }
      try {
        await googleLogin(token)
      } catch { /* error is set in context */ }
    },
    onError: () => setError('Google sign-in failed. Please try again.'),
    onNonOAuthError: (err) => setError(
      err?.type === 'popup_failed_to_open'
        ? 'Google sign-in was blocked. Please allow popups for this site and try again.'
        : 'Google sign-in was cancelled.'
    ),
    flow: 'implicit',
  })

  const handleSubmit = async (e) => {
    e.preventDefault()
    clearError()
    try { await login(email, password) }
    catch { /* error is set in context */ }
  }

  return (
    <div className="auth-page login-page">
      <div className="auth-card">
        <div className="auth-logo">
          <img src="/logo-main.png" alt={platformName} />
        </div>
        <div className="auth-icon-wrap">
          <Lock size={24} color="#FF6B35" strokeWidth={1.5} />
        </div>
        <h1 className="auth-title">Sign In</h1>
        <p className="auth-subtitle">Welcome back. Sign in to continue to your Marketplace account.</p>

        {error && <div className="auth-error">{error}</div>}

        <div className="auth-social">
          <button className="auth-social-btn" type="button" onClick={() => handleGoogle()}>
            <svg width="18" height="18" viewBox="0 0 24 24"><path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1z"/><path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/><path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"/><path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/></svg>
            Continue with Google
          </button>
{/* 
          <button className="auth-social-btn" type="button">
            <svg width="18" height="18" viewBox="0 0 24 24"><path fill="#00A4EF" d="M11.4 24H2.9a1.9 1.9 0 0 1-1.9-1.9V1.9C1 .85 1.85 0 2.9 0h18.2A1.9 1.9 0 0 1 23 1.9v5.4c0 .4-.3.7-.7.7h-3.7c-.4 0-.7.3-.7.7v3.7c0 .4-.3.7-.7.7h-3.7c-.4 0-.7.3-.7.7v3.7c0 .4-.3.7-.7.7h-3.7c-.4 0-.7.3-.7.7V24z"/><path fill="#fff" d="M12 2.5c-.8 0-1.5.7-1.5 1.5s.7 1.5 1.5 1.5 1.5-.7 1.5-1.5-.7-1.5-1.5-1.5zm-1 5h2v10h-2V7.5z"/></svg>
            Continue with Microsoft
          </button>
          <button className="auth-social-btn" type="button">
            <svg width="18" height="18" viewBox="0 0 24 24"><path fill="#000" d="M17.05 20.28c-.98.95-2.05.8-3.08.35-1.09-.46-2.09-.48-3.24 0-1.44.62-2.2.44-3.06-.35C2.79 15.25 3.51 7.59 9.05 7.31c1.35.07 2.29.74 3.08.8 1.18-.24 2.31-.93 3.57-.84 1.51.12 2.65.72 3.4 1.8-3.12 1.87-2.38 5.98.48 7.13-.57 1.5-1.31 2.99-2.54 4.09zM12.03 7.25c-.15-2.23 1.66-4.07 3.74-4.25.29 2.58-2.34 4.5-3.74 4.25z"/></svg>
            Continue with Apple
          </button>
*/}
        </div>

        <div className="auth-divider">
          <span className="auth-divider-line" />
          <span className="auth-divider-text">or</span>
          <span className="auth-divider-line" />
        </div>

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
          <div className="auth-field">
            <div className="auth-label-row">
              <label className="auth-label">Password</label>
              <Link to={ROUTES.FORGOT_PASSWORD} className="auth-link auth-forgot-link">
                Forgot password?
              </Link>
            </div>
            <input
              type="password"
              className="auth-input"
              placeholder="••••••••"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
          </div>
          <button type="submit" className="auth-btn" disabled={submitting}>
            {submitting ? 'Signing in…' : 'Sign In'}
          </button>
        </form>

        <p className="auth-footer">
          Don't have an account?{' '}
          <Link to={ROUTES.REGISTER} className="auth-link">Create one</Link>
        </p>
      </div>
    </div>
  )
}
