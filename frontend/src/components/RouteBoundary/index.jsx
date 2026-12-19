import { Component } from 'react'
import { useLocation } from 'react-router-dom'

export function RouteFallback({ fullScreen = false }) {
  return (
    <div
      className="br-loading"
      style={fullScreen
        ? { height: '100vh', justifyContent: 'center' }
        : { minHeight: '40vh', justifyContent: 'center' }}
    >
      <div className="br-spinner" />
    </div>
  )
}

class Boundary extends Component {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  render() {
    if (!this.state.failed) return this.props.children
    return (
      <div
        className="br-loading"
        style={this.props.fullScreen
          ? { height: '100vh', justifyContent: 'center' }
          : { minHeight: '40vh', justifyContent: 'center' }}
      >
        <p style={{ fontWeight: 600, color: 'var(--secondary)' }}>This page could not be loaded.</p>
        <p>Check your connection and try again.</p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          style={{
            border: 'none', borderRadius: 'var(--radius-sm)', cursor: 'pointer',
            background: 'var(--primary)', color: 'var(--white)', padding: '10px 18px',
            fontWeight: 600, fontSize: 14,
          }}
        >
          Reload page
        </button>
      </div>
    )
  }
}

export default function RouteBoundary({ children, fullScreen = false }) {
  const location = useLocation()
  // A failed chunk should not poison later navigations in the same tab.
  return <Boundary key={location.key} fullScreen={fullScreen}>{children}</Boundary>
}
