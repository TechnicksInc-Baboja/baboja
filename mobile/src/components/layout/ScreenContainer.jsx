import { ScrollView, StyleSheet, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'

import { colors, spacing } from '../../theme'

/**
 * ScreenContainer — shared page wrapper.
 *
 * Provides the website's page background (gray-50) and default 24px page
 * padding, plus safe-area handling. Pass `scroll` for non-virtualized content.
 *
 * `edges` defaults to left/right/bottom. Tab screens should pass
 * `edges={['left', 'right']}` because the custom tab bar already pads the
 * bottom inset; stack screens keep the bottom inset.
 */
export default function ScreenContainer({
  children,
  scroll = false,
  padded = true,
  edges = ['left', 'right', 'bottom'],
  style,
  contentContainerStyle,
}) {
  const padding = padded ? styles.padded : null

  if (scroll) {
    return (
      <SafeAreaView style={[styles.safe, style]} edges={edges}>
        <ScrollView
          style={styles.flex}
          contentContainerStyle={[padding, contentContainerStyle]}
          keyboardShouldPersistTaps="handled"
        >
          {children}
        </ScrollView>
      </SafeAreaView>
    )
  }

  return (
    <SafeAreaView style={[styles.safe, style]} edges={edges}>
      <View style={[styles.flex, padding, contentContainerStyle]}>{children}</View>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: colors.gray[50],
  },
  flex: {
    flex: 1,
  },
  padded: {
    padding: spacing.page,
  },
})
