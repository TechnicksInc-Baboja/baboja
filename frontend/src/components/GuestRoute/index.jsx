import { Suspense } from 'react'
import { Navigate, Outlet } from 'react-router-dom'
import { useApp } from '../../context/AppContext'
import RouteBoundary, { RouteFallback } from '../RouteBoundary'

export default function GuestRoute({ guestOnly = true }) {
  const { isAuthenticated, isStaffOnly, initializing } = useApp()

  if (initializing) {
    return (
      <div className="br-loading" style={{ height: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <div className="br-spinner" /><span>Loading…</span>
      </div>
    )
  }

  if (guestOnly && isAuthenticated) {
    return <Navigate to={isStaffOnly ? '/admin' : '/dashboard'} replace />
  }

  return (
    <RouteBoundary fullScreen>
      <Suspense fallback={<RouteFallback fullScreen />}>
        <Outlet />
      </Suspense>
    </RouteBoundary>
  )
}
