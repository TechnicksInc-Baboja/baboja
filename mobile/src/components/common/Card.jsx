import { Pressable, StyleSheet, View } from 'react-native'

import { colors, radii, shadows } from '../../theme'

/**
 * Card — the website's standard white bordered surface
 * (.bd-card / .df-card / .of-comparison-card style).
 *
 * Render a pressable card when `onPress` is provided; otherwise a plain View.
 */
export default function Card({
  children,
  onPress,
  style,
  padded = true,
  accessibilityLabel,
}) {
  const content = (
    <View style={[styles.base, padded && styles.padded, style]}>{children}</View>
  )

  if (!onPress) return content

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      style={({ pressed }) => [
        styles.base,
        padded && styles.padded,
        style,
        pressed && styles.pressed,
      ]}
    >
      {children}
    </Pressable>
  )
}

const styles = StyleSheet.create({
  base: {
    backgroundColor: colors.white,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    ...shadows.sm,
  },
  padded: {
    padding: 16,
  },
  pressed: {
    opacity: 0.9,
    transform: [{ scale: 0.995 }],
  },
})