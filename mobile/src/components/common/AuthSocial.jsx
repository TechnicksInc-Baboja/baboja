import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native'

import { colors, spacing, typography } from '../../theme'

const { fontFamily, sizes, weights } = typography

/**
 * AuthSocial — reproduces the website's social entry + "or" divider block on
 * the Login / Register cards (.auth-social, .auth-divider).
 *
 * The Google button runs the real OAuth flow, so it takes `loading` (shows a
 * spinner while the browser/popup is open) and `disabled` (the auth request is
 * still being prepared, or the form is submitting).
 */
export default function AuthSocial({ onGoogle, loading = false, disabled = false }) {
  const isDisabled = disabled || loading

  return (
    <View style={styles.wrap}>
      <Pressable
        onPress={onGoogle}
        disabled={isDisabled}
        accessibilityRole="button"
        accessibilityLabel="Continue with Google"
        accessibilityState={{ disabled: isDisabled, busy: loading }}
        style={({ pressed }) => [
          styles.googleBtn,
          pressed && styles.pressed,
          isDisabled && styles.disabled,
        ]}
      >
        {loading ? (
          <ActivityIndicator size="small" color={colors.secondary} />
        ) : (
          <View style={styles.googleMonogram}>
            <Text style={styles.googleG}>G</Text>
          </View>
        )}
        <Text style={styles.googleLabel}>Continue with Google</Text>
      </Pressable>

      <View style={styles.divider}>
        <View style={styles.dividerLine} />
        <Text style={styles.dividerText}>or</Text>
        <View style={styles.dividerLine} />
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: {
    gap: 16,
  },
  googleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    height: 50,
    backgroundColor: colors.white,
    borderWidth: 1.5,
    borderColor: colors.border,
    borderRadius: 25,
  },
  pressed: {
    backgroundColor: colors.gray[50],
  },
  disabled: {
    opacity: 0.6,
  },
  googleMonogram: {
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
    // The colored G is a simplified monogram for the mobile build; the full
    // multi-color Google glyph on the website is a vector logo.
  },
  googleG: {
    fontFamily,
    fontSize: 12,
    fontWeight: '800',
    color: '#4285F4',
  },
  googleLabel: {
    fontFamily,
    fontSize: sizes.sm,
    fontWeight: weights.semibold,
    color: colors.secondary,
  },
  divider: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[2],
  },
  dividerLine: {
    flex: 1,
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.border,
  },
  dividerText: {
    fontFamily,
    fontSize: sizes.xs,
    fontWeight: weights.semibold,
    color: colors.gray[400],
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
})