import { Feather } from '@expo/vector-icons'
import { useRouter } from 'expo-router'
import { useState } from 'react'
import { ActivityIndicator, Image, Pressable, StyleSheet, Text, View } from 'react-native'

import Avatar from '../../components/common/Avatar'
import ConfirmDialog from '../../components/common/ConfirmDialog'
import FileSourceSheet from '../../components/forms/FileSourceSheet'
import ScreenContainer from '../../components/layout/ScreenContainer'
import { useSession } from '../../context/SessionContext'
import { uploadAvatar } from '../../services/api/handlers'
import { colors, radii, shadows, spacing, typography } from '../../theme'
import { pickImage } from '../../utils/pickers'

const { fontFamily, sizes, weights } = typography

const AVATAR_SOURCES = [
  { key: 'camera', icon: 'camera', label: 'Take a photo' },
  { key: 'library', icon: 'image', label: 'Choose from library' },
]

const LINKS = [
  { label: 'All Demands', icon: 'home', href: '/browse' },
  { label: 'Search', icon: 'search', href: '/search' },
  { label: 'Notifications', icon: 'bell', href: '/notifications' },
  { label: 'Wallet', icon: 'credit-card', href: '/wallet' },
  { label: 'Disputes', icon: 'alert-triangle', href: '/disputes' },
]

export default function ProfileScreen() {
  const router = useRouter()
  const { user, role, setRole, canSwitchRole, logout, refreshUser } = useSession()
  const links = role === 'seller'
    ? LINKS
    : [{ label: 'Explore', icon: 'compass', href: '/explore' }, ...LINKS.slice(1)]
  const [confirmVisible, setConfirmVisible] = useState(false)
  const [signingOut, setSigningOut] = useState(false)
  const [signOutError, setSignOutError] = useState('')
  const [avatarSheetOpen, setAvatarSheetOpen] = useState(false)
  const [avatarBusy, setAvatarBusy] = useState(false)
  const [avatarError, setAvatarError] = useState('')

  const handleAvatarSource = async (source) => {
    setAvatarSheetOpen(false)
    if (avatarBusy) return
    setAvatarError('')

    let file = null
    try {
      file = await pickImage({
        source,
        quality: 0.75,
        allowsEditing: true,
        aspect: [1, 1],
      })
    } catch (err) {
      setAvatarError(err?.message || 'The photo picker could not be opened.')
      return
    }
    if (!file) return

    setAvatarBusy(true)
    try {
      await uploadAvatar(file)
      await refreshUser()
    } catch (err) {
      setAvatarError(err?.message || 'Could not upload the photo. Please try again.')
    } finally {
      setAvatarBusy(false)
    }
  }

  const handleSignOut = async () => {
    if (signingOut) return
    setSigningOut(true)
    setSignOutError('')
    try {
      await logout()
      setConfirmVisible(false)
      router.replace('/login')
    } catch {
      setSignOutError('We could not sign you out. Please try again.')
    } finally {
      setSigningOut(false)
    }
  }

  return (
    <ScreenContainer
      scroll
      edges={['left', 'right']}
      contentContainerStyle={styles.content}
    >
      <View style={styles.wordmarkRow}>
        <Image
          source={require('../../../assets/images/logo-main.png')}
          style={styles.logo}
          resizeMode="contain"
          accessibilityLabel="BabOja"
        />
      </View>

      <View style={styles.card}>
        {user ? (
          <>
            <View style={styles.identity}>
              <Pressable
                onPress={() => {
                  setAvatarError('')
                  setAvatarSheetOpen(true)
                }}
                disabled={avatarBusy}
                style={styles.avatarButton}
                accessibilityRole="button"
                accessibilityLabel="Change profile photo"
                accessibilityState={{ busy: avatarBusy }}
              >
                <Avatar name={user.name} uri={user.avatar} size={56} />
                <View style={styles.avatarBadge}>
                  {avatarBusy ? (
                    <ActivityIndicator size="small" color={colors.white} />
                  ) : (
                    <Feather name="camera" size={12} color={colors.white} />
                  )}
                </View>
              </Pressable>
              <View style={styles.identityText}>
                <Text style={styles.name} numberOfLines={1}>{user.name}</Text>
                <Text style={styles.email} numberOfLines={1}>{user.email}</Text>
                <View style={styles.badges}>
                  <View style={styles.rolePill}>
                    <Text style={styles.rolePillText}>
                      {role === 'seller' ? 'Seller' : 'Buyer'}
                    </Text>
                  </View>
                  {user.isVerified ? (
                    <View style={styles.verifiedPill}>
                      <Feather name="check-circle" size={11} color={colors.success} />
                      <Text style={styles.verifiedText}>Verified</Text>
                    </View>
                  ) : null}
                </View>
              </View>
            </View>

            {avatarError ? (
              <Text style={styles.avatarError}>{avatarError}</Text>
            ) : null}

            {canSwitchRole ? (
              <View style={styles.switchBlock}>
                <Text style={styles.cardNote}>
                  Your account has both buyer and seller access. Choose which
                  dashboard to use.
                </Text>
                <View style={styles.toggle}>
                  {['buyer', 'seller'].map((option) => {
                    const active = role === option
                    return (
                      <Pressable
                        key={option}
                        onPress={() => setRole(option)}
                        style={[styles.toggleBtn, active && styles.toggleBtnActive]}
                        accessibilityRole="button"
                        accessibilityState={{ selected: active }}
                        accessibilityLabel={`${option} role`}
                      >
                        <Text style={[styles.toggleText, active && styles.toggleTextActive]}>
                          {option === 'buyer' ? 'Buyer' : 'Seller'}
                        </Text>
                      </Pressable>
                    )
                  })}
                </View>
              </View>
            ) : null}
          </>
        ) : (
          <View style={styles.signedOut}>
            <Text style={styles.cardTitle}>You are signed out</Text>
            <Text style={styles.cardNote}>
              Sign in to see your account, demands and offers.
            </Text>
            <Pressable
              style={({ pressed }) => [styles.signIn, pressed && styles.pressed]}
              onPress={() => router.replace('/login')}
              accessibilityRole="button"
              accessibilityLabel="Sign in"
            >
              <Feather name="log-in" size={16} color={colors.white} />
              <Text style={styles.signInText}>Sign in</Text>
            </Pressable>
          </View>
        )}
      </View>

      <View style={styles.cardFlush}>
        {links.map((item, index) => (
          <Pressable
            key={item.href}
            onPress={() => router.push(item.href)}
            style={[styles.row, index > 0 && styles.rowDivider]}
            accessibilityRole="button"
            accessibilityLabel={item.label}
          >
            <Feather name={item.icon} size={18} color={colors.gray[600]} />
            <Text style={styles.rowLabel}>{item.label}</Text>
            <Feather name="chevron-right" size={18} color={colors.gray[400]} />
          </Pressable>
        ))}
      </View>

      {user ? (
        <Pressable
          style={({ pressed }) => [styles.signOut, pressed && styles.pressed]}
          onPress={() => setConfirmVisible(true)}
          accessibilityRole="button"
          accessibilityLabel="Sign out"
        >
          <Feather name="log-out" size={16} color={colors.danger} />
          <Text style={styles.signOutText}>Sign out</Text>
        </Pressable>
      ) : null}

      <FileSourceSheet
        visible={avatarSheetOpen}
        title="Profile photo"
        sources={AVATAR_SOURCES}
        onSelect={handleAvatarSource}
        onClose={() => setAvatarSheetOpen(false)}
      />

      <ConfirmDialog
        visible={confirmVisible}
        title="Sign out?"
        message="You will need your email and password to sign back in."
        confirmLabel="Sign out"
        variant="danger"
        loading={signingOut}
        error={signOutError}
        onCancel={() => {
          setConfirmVisible(false)
          setSignOutError('')
        }}
        onConfirm={handleSignOut}
      />
    </ScreenContainer>
  )
}

