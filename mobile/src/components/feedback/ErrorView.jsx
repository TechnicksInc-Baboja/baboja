import { Feather } from '@expo/vector-icons'
import { StyleSheet, Text, View } from 'react-native'

import { colors, typography } from '../../theme'
import AppButton from '../forms/AppButton'

const { fontFamily, sizes, weights } = typography

/**
 * ErrorView — centred error state (website's .br-error): a short friendly
 * message in the danger colour and an optional ghost retry button. Do not
 * pass stack traces or implementation details here.
 */
export default function ErrorView({ message, onRetry, retryLabel = 'Try again', style }) {
  return (
    <View style={[styles.wrap, style]} accessibilityRole="alert">
      <Feather name="alert-triangle" size={28} color={colors.danger} />
      <Text style={styles.message}>{message}</Text>
      {onRetry ? (
        <AppButton
          title={retryLabel}
          variant="outline"
          size="sm"
          icon="rotate-cw"
          onPress={onRetry}
        />
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    paddingVertical: 40,
    paddingHorizontal: 24,
  },
  message: {
    fontFamily,
    fontSize: sizes.sm,
    fontWeight: weights.medium,
    color: colors.danger,
    textAlign: 'center',
  },
})