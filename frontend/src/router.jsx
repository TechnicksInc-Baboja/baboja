import { createBrowserRouter, Outlet } from 'react-router-dom'

import { AppProvider } from './context/AppContext'
import Layout            from './components/Layout'
import ProtectedRoute    from './components/ProtectedRoute'
import StaffRoute        from './components/StaffRoute'
import GuestRoute        from './components/GuestRoute'
import BuyerRoute        from './components/BuyerRoute'
import SellerRoute       from './components/SellerRoute'
import FeatureGate       from './components/FeatureGate'
import BuyerExploreRedirect from './components/BuyerExploreRedirect'
import IncomingCallAlert from './components/IncomingCallAlert'

// Pages are split into their own chunks. The shell (layout, navigation,
// guards) stays in the main bundle so the app frame paints immediately.
import {
  LoginPage, RegisterPage, ForgotPasswordPage, ResetPasswordPage,
  AllDemandsPage, DashboardPage, BuyerRequestsPage,
  CreateBuyerRequest, BuyerRequestDetail, OffersPage, CreateOffer, OrdersPage,
  OrderDetail, DisputesPage, DisputeDetail, WalletPage, PaymentSuccessPage,
  DeclinedPage, MessagesPage, ChatAppPage, NotificationsPage, ProfilePage,
  AdminDashboard, AdminUsers, AdminWallets, WalletDetail, AdminEscrows,
  EscrowDetail, AdminDemands, DemandDetail, AdminOffers, OfferDetail,
  AdminDisputes, AdminDisputeDetail, AdminRisk, AdminRiskUser, AdminRiskAlerts,
  AdminRiskActivity, AdminCalls, AdminStaff, AdminAuditLog, AdminAnalytics, AdminRevenue,
  AdminMatchingEngine, AdminMatchingAnalytics, AdminDiscovery, AdminOrders, AdminCategories,
  AdminSettings, AdminWalletSettings, AdminFees, AdminOrderDetail, BrowseDemands,
  SellerProfilePage, BuyerProfilePage, SearchResults, ExplorePage, ReelsPage,
  NotFoundPage, FollowersFollowingPage, RecommendationPreferencesPage,
} from './pages/lazyPages'

