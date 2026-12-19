import { Feather } from '@expo/vector-icons'
import { useEffect, useState } from 'react'
import {
  Animated,
  Image,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native'
import { router, usePathname } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { LinearGradient } from 'expo-linear-gradient'

import { useDiscoveryFlags } from '../../context/DiscoveryContext'
import { useDrawer } from '../../context/DrawerContext'
import { useSession } from '../../context/SessionContext'
import { getSideNav, SIDE_PROMO } from '../../navigation/sideMenu'
import { colors, radii, shadows, spacing, typography } from '../../theme'
import AppButton from '../forms/AppButton'
import Avatar from '../common/Avatar'
import NavIcon from '../common/NavIcon'

const { fontFamily, weights } = typography

const MENU_MAX_WIDTH = 320

/** Secondary line of the drawer's account block (website `.sb-user-email`). */
function accountSubtitle(user, role) {
  if (!user) return 'Sign in to your account'
  return user.email || (role === 'seller' ? 'Seller account' : 'Buyer account')
}

/**
 * SideMenu — the slide-out guest navigation drawer. Signed-in users use the
 * compact rail and its expanded labeled state instead.
 */
export default function SideMenu() {
  const { isOpen, close } = useDrawer()
  const { role, user } = useSession()
  const { discoveryFlags } = useDiscoveryFlags()
  const { width } = useWindowDimensions()
  const insets = useSafeAreaInsets()
  const pathname = usePathname()

  const menuWidth = Math.min(MENU_MAX_WIDTH, Math.round(width * 0.82))
  const [translateX] = useState(() => new Animated.Value(-menuWidth))
  const [overlayOpacity] = useState(() => new Animated.Value(0))
  const [rendered, setRendered] = useState(isOpen)

  const items = getSideNav(role, Boolean(user), discoveryFlags, user?.isStaff)
  const promo = user?.isStaff ? null : SIDE_PROMO[role] ?? SIDE_PROMO.buyer

  // Mirrors the website's `.sb-user`: name, email, avatar. The session user is
  // already normalised (see normalizeAuthUser), so `name` falls back through
  // full name → username → email. Signed-out visitors can still open the
  // drawer from the public screens, so the block must not pretend there is a
  // session.
  const displayName = user?.name || user?.email || 'Guest'
  const accountMeta = accountSubtitle(user, role)
  const accountHref = user ? '/profile' : '/login'

  useEffect(() => {
    if (!isOpen && !rendered) return undefined

    const animation = Animated.parallel([
      Animated.timing(translateX, {
        toValue: isOpen ? 0 : -menuWidth,
        duration: isOpen ? 220 : 180,
        useNativeDriver: true,
      }),
      Animated.timing(overlayOpacity, {
        toValue: isOpen ? 1 : 0,
        duration: isOpen ? 220 : 180,
        useNativeDriver: true,
      }),
    ])

    animation.start(({ finished }) => {
      if (finished && !isOpen) setRendered(false)
    })

    return () => animation.stop()
  }, [isOpen, rendered, menuWidth, translateX, overlayOpacity])

  const isActive = (href) =>
    pathname === href || (href !== '/' && pathname.startsWith(`${href}/`))

  const go = (href) => {
    close()
    router.navigate(href)
  }

  if (!isOpen && !rendered) return null

  return (
    <Modal visible={isOpen} transparent animationType="none" onRequestClose={close} statusBarTranslucent>
      <View style={styles.root}>
        <Animated.View style={[styles.overlay, { opacity: overlayOpacity }]}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={close}
            accessibilityRole="button"
            accessibilityLabel="Close menu"
          />
        </Animated.View>

        <Animated.View
          style={[
            styles.panel,
            {
              width: menuWidth,
              paddingTop: insets.top + spacing[2],
              paddingBottom: insets.bottom + spacing[1],
              transform: [{ translateX }],
            },
          ]}
        >
          <View style={styles.logoRow}>
            <Pressable
              onPress={() => go(user ? '/dashboard' : '/browse')}
              accessibilityRole="link"
              accessibilityLabel="BabOja home"
              style={styles.logoLink}
            >
              <Image
                source={require('../../../assets/images/logo-main.png')}
                style={styles.logo}
                resizeMode="contain"
                accessibilityLabel="BabOja"
              />
            </Pressable>
            <Pressable
              onPress={close}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Close menu"
              style={({ pressed }) => [styles.closeBtn, pressed && styles.pressed]}
            >
              <Feather name="x" size={20} color={colors.gray[500]} />
            </Pressable>
          </View>

          <ScrollView
            style={styles.scroll}
            contentContainerStyle={styles.scrollContent}
            showsVerticalScrollIndicator={false}
          >
            <View style={styles.nav}>
              {items.map((item) => {
                const active = isActive(item.href)
                return (
                  <Pressable
                    key={item.href}
                    onPress={() => go(item.href)}
                    accessibilityRole="button"
                    accessibilityLabel={item.label}
                    accessibilityState={{ selected: active }}
                    style={({ pressed }) => [
                      styles.navItem,
                      active && styles.navItemActive,
                      pressed && styles.pressed,
                    ]}
                  >
                    <NavIcon
                      name={item.icon}
                      size={18}
                      color={active ? colors.primary : colors.gray[600]}
                    />
                    <Text style={[styles.navLabel, active && styles.navLabelActive]}>
                      {item.label}
                    </Text>
                  </Pressable>
                )
              })}
            </View>

            {user && promo ? (
              <LinearGradient
                colors={colors.warmCard}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={styles.promo}
              >
                <View style={styles.promoIcon}>
                  <Feather name={promo.icon} size={20} color={colors.primary} />
                </View>
                <Text style={styles.promoTitle}>{promo.title}</Text>
                <Text style={styles.promoDesc}>{promo.description}</Text>
                <AppButton
                  title={promo.cta}
                  icon={promo.icon}
                  size="sm"
                  fullWidth
                  onPress={() => go(promo.href)}
                />
              </LinearGradient>
            ) : null}
          </ScrollView>

          <Pressable
            onPress={() => go(accountHref)}
            accessibilityRole="button"
            accessibilityLabel={user ? 'Open profile' : 'Sign in'}
            style={({ pressed }) => [styles.user, pressed && styles.pressed]}
          >
            <Avatar name={displayName} uri={user?.avatar || undefined} size={40} />
            <View style={styles.userInfo}>
              <Text style={styles.userName} numberOfLines={1}>
                {displayName}
              </Text>
              <Text style={styles.userMeta} numberOfLines={1}>
                {accountMeta}
              </Text>
            </View>
            <Feather name="chevron-right" size={16} color={colors.gray[400]} />
          </Pressable>
        </Animated.View>
      </View>
    </Modal>
  )
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  overlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0, 0, 0, 0.45)',
  },
  panel: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    backgroundColor: colors.white,
    borderTopRightRadius: radii.lg,
    borderBottomRightRadius: radii.lg,
    ...shadows.sm,
  },
  logoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing[2],
    paddingBottom: spacing[2],
  },
  logoLink: {
    flex: 1,
    alignItems: 'flex-start',
  },
  logo: {
    width: 156,
    height: 50,
  },
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: radii.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: spacing[2],
    paddingBottom: spacing[2],
  },
  nav: {
    gap: 4,
  },
  navItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[1] + 2,
    paddingHorizontal: spacing[1],
    paddingVertical: 11,
    borderRadius: radii.md,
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
  promo: {
    marginTop: spacing[2],
    padding: spacing[2],
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: '#F3CCB9',
    gap: 6,
  },
  promoIcon: {
    width: 40,
    height: 40,
    borderRadius: radii.md,
    backgroundColor: 'rgba(255,255,255,0.82)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  promoTitle: {
    fontFamily,
    fontSize: 14,
    fontWeight: weights.bold,
    color: colors.secondary,
  },
  promoDesc: {
    fontFamily,
    fontSize: 12.5,
    lineHeight: 18,
    color: colors.gray[600],
    marginBottom: 4,
  },
  user: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[1] + 2,
    paddingHorizontal: spacing[2],
    paddingTop: spacing[2],
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  userInfo: {
    flex: 1,
    minWidth: 0,
  },
  userName: {
    fontFamily,
    fontSize: 14,
    fontWeight: weights.semibold,
    color: colors.secondary,
  },
  userMeta: {
    fontFamily,
    fontSize: 11.5,
    color: colors.gray[500],
    marginTop: 1,
  },
  pressed: {
    opacity: 0.6,
  },
})
