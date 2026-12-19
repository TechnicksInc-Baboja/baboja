import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { useApp } from '../../context/AppContext'

export default function ProtectedRoute() {
  const { isAuthenticated, initializing } = useApp()
  const location = useLocation()

  if (initializing) {
    return (
      <div className="br-loading" style={{ height: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <div className="br-spinner" /><span>Loading…</span>
      </div>
    )
  }

  return isAuthenticated ? <Outlet /> : (
    <Navigate
      to="/login"
      replace
      state={{ from: `${location.pathname}${location.search}` }}
    />
  )
}
