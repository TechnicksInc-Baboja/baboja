import { Feather } from '@expo/vector-icons'
import { router, usePathname } from 'expo-router'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { useNotificationBadge } from '../../context/NotificationBadgeContext'
import { useSession } from '../../context/SessionContext'
import { TABS } from '../../navigation/tabs'
import { colors, shadows, spacing, typography } from '../../theme'

const { fontFamily, weights } = typography

/**
 * BottomTabBar — custom tab bar replicating the website's mobile bottom nav.
 *
 * The bar has five evenly spaced slots for both roles. Sellers get Dashboard,
 * Wallet, Notifications, Chat and Profile; buyers get Dashboard, Wallet, the
 * website's centre "+" action (`.bn-plus`), Notifications and Chat — the "+"
 * opens the new-demand form and is an action, not a tab, so it never renders an
 * active state. Profile stays reachable for buyers from the drawer.
 *
 * Navigation goes through the router by `href` rather than
 * `navigation.navigate(name)`: the names resolve to files inside `(tabs)/`, and
 * an href-based navigate keeps working when a route is hidden from the bar or
 * the navigator state is still restoring.
 *
 * Rendered by the tab layout and by the root layout on browse, explore,
 * recommendations and dispute routes.
 */
export default function BottomTabBar() {
  const { role } = useSession()
  const { unreadCount } = useNotificationBadge()
  const insets = useSafeAreaInsets()
  const pathname = usePathname()
  const items = TABS[role] ?? TABS.buyer

  const isActive = (href) =>
    pathname === href || (href !== '/' && pathname.startsWith(`${href}/`))

  return (
    <View style={[styles.bar, { paddingBottom: Math.max(insets.bottom, spacing[1]) }]}>
      {items.map((item) => {
        if (item.action) {
          return (
            <View key={item.name} style={styles.plusSlot}>
              <Pressable
                style={({ pressed }) => [styles.plus, pressed && styles.plusPressed]}
                onPress={() => router.navigate(item.href)}
                accessibilityRole="button"
                accessibilityLabel={item.label}
                hitSlop={6}
              >
                <Feather name={item.icon} size={26} color={colors.white} />
              </Pressable>
            </View>
          )
        }

        const focused = isActive(item.href)
        const badgeCount = item.name === 'notifications' ? unreadCount : 0
        const accessibilityLabel = badgeCount > 0
          ? `${item.label}, ${badgeCount} unread`
          : item.label
        return (
          <Pressable
            key={item.name}
            style={styles.item}
            onPress={() => router.navigate(item.href)}
            accessibilityRole="tab"
            accessibilityState={{ selected: focused }}
            accessibilityLabel={accessibilityLabel}
          >
            <View style={styles.iconWrap}>
              <Feather
                name={item.icon}
                size={20}
                color={focused ? colors.primary : colors.gray[500]}
              />
              {badgeCount > 0 ? (
                <View style={styles.badge}>
                  <Text style={styles.badgeText}>
                    {badgeCount > 99 ? '99+' : badgeCount}
                  </Text>
                </View>
              ) : null}
            </View>
            <Text
              style={[styles.label, focused && styles.labelActive]}
              numberOfLines={1}
            >
              {item.label}
            </Text>
          </Pressable>
        )
      })}
    </View>
  )
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-around',
    backgroundColor: colors.white,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingTop: spacing[1],
    ...shadows.sm,
  },
  item: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    paddingVertical: 4,
    minHeight: 48,
  },
  // Anchors the notification badge to the bell icon.
  iconWrap: {
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
  },
  badge: {
    position: 'absolute',
    top: -6,
    right: -11,
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    paddingHorizontal: 3,
    backgroundColor: colors.primary,
    borderWidth: 1,
    borderColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: {
    fontFamily,
    fontSize: 9,
    lineHeight: 11,
    fontWeight: weights.bold,
    color: colors.white,
  },
  label: {
    fontFamily,
    fontSize: 9.5,
    fontWeight: weights.semibold,
    color: colors.gray[500],
    lineHeight: 12,
    paddingHorizontal: 2,
  },
  labelActive: {
    color: colors.primary,
  },
  // The "+" keeps the same slot width as a tab so the row stays evenly spaced.
  plusSlot: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  plus: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primary,
    ...shadows.primaryGlow,
  },
  plusPressed: {
    opacity: 0.85,
  },
})
