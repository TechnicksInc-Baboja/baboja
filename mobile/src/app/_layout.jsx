import { Stack, usePathname } from 'expo-router'
import * as SplashScreen from 'expo-splash-screen'
import { StatusBar } from 'expo-status-bar'
import React, { useCallback, useEffect, useState } from 'react'
import { ActivityIndicator, Image, StyleSheet, Text, View } from 'react-native'
import { SafeAreaProvider } from 'react-native-safe-area-context'

import SideMenu from '../components/layout/SideMenu'
import BottomTabBar from '../components/layout/BottomTabBar'
import SideRail, { RAIL_WIDTH } from '../components/layout/SideRail'
import HeaderLeft from '../components/layout/HeaderLeft'
import IncomingCallMonitor from '../components/chat/IncomingCallMonitor'
import { DiscoveryProvider } from '../context/DiscoveryContext'
import { DrawerProvider, useDrawer } from '../context/DrawerContext'
import { NotificationBadgeProvider } from '../context/NotificationBadgeContext'
import { SessionProvider, useSession } from '../context/SessionContext'
import { colors, spacing, typography } from '../theme'

const { fontFamily } = typography

SplashScreen.preventAutoHideAsync().catch(() => {})
SplashScreen.setOptions({ fade: true, duration: 240 })

const backOnly = { headerLeft: () => <HeaderLeft showMenu={false} /> }

// Expo Go ignores native splash customization, so keep the branded fallback visible.
const MIN_BOOT_SCREEN_MS = 600

// Screens available to everyone, including signed-out visitors. The public
// marketplace (browse/search/detail) stays readable without an account.
const PUBLIC_SCREENS = [
  { name: 'index', options: { headerShown: false } },
  { name: 'browse', options: { title: 'All Demands' } },
  { name: 'explore', options: { title: 'Explore' } },
  { name: 'search', options: { title: 'Search' } },
  { name: 'buyer-requests/[id]', options: { title: 'Request Detail' } },
  { name: 'sellers/[id]', options: { title: 'Seller Profile' } },
  { name: 'buyers/[id]', options: { title: 'Buyer Profile' } },
]

// Screens that require an authenticated session. Stack.Protected removes these
// routes entirely for guests so deep links cannot render account data.
const PRIVATE_SCREENS = [
  { name: '(tabs)', options: { headerShown: false } },
  { name: 'reels', options: { title: 'Reels' } },
  { name: 'recommendations', options: { title: 'For You' } },
  { name: 'orders/[id]', options: { title: 'Order Detail' } },
  { name: 'orders/review', options: { title: 'Write a Review' } },
  { name: 'offers/create', options: { title: 'Submit Offer' } },
  { name: 'offers/compare', options: { title: 'Compare Offers' } },
  { name: 'offers/[id]', options: { title: 'Offer Detail' } },
  { name: 'messages/[id]', options: { title: 'Conversation' } },
  { name: 'chat/[id]', options: { title: 'Conversation' } },
  { name: 'calls/history', options: { title: 'Call history' } },
  { name: 'admin/calls', options: { title: 'Call monitoring' } },
  { name: 'disputes', options: { title: 'Disputes' } },
  { name: 'disputes/new', options: { title: 'Raise a Dispute' } },
  { name: 'disputes/[id]', options: { title: 'Dispute Detail' } },
]

// Guest-only auth screens. Signed-in users are redirected to their anchor.
const GUEST_SCREENS = [
  { name: 'login', options: { title: 'Sign In', ...backOnly } },
  { name: 'register', options: { title: 'Create Account', ...backOnly } },
  { name: 'forgot-password', options: { title: 'Forgot Password', ...backOnly } },
  { name: 'reset-password', options: { title: 'Reset Password', ...backOnly } },
]

function renderScreens(screens) {
  return screens.map(({ name, options }) => (
    <Stack.Screen key={name} name={name} options={options} />
  ))
}

function BootScreen() {
  return (
    <View style={styles.boot}>
      <View style={styles.bootContent}>
        <Image
          source={require('../../assets/images/logo-main.png')}
          style={styles.logo}
          resizeMode="contain"
          accessibilityLabel="BabOja"
        />
        <ActivityIndicator size="large" color={colors.primary} />
        <Text style={styles.bootText}>Loading your session…</Text>
      </View>
    </View>
  )
}

