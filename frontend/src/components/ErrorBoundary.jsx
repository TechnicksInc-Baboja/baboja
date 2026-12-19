import { Component } from 'react'

/**
 * Top-level render error boundary.
 *
 * Without one, a single render error (corrupt cached data, unexpected API
 * shape) unmounts the whole tree and leaves a blank page with no way to
 * recover. The fallback offers a reload and a sign-out escape hatch.
 */
export default class ErrorBoundary extends Component {
  state = { error: null }

  static getDerivedStateFromError(error) {
    return { error }
  }

  componentDidCatch(error, info) {
    console.error('Unhandled render error:', error, info?.componentStack)
  }

  handleSignOut = () => {
    localStorage.removeItem('rd_access_token')
    localStorage.removeItem('rd_refresh_token')
    localStorage.removeItem('rd_user')
    window.location.href = '/login'
  }

  render() {
    if (!this.state.error) return this.props.children
    return (
      <div
        role="alert"
        style={{
          minHeight: '100vh',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 12,
          padding: 24,
          textAlign: 'center',
          background: '#F8F9FA',
          color: '#1A1A1A',
          fontFamily: 'inherit',
        }}
      >
        <h1 style={{ fontSize: 22, fontWeight: 700, margin: 0 }}>Something went wrong</h1>
        <p style={{ fontSize: 14, color: '#6C757D', margin: 0, maxWidth: 420 }}>
          The page could not be displayed. Reloading usually fixes it. If it keeps
          happening, sign out and back in.
        </p>
        <div style={{ display: 'flex', gap: 10, marginTop: 8 }}>
          <button
            type="button"
            onClick={() => window.location.reload()}
            style={{
              padding: '10px 18px',
              borderRadius: 8,
              border: 'none',
              background: '#FF6B35',
              color: '#fff',
              fontWeight: 600,
              fontSize: 14,
              cursor: 'pointer',
            }}
          >
            Reload
          </button>
          <button
            type="button"
            onClick={this.handleSignOut}
            style={{
              padding: '10px 18px',
              borderRadius: 8,
              border: '1px solid #DEE2E6',
              background: '#fff',
              color: '#1A1A1A',
              fontWeight: 600,
              fontSize: 14,
              cursor: 'pointer',
            }}
          >
            Sign out
          </button>
        </div>
      </div>
    )
  }
}
