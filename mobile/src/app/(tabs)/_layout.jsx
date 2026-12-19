import { Tabs } from 'expo-router'

import BottomTabBar from '../../components/layout/BottomTabBar'
import MenuButton from '../../components/layout/MenuButton'
import { useSession } from '../../context/SessionContext'
import { colors, typography } from '../../theme'

const { fontFamily } = typography

/**
 * Tabs layout — the app's bottom navigation.
 *
 * The five visible destinations (Dashboard, Wallet, Notifications, Chat,
 * Profile) match `TABS` in `src/navigation/tabs.js`. Screens that used to be
 * tabs (My Posts, Offers, Orders, the legacy Messages list) stay registered with
 * `href: null` so existing links and the drawer still reach them, but they no
 * longer occupy the bar.
 */
export default function TabsLayout() {
  const { isBuyer } = useSession()

  return (
    <Tabs
      tabBar={() => <BottomTabBar />}
      screenOptions={{
        headerStyle: { backgroundColor: colors.white },
        headerTintColor: colors.secondary,
        headerTitleStyle: { fontFamily, fontWeight: '700', fontSize: 18 },
        headerLeft: () => <MenuButton />,
      }}
    >
      <Tabs.Screen name="index" options={{ href: null }} />
      <Tabs.Screen name="dashboard" options={{ title: 'Dashboard' }} />
      <Tabs.Screen name="wallet" options={{ title: 'Wallet' }} />
      <Tabs.Screen name="notifications" options={{ title: 'Notifications' }} />
      <Tabs.Screen name="chat" options={{ title: 'Chat', headerShown: false }} />
      <Tabs.Screen name="profile" options={{ title: 'Profile' }} />

      {/* Reachable from the drawer and existing links. No `href: null` here:
          that marks a route as unlinkable, so `router.navigate('/orders')`
          silently resolved back to the current tab. The custom tab bar only
          renders the entries in `navigation/tabs.js`, so these screens stay
          out of the bar without being unreachable. */}
      <Tabs.Screen
        name="my-posts"
        options={{ title: 'My Posts', ...(!isBuyer && { href: null }) }}
      />
      <Tabs.Screen name="offers" options={{ title: 'Offers' }} />
      <Tabs.Screen name="orders" options={{ title: 'Orders' }} />
      <Tabs.Screen name="messages" options={{ title: 'Messages' }} />
    </Tabs>
  )
}
