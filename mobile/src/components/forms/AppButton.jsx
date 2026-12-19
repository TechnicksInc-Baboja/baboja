import { Feather } from '@expo/vector-icons'
import { ActivityIndicator, Pressable, StyleSheet, Text } from 'react-native'

import { colors, layout, radii, typography } from '../../theme'

const { fontFamily, weights } = typography

// Variant -> resting/pressed colours (bg). Outline & ghost also set text.
const VARIANTS = {
  primary: { bg: colors.primary, pressed: colors.primaryDark, fg: colors.white },
  secondary: { bg: colors.secondary, pressed: colors.gray[700], fg: colors.white },
  danger: { bg: colors.danger, pressed: colors.dangerDark, fg: colors.white },
  success: { bg: colors.success, pressed: colors.successDark, fg: colors.white },
  outline: { bg: colors.white, pressed: colors.gray[100], fg: colors.secondary },
  ghost: { bg: 'transparent', pressed: colors.gray[100], fg: colors.gray[600] },
}

const SIZES = {
  sm: { height: layout.buttonHeight.sm, fontSize: 13, px: 12 },
  md: { height: layout.buttonHeight.md, fontSize: 14, px: 16 },
  lg: { height: layout.buttonHeight.lg, fontSize: 15, px: 20 },
}

/**
 * AppButton — the website's standard buttons (.review-form-submit,
 * .br-create-btn, .bd-action-btn, .of-accept-btn).
 *
 * Disabled buttons keep full colour with reduced opacity (matching the
 * site's `disabled { opacity: .5 }`); loading replaces the label with a
 * spinner in the button's text colour.
 */
export default function AppButton({
  title,
  onPress,
  variant = 'primary',
  size = 'md',
  disabled = false,
  loading = false,
  fullWidth = false,
  icon,
  iconPosition = 'left',
  accessibilityLabel,
  style,
  iconColor,
}) {
  const { bg, pressed, fg } = VARIANTS[variant] ?? VARIANTS.primary
  const dims = SIZES[size] ?? SIZES.md
  const spinnerColor = variant === 'outline' || variant === 'ghost' ? colors.secondary : fg

  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || loading}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? title}
      accessibilityState={{ disabled: disabled || loading, busy: loading }}
      hitSlop={size === 'sm' ? { top: 4, bottom: 4, left: 4, right: 4 } : undefined}
      style={({ pressed: isPressed }) => [
        styles.base,
        { backgroundColor: bg, borderRadius: radii.sm, paddingHorizontal: dims.px, height: dims.height },
        variant === 'outline' && styles.outline,
        fullWidth && styles.fullWidth,
        disabled && styles.disabled,
        isPressed && !disabled && !loading && { backgroundColor: pressed, opacity: 0.92 },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator size="small" color={spinnerColor} />
      ) : (
        <>
          {icon && iconPosition === 'left' ? (
            <Feather name={icon} size={16} color={iconColor ?? fg} />
          ) : null}
          <Text style={[styles.label, { color: fg, fontSize: dims.fontSize }]} numberOfLines={1}>
            {title}
          </Text>
          {icon && iconPosition === 'right' ? (
            <Feather name={icon} size={16} color={iconColor ?? fg} />
          ) : null}
        </>
      )}
    </Pressable>
  )
}

const styles = StyleSheet.create({
  base: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 0,
  },
  outline: {
    borderWidth: 1.5,
    borderColor: colors.border,
  },
  fullWidth: {
    alignSelf: 'stretch',
  },
  disabled: {
    opacity: 0.5,
  },
  label: {
    fontFamily,
    fontWeight: weights.semibold,
    includeFontPadding: false,
  },
})