function RootNavigator({ showBootScreen }) {
  const { authReturnTo, isAuthenticated, isBuyer, loading, user } = useSession()
  const { isRailVisible, isRailExpanded, closeRail } = useDrawer()
  const pathname = usePathname()
  const showRootBottomBar = pathname === '/browse'
    || pathname === '/explore'
    || pathname === '/recommendations'
    || pathname === '/disputes'
    || pathname.startsWith('/disputes/')

  if (loading || showBootScreen) return <BootScreen />

  const validAuthReturnTo = typeof authReturnTo === 'string'
    && /^\/offers\/create\?buyer_request=\d+$/.test(authReturnTo)
    ? authReturnTo
    : null
  const guestRedirect = isAuthenticated && user?.isSeller && validAuthReturnTo
    ? validAuthReturnTo
    : '/dashboard'

  return (
    <>
      {isAuthenticated ? <IncomingCallMonitor /> : null}
      <StatusBar style="dark" />
      <View style={styles.appShell}>
        <View style={[styles.navigator, isRailVisible && styles.navigatorWithRail]}>
          <View style={styles.stack}>
            <Stack
              screenOptions={{
                headerStyle: { backgroundColor: colors.white },
                headerTintColor: colors.secondary,
                headerTitleStyle: { fontFamily, fontWeight: '700', fontSize: 18 },
                contentStyle: { backgroundColor: colors.gray[50] },
                headerLeft: () => <HeaderLeft />,
              }}
            >
              {renderScreens(PUBLIC_SCREENS)}
              <Stack.Protected guard={isAuthenticated} redirectTo="/browse">
                {renderScreens(PRIVATE_SCREENS)}
              </Stack.Protected>
              <Stack.Protected
                guard={isAuthenticated && isBuyer}
                redirectTo={isAuthenticated ? '/dashboard' : '/browse'}
              >
                <Stack.Screen name="buyer-requests/create" options={{ title: 'New Demand' }} />
              </Stack.Protected>
              <Stack.Protected guard={!isAuthenticated} redirectTo={guestRedirect}>
                {renderScreens(GUEST_SCREENS)}
              </Stack.Protected>
            </Stack>
          </View>
          {showRootBottomBar ? <BottomTabBar /> : null}
        </View>
        <SideRail
          visible={isRailVisible}
          expanded={isRailExpanded}
          onHide={closeRail}
        />
      </View>
      <SideMenu />
    </>
  )
}

export default function RootLayout() {
  const [hasLayout, setHasLayout] = useState(false)
  const [minimumBootElapsed, setMinimumBootElapsed] = useState(false)

  useEffect(() => {
    if (!hasLayout) return undefined

    const timeout = setTimeout(() => setMinimumBootElapsed(true), MIN_BOOT_SCREEN_MS)
    return () => clearTimeout(timeout)
  }, [hasLayout])

  const handleLayout = useCallback(() => {
    SplashScreen.hideAsync().catch(() => {})
    setHasLayout(true)
  }, [])

  return (
    <View
      style={styles.root}
      onLayout={handleLayout}
    >
      <SafeAreaProvider>
        <SessionProvider>
          <DiscoveryProvider>
            <NotificationBadgeProvider>
              <DrawerProvider>
                <RootNavigator showBootScreen={!minimumBootElapsed} />
              </DrawerProvider>
            </NotificationBadgeProvider>
          </DiscoveryProvider>
        </SessionProvider>
      </SafeAreaProvider>
    </View>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.white },
  appShell: {
    flex: 1,
    flexDirection: 'row',
    position: 'relative',
    backgroundColor: colors.gray[50],
  },
  navigator: {
    flex: 1,
    minWidth: 0,
  },
  stack: {
    flex: 1,
    minWidth: 0,
  },
  navigatorWithRail: {
    marginLeft: RAIL_WIDTH,
  },
  boot: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.white,
  },
  bootContent: {
    alignItems: 'center',
    gap: spacing[2],
    paddingHorizontal: spacing[4],
  },
  logo: {
    width: 240,
    maxWidth: '100%',
    height: 82,
    marginBottom: spacing[1],
  },
  bootText: {
    fontFamily,
    fontSize: 13,
    color: colors.gray[600],
  },
})
