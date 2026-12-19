import { Feather } from '@expo/vector-icons'
import { router, usePathname } from 'expo-router'
import {
  Animated,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native'
import { useEffect, useState } from 'react'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import NavIcon from '../common/NavIcon'
import { useDiscoveryFlags } from '../../context/DiscoveryContext'
import { useDrawer } from '../../context/DrawerContext'
import { useSession } from '../../context/SessionContext'
import { getSideNav, SIDE_PROMO } from '../../navigation/sideMenu'
import { colors, radii, spacing, typography } from '../../theme'

export const RAIL_WIDTH = 64
const { fontFamily, weights } = typography
const LOGO_MAIN = require('../../../assets/images/logo-main.png')
const LOGO_COLLAPSE = require('../../../assets/images/logo-collapse.png')

export default function SideRail({ visible, expanded, onHide }) {
  const { toggleRailExpanded } = useDrawer()
  const { role, isAuthenticated, user } = useSession()
  const { discoveryFlags } = useDiscoveryFlags()
  const pathname = usePathname()
  const insets = useSafeAreaInsets()
  const { width: screenWidth } = useWindowDimensions()
  const items = getSideNav(role, isAuthenticated, discoveryFlags, user?.isStaff)
  const promo = isAuthenticated && !user?.isStaff ? SIDE_PROMO[role] : undefined
  const expandedWidth = Math.min(280, Math.round(screenWidth * 0.82))
  const [translateX] = useState(() => new Animated.Value(visible ? 0 : -expandedWidth))
  const [backdropOpacity] = useState(() => new Animated.Value(visible && expanded ? 1 : 0))

  useEffect(() => {
    const animation = Animated.parallel([
      Animated.timing(translateX, {
        toValue: visible ? 0 : -expandedWidth,
        duration: 220,
        useNativeDriver: true,
      }),
      Animated.timing(backdropOpacity, {
        toValue: visible && expanded ? 1 : 0,
        duration: visible && expanded ? 240 : 180,
        useNativeDriver: true,
      }),
    ])
    animation.start()
    return () => animation.stop()
  }, [visible, expanded, expandedWidth, translateX, backdropOpacity])

  const isActive = (href) =>
    pathname === href || (href !== '/' && pathname.startsWith(`${href}/`))

  return (
    <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
      <Animated.View
        pointerEvents={visible && expanded ? 'auto' : 'none'}
        style={[styles.expandedOverlay, { opacity: backdropOpacity }]}
      >
        <Pressable
          onPress={() => toggleRailExpanded()}
          accessibilityRole="button"
          accessibilityLabel="Collapse navigation"
          style={StyleSheet.absoluteFill}
        />
      </Animated.View>
      <Animated.View
        pointerEvents={visible ? 'auto' : 'none'}
        style={[styles.railContainer, { transform: [{ translateX }] }]}
      >
      <Animated.View
        style={[
          styles.rail,
          expanded && styles.expandedRail,
          {
            width: visible && expanded ? expandedWidth : RAIL_WIDTH,
            paddingTop: insets.top + spacing[1],
            paddingBottom: insets.bottom + spacing[1],
          },
        ]}
        accessibilityLabel="Primary navigation"
      >
        <View style={[styles.logoHeader, expanded && styles.logoHeaderExpanded]}>
          <Pressable
            onPress={() => toggleRailExpanded()}
            hitSlop={12}
            collapsable={false}
            android_ripple={{ color: 'rgba(14,21,36,.12)' }}
            accessibilityRole="button"
            accessibilityLabel={expanded ? 'Collapse navigation' : 'Expand navigation'}
            accessibilityState={{ expanded }}
            style={({ pressed }) => [
              styles.logoButton,
              expanded && styles.logoButtonExpanded,
              pressed && styles.pressed,
            ]}
          >
            <Image
              pointerEvents="none"
              source={expanded ? LOGO_MAIN : LOGO_COLLAPSE}
              style={expanded ? styles.mainLogo : styles.logo}
              resizeMode="contain"
              accessibilityLabel="BabOja"
            />
          </Pressable>
          {expanded ? (
            <Pressable
              onPress={() => toggleRailExpanded()}
              hitSlop={8}
              android_ripple={{ color: 'rgba(14,21,36,.12)', borderless: true }}
              accessibilityRole="button"
              accessibilityLabel="Collapse sidebar"
              style={({ pressed }) => [
                styles.closeButton,
                pressed && styles.pressed,
              ]}
            >
              <Feather name="x" size={20} color={colors.gray[700]} />
            </Pressable>
          ) : null}
        </View>

        <ScrollView
          style={styles.scroll}
          contentContainerStyle={[styles.nav, expanded && styles.expandedNav]}
          showsVerticalScrollIndicator={false}
        >
          {items.map((item) => {
            const active = isActive(item.href)
            return (
              <Pressable
                key={item.href}
                onPress={() => {
                  router.navigate(item.href)
                  onHide()
                }}
                accessibilityRole="button"
                accessibilityLabel={item.label}
                accessibilityState={{ selected: active }}
                style={({ pressed }) => [
                  styles.navItem,
                  expanded && styles.expandedNavItem,
                  active && styles.navItemActive,
                  pressed && styles.pressed,
                ]}
              >
                <NavIcon
                  name={item.icon}
                  size={18}
                  color={active ? colors.primary : colors.gray[600]}
                />
                {expanded ? (
                  <Text style={[styles.navLabel, active && styles.navLabelActive]}>
                    {item.label}
                  </Text>
                ) : null}
              </Pressable>
            )
          })}
        </ScrollView>

        {expanded && promo ? (
          <View style={styles.promoCard}>
            <View style={styles.promoIcon}>
              <Feather name={promo.icon} size={19} color={colors.primary} />
            </View>
            <Text style={styles.promoTitle}>{promo.title}</Text>
            <Text style={styles.promoDescription}>{promo.description}</Text>
            <Pressable
              onPress={() => {
                router.navigate(promo.href)
                onHide()
              }}
              accessibilityRole="button"
              accessibilityLabel={promo.cta}
              style={({ pressed }) => [
                styles.promoButton,
                pressed && styles.pressed,
              ]}
            >
              <Feather name="plus" size={16} color={colors.white} />
              <Text style={styles.promoButtonLabel}>{promo.cta}</Text>
            </Pressable>
          </View>
        ) : null}
      </Animated.View>
      </Animated.View>
    </View>
  )
}

const styles = StyleSheet.create({
  railContainer: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    zIndex: 2,
  },
  rail: {
    flex: 1,
    overflow: 'hidden',
    alignItems: 'center',
    backgroundColor: colors.white,
    borderRightWidth: 1,
    borderRightColor: colors.border,
  },
  expandedRail: {
    alignItems: 'stretch',
    elevation: 12,
    shadowColor: colors.secondary,
    shadowOpacity: 0.16,
    shadowRadius: 16,
    shadowOffset: { width: 4, height: 0 },
  },
  expandedOverlay: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 1,
    backgroundColor: 'rgba(14,21,36,.28)',
  },
  logoHeader: {
    width: '100%',
    alignItems: 'center',
    marginBottom: spacing[1],
  },
  logoHeaderExpanded: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: spacing[1],
  },
  logoButton: {
    width: 52,
    height: 52,
    zIndex: 3,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing[1],
    borderRadius: radii.md,
  },
  logoButtonExpanded: {
    width: 'auto',
    flex: 1,
    flexDirection: 'row',
    justifyContent: 'flex-start',
    gap: spacing[1],
    paddingHorizontal: 0,
  },
  closeButton: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.md,
  },
  promoCard: {
    marginHorizontal: spacing[1],
    marginTop: spacing[1],
    marginBottom: spacing[1],
    padding: spacing.card,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: 'rgba(242, 89, 43, 0.14)',
    backgroundColor: colors.primaryLight,
  },
  promoIcon: {
    width: 38,
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing[1],
    borderRadius: radii.sm,
    backgroundColor: 'rgba(242, 89, 43, 0.12)',
  },
  promoTitle: {
    marginBottom: 4,
    fontFamily,
    fontSize: 13,
    fontWeight: weights.bold,
    color: colors.secondary,
  },
  promoDescription: {
    marginBottom: 12,
    fontFamily,
    fontSize: 12,
    lineHeight: 17,
    color: colors.gray[600],
  },
  promoButton: {
    minHeight: 38,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing[1],
    paddingHorizontal: spacing[1],
    borderRadius: radii.sm,
    backgroundColor: colors.primary,
  },
  promoButtonLabel: {
    fontFamily,
    fontSize: 13,
    fontWeight: weights.semibold,
    color: colors.white,
  },
  logo: {
    width: 34,
    height: 34,
  },
  mainLogo: {
    width: 156,
    height: 50,
  },
  scroll: {
    flex: 1,
    width: '100%',
  },
  nav: {
    flexGrow: 1,
    alignItems: 'center',
    gap: 5,
    paddingBottom: spacing[1],
  },
  expandedNav: {
    alignItems: 'stretch',
    paddingHorizontal: spacing[1],
  },
  navItem: {
    width: 42,
    height: 42,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.md,
  },
  expandedNavItem: {
    width: '100%',
    flexDirection: 'row',
    justifyContent: 'flex-start',
    gap: spacing[1] + 2,
    paddingHorizontal: spacing[1],
  },
  navItemActive: {
    backgroundColor: colors.primaryLight,
  },
  navLabel: {
    fontFamily,
    fontSize: 14,
    fontWeight: weights.medium,
    color: colors.gray[700],
  },
  navLabelActive: {
    color: colors.primary,
    fontWeight: weights.semibold,
  },
  pressed: {
    opacity: 0.6,
  },
})
