import { Feather } from '@expo/vector-icons'
import { Image, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View } from 'react-native'

import { colors, layout, radii, shadows, spacing, typography } from '../../theme'

const { fontFamily, sizes, weights } = typography

/**
 * AuthLayout — shared shell for the authentication screens, reproducing the
 * website's `.auth-page` + `.auth-card` (Login/Register):
 *   - soft gray-50 page background
 *   - white rounded card with a soft shadow, fade-in look
 *   - centered brand logo, 48px icon circle, title and muted subtitle
 *
 * Wraps content in a KeyboardAvoidingView + centered ScrollView so the
 * submit control stays reachable while the keyboard is open.
 */
export default function AuthLayout({
  icon = 'lock',
  title,
  subtitle,
  footer,
  children,
}) {
  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      keyboardVerticalOffset={layout.headerHeight}
    >
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.card}>
          <Image
            source={require('../../../assets/images/logo-main.png')}
            style={styles.logo}
            resizeMode="contain"
            accessibilityLabel="BabOja"
          />

          <View style={styles.iconWrap}>
            <Feather name={icon} size={22} color={colors.primary} />
          </View>

          <Text style={styles.title}>{title}</Text>
          {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}

          {children}

          {footer ? <View style={styles.footer}>{footer}</View> : null}
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  )
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
    backgroundColor: colors.gray[50],
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    padding: spacing.page,
  },
  card: {
    width: '100%',
    maxWidth: 420,
    alignSelf: 'center',
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 16,
    paddingVertical: 32,
    paddingHorizontal: 24,
    ...shadows.lg,
  },
  logo: {
    width: 180,
    height: 58,
    alignSelf: 'center',
    marginBottom: 18,
  },
  iconWrap: {
    width: 48,
    height: 48,
    borderRadius: radii.full,
    backgroundColor: colors.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
    marginBottom: 20,
  },
  title: {
    fontFamily,
    fontSize: sizes.xl,
    fontWeight: weights.bold,
    color: colors.secondary,
    textAlign: 'center',
    marginBottom: 8,
  },
  subtitle: {
    fontFamily,
    fontSize: sizes.sm,
    color: colors.gray[500],
    textAlign: 'center',
    lineHeight: sizes.sm * 1.5,
    marginBottom: 28,
  },
  footer: {
    marginTop: 24,
  },
})