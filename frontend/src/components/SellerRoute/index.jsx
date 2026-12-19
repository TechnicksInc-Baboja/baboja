import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { useApp } from '../../context/AppContext'

export default function SellerRoute() {
  const { isAuthenticated, isSeller, initializing } = useApp()
  const location = useLocation()

  if (initializing) {
    return (
      <div className="br-loading" style={{ height: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <div className="br-spinner" /><span>Loading…</span>
      </div>
    )
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" replace state={{ from: `${location.pathname}${location.search}` }} />
  }
  if (!isSeller) return <Navigate to="/" replace />
  return <Outlet />
}
