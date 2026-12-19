import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { useApp } from '../../context/AppContext'

export default function BuyerRoute() {
  const { isAuthenticated, isBuyer, isStaffOnly, initializing, user } = useApp()
  const { pathname } = useLocation()

  if (initializing) {
    return (
      <div className="br-loading" style={{ height: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <div className="br-spinner" /><span>Loading…</span>
      </div>
    )
  }

  if (!isAuthenticated) return <Navigate to="/login" replace />
  const activeStaffCanCreateDemand = (
    isStaffOnly
    && user?.staff_active !== false
    && ['chief', 'staff'].includes(user?.staff_role)
    && pathname === '/buyer-requests/create'
  )
  if (!isBuyer && !activeStaffCanCreateDemand) return <Navigate to="/" replace />
  return <Outlet />
}
