import { ActivityIndicator, StyleSheet, Text, View } from 'react-native'

import { colors, typography } from '../../theme'

const { fontFamily, sizes, weights } = typography

/**
 * LoadingView — centred spinner + optional label, matching the website's
 * .br-loading / .br-spinner state.
 */
export default function LoadingView({ label, style, size = 28 }) {
  const indicatorSize = size >= 28 ? 'large' : 'small'
  return (
    <View style={[styles.wrap, style]} accessibilityRole="progressbar" accessibilityState={{ busy: true }}>
      <ActivityIndicator size={indicatorSize} color={colors.primary} />
      {label ? <Text style={styles.label}>{label}</Text> : null}
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    paddingVertical: 60,
    paddingHorizontal: 24,
  },
  label: {
    fontFamily,
    fontSize: sizes.sm,
    fontWeight: weights.medium,
    color: colors.gray[600],
    textAlign: 'center',
  },
})