export const router = createBrowserRouter([
  {
    element: <AppProvider><><Outlet /><IncomingCallAlert /></></AppProvider>,
    children: [
      // Public auth pages (no Layout)
      { element: <GuestRoute />, children: [
        { path: '/login',    element: <LoginPage /> },
        { path: '/register', element: <RegisterPage /> },
        { path: '/forgot-password', element: <ForgotPasswordPage /> },
      ]},
      // Reset links must open even when another account is signed in.
      { element: <GuestRoute guestOnly={false} />, children: [
        { path: '/reset-password/:uid/:token', element: <ResetPasswordPage /> },
      ]},
      // Public app page (with Layout)
      {
        path: '/',
        element: <Layout />,
        children: [
          { index: true, element: <BuyerExploreRedirect><AllDemandsPage /></BuyerExploreRedirect> },
          { path: 'buyer-requests/:id', element: <BuyerRequestDetail /> },
          { path: 'explore', element: (
            <FeatureGate
              flag="explore_enabled"
              title="Explore is unavailable"
              message="An administrator has paused Explore. Your Feed and buyer demands are unaffected."
            >
              <ExplorePage />
            </FeatureGate>
          ) },
          // Protected app pages
          { element: <ProtectedRoute />, children: [
            { path: 'search',          element: <SearchResults /> },
            { path: 'sellers/:id/profile', element: <SellerProfilePage /> },
            { path: 'buyers/:id/profile', element: <BuyerProfilePage /> },
            { path: 'dashboard',                element: <DashboardPage /> },
            { element: <BuyerRoute />, children: [
              { path: 'buyer-requests',          element: <BuyerRequestsPage /> },
              { path: 'buyer-requests/create',   element: <CreateBuyerRequest /> },
            ]},
            { path: 'reels',                     element: (
              <FeatureGate
                flag="reels_enabled"
                title="Reels are unavailable"
                message="The platform has paused Reels for now. Your Feed and buyer demands are unaffected."
              >
                <ReelsPage />
              </FeatureGate>
            ) },
            { path: 'recommendations',           element: (
              <FeatureGate
                flag="behavioural_personalisation_enabled"
                title="Recommendation preferences are unavailable"
                message="Personalisation is currently managed platform-wide. Your Feed and buyer demands are unaffected."
              >
                <RecommendationPreferencesPage />
              </FeatureGate>
            ) },
            { path: 'recommendation-preferences', element: (
              <FeatureGate
                flag="behavioural_personalisation_enabled"
                title="Recommendation preferences are unavailable"
                message="Personalisation is currently managed platform-wide. Your Feed and buyer demands are unaffected."
              >
                <RecommendationPreferencesPage />
              </FeatureGate>
            ) },
            { path: 'offers',                    element: <OffersPage /> },
            { element: <SellerRoute />, children: [
              { path: 'offers/create',           element: <CreateOffer /> },
            ]},
            { path: 'orders',                  element: <OrdersPage /> },
            { path: 'orders/:id',              element: <OrderDetail /> },
            { path: 'disputes',                element: <DisputesPage /> },
            { path: 'disputes/:id',            element: <DisputeDetail /> },
            { path: 'browse',             element: <BuyerExploreRedirect><BrowseDemands /></BuyerExploreRedirect> },
            { path: 'wallet',                element: <WalletPage /> },
            { path: 'wallet/success',        element: <PaymentSuccessPage /> },
            { path: 'wallet/declined',        element: <DeclinedPage /> },
            // Standalone Chat app. The existing Messages page remains at
            // `/messages` so its behaviour and deep links are unchanged.
            { path: 'messages',           element: <MessagesPage /> },
            { path: 'chat',               element: <ChatAppPage /> },
            { path: 'notifications',      element: <NotificationsPage /> },
            { path: 'profile',            element: <ProfilePage /> },
            { path: 'followers',          element: <FollowersFollowingPage /> },
            { element: <StaffRoute />, children: [
              { path: 'admin',              element: <AdminDashboard /> },
              { path: 'admin/users',        element: <AdminUsers /> },
              { path: 'admin/wallets',          element: <AdminWallets /> },
              { path: 'admin/wallets/:id',      element: <WalletDetail /> },
              { path: 'admin/wallet-settings',  element: <AdminWalletSettings /> },
              { path: 'admin/fees',             element: <AdminFees /> },
              { path: 'admin/escrows',      element: <AdminEscrows /> },
              { path: 'admin/escrows/:id',  element: <EscrowDetail /> },
              { path: 'admin/demands',      element: <AdminDemands /> },
              { path: 'admin/demands/:id',  element: <DemandDetail /> },
              { path: 'admin/offers',       element: <AdminOffers /> },
              { path: 'admin/offers/:id',   element: <OfferDetail /> },
              { path: 'admin/disputes',     element: <AdminDisputes /> },
              { path: 'admin/disputes/:id', element: <AdminDisputeDetail /> },
              { path: 'admin/risk',            element: <AdminRisk /> },
              { path: 'admin/risk/alerts',     element: <AdminRiskAlerts /> },
              { path: 'admin/risk/activity',   element: <AdminRiskActivity /> },
              { path: 'admin/risk/:userId',    element: <AdminRiskUser /> },
              { path: 'admin/calls',           element: <AdminCalls /> },
              { path: 'admin/staff',         element: <AdminStaff /> },
              { path: 'admin/orders',        element: <AdminOrders /> },
              { path: 'admin/orders/:id',    element: <AdminOrderDetail /> },
              { path: 'admin/categories',    element: <AdminCategories /> },
              { path: 'admin/settings',      element: <AdminSettings /> },
              { path: 'admin/analytics',     element: <AdminAnalytics /> },
              { path: 'admin/revenue',       element: <AdminRevenue /> },
              { path: 'admin/audit-log',     element: <AdminAuditLog /> },
              { path: 'admin/matching',              element: <AdminMatchingEngine /> },
              { path: 'admin/matching/analytics',    element: <AdminMatchingAnalytics /> },
              { path: 'admin/discovery',             element: <AdminDiscovery /> },
            ]},
          ]},
          { path: '*', element: <NotFoundPage /> },
        ],
      },
    ],
  },
])