const styles = StyleSheet.create({
  content: {
    gap: spacing[3],
  },
  wordmarkRow: {
    alignItems: 'flex-start',
  },
  logo: {
    width: 180,
    height: 58,
  },
  card: {
    backgroundColor: colors.white,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.card,
    gap: spacing[2],
    ...shadows.sm,
  },
  identity: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[2],
  },
  avatarButton: {
    width: 56,
    height: 56,
  },
  avatarBadge: {
    position: 'absolute',
    right: -2,
    bottom: -2,
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primary,
    borderWidth: 2,
    borderColor: colors.white,
  },
  avatarError: {
    fontFamily,
    fontSize: 12.5,
    color: colors.danger,
  },
  identityText: {
    flex: 1,
    gap: 2,
  },
  name: {
    fontFamily,
    fontSize: sizes.md,
    fontWeight: weights.bold,
    color: colors.secondary,
  },
  email: {
    fontFamily,
    fontSize: 12.5,
    color: colors.gray[600],
  },
  badges: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 4,
  },
  rolePill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: radii.full,
    backgroundColor: colors.primaryLight,
  },
  rolePillText: {
    fontFamily,
    fontSize: 11,
    fontWeight: weights.semibold,
    color: colors.primaryDark,
  },
  verifiedPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: radii.full,
    backgroundColor: colors.successAltBg,
  },
  verifiedText: {
    fontFamily,
    fontSize: 11,
    fontWeight: weights.semibold,
    color: colors.success,
  },
  switchBlock: {
    gap: spacing[1],
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingTop: spacing[2],
  },
  cardFlush: {
    backgroundColor: colors.white,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
    ...shadows.sm,
  },
  cardTitle: {
    fontFamily,
    fontSize: sizes.md,
    fontWeight: weights.bold,
    color: colors.secondary,
  },
  cardNote: {
    fontFamily,
    fontSize: sizes.sm,
    lineHeight: sizes.sm * 1.5,
    color: colors.gray[600],
  },
  signedOut: {
    gap: spacing[2],
  },
  toggle: {
    flexDirection: 'row',
    gap: spacing[1],
    marginTop: spacing[1],
  },
  toggleBtn: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: radii.sm,
    borderWidth: 1.5,
    borderColor: colors.border,
    alignItems: 'center',
  },
  toggleBtnActive: {
    backgroundColor: colors.primaryLight,
    borderColor: colors.primary,
  },
  toggleText: {
    fontFamily,
    fontSize: sizes.sm,
    fontWeight: weights.semibold,
    color: colors.gray[600],
  },
  toggleTextActive: {
    color: colors.primary,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[2] - 4,
    paddingVertical: 14,
    paddingHorizontal: spacing.card,
  },
  rowDivider: {
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  rowLabel: {
    flex: 1,
    fontFamily,
    fontSize: sizes.sm,
    fontWeight: weights.medium,
    color: colors.secondary,
  },
  signIn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing[1],
    height: 48,
    borderRadius: radii.sm,
    backgroundColor: colors.primary,
  },
  signInText: {
    fontFamily,
    fontSize: sizes.sm,
    fontWeight: weights.bold,
    color: colors.white,
  },
  signOut: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing[1],
    height: 48,
    borderRadius: radii.sm,
    borderWidth: 1.5,
    borderColor: 'rgba(220,38,38,0.35)',
    backgroundColor: colors.dangerBg,
  },
  signOutText: {
    fontFamily,
    fontSize: sizes.sm,
    fontWeight: weights.bold,
    color: colors.danger,
  },
  pressed: {
    opacity: 0.9,
  },
})
