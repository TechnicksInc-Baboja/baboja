import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { useApp } from '../../context/AppContext'

const STAFF_ADMIN_PATHS = [
  '/admin/orders',
  '/admin/disputes',
  '/admin/demands',
  '/admin/offers',
  '/admin/users',
  '/admin/calls',
]

export default function StaffRoute() {
  const { isAuthenticated, isStaffOnly, initializing, user } = useApp()
  const { pathname } = useLocation()

  if (initializing) {
    return (
      <div className="br-loading" style={{ height: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <div className="br-spinner" /><span>Loading…</span>
      </div>
    )
  }

  if (!isAuthenticated) return <Navigate to="/login" replace />
  if (!isStaffOnly) return <Navigate to="/" replace />
  if (user?.staff_active === false) return <Navigate to="/" replace />

  const isChief = user?.staff_role === 'chief'
  const staffCanOpenPath = (
    pathname === '/admin'
    || STAFF_ADMIN_PATHS.some((path) => pathname === path || pathname.startsWith(`${path}/`))
  )
  if (!isChief && !staffCanOpenPath) return <Navigate to="/admin" replace />

  return <Outlet />
}
