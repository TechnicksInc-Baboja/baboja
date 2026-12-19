import { Suspense } from 'react'
import { Outlet, useLocation } from 'react-router-dom'
import Sidebar from '../Sidebar'
import Header from '../Header'
import CategoryModal from '../modals/CategoryModal'
import BottomNav from '../BottomNav'
import RightPanel from '../RightPanel'
import ChatDock from '../ChatDock'
import RouteBoundary, { RouteFallback } from '../RouteBoundary'
import { useApp } from '../../context/AppContext'
import usePushNotifications from '../../hooks/usePushNotifications'
import { RightPanelProvider } from '../../context/RightPanelContext'
import './AdminLightTheme.css'

/**
 * Layout — shell that wraps all authenticated routes.
 *
 * Structure:
 *   <app-layout>
 *     <drawer-overlay />     ← dark backdrop on mobile (when sidebar open)
 *     <Sidebar />            ← collapsible nav drawer
 *     <main>
 *       <Header />           ← top bar
 *       <page-body>
 *         <Outlet />         ← active page renders here
 *       </page-body>
 *     </main>
 *     <BottomNav />          ← mobile bottom tabs
 *     [CategoryModal]        ← mounted globally
 *   </app-layout>
 */
export default function Layout() {
  usePushNotifications()
  const location = useLocation()
  const {
    sidebarOpen, collapseSidebar,
    categoryModalOpen, closeCategoryModal,
    isStaffOnly,
  } = useApp()
  const isAdminLayout = isStaffOnly && location.pathname.startsWith('/admin')

  return (
    <div className={`app-layout${isAdminLayout ? ' app-layout--admin' : ''}`}>

      {/* Full sidebar overlay; clicking outside collapses it to the compact rail. */}
      <div
        className={`drawer-overlay${sidebarOpen ? ' drawer-overlay--show' : ''}`}
        onClick={collapseSidebar}
        aria-hidden="true"
      />

      <Sidebar />

      <main className="main-area">
        <RightPanelProvider>
          <Header />
          <div className="main-content-row">
            <div className={`page-body${isStaffOnly && location.pathname.startsWith('/admin') ? ' admin-light' : ''}`}>
              {/* Each child route renders its own page-left / page-right */}
              <RouteBoundary>
                <Suspense fallback={<RouteFallback />}>
                  <Outlet />
                </Suspense>
              </RouteBoundary>
            </div>
            <RightPanel />
          </div>
        </RightPanelProvider>

        {/* Popup chat dock — lower-left, hidden on /chat and /admin */}
        <ChatDock />
      </main>

      <BottomNav />

      {categoryModalOpen && <CategoryModal onClose={closeCategoryModal} />}
    </div>
  )
}
