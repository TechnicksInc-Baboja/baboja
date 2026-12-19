import { Feather } from '@expo/vector-icons'
import { StyleSheet, Text, View } from 'react-native'

import AppButton from '../forms/AppButton'
import { colors, radii, spacing, typography } from '../../theme'

const { fontFamily, sizes, weights } = typography

export default function ChatContactAccessBanner({
  accessExpired,
  error,
  fee,
  durationDays,
  onRenew,
  renewing = false,
}) {
  const title = error && !accessExpired
    ? 'Could not verify contact access'
    : 'Contact access expired'
  const description = error && !accessExpired
    ? error
    : `Your three-day contact access has expired. Renew the existing ₦${fee || '500'} fee for ${durationDays || 3} days (72 hours) to continue messaging and calling.`

  return (
    <View style={styles.banner} accessibilityRole="alert">
      <View style={styles.message}>
        <Feather name={error && !accessExpired ? 'alert-circle' : 'clock'} size={18} color={colors.primary} />
        <View style={styles.copy}>
          <Text style={styles.title}>{title}</Text>
          <Text style={styles.description}>{description}</Text>
        </View>
      </View>
      <AppButton
        title={error && !accessExpired ? 'Check access' : 'Renew access fee'}
        onPress={onRenew}
        loading={renewing}
        size="sm"
        variant="outline"
        icon="credit-card"
      />
    </View>
  )
}

const styles = StyleSheet.create({
  banner: {
    gap: spacing[2],
    padding: spacing[2],
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    backgroundColor: colors.gray[50],
  },
  message: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing[1],
  },
  copy: {
    flex: 1,
    gap: 2,
  },
  title: {
    fontFamily,
    fontSize: sizes.sm,
    fontWeight: weights.bold,
    color: colors.secondary,
  },
  description: {
    fontFamily,
    fontSize: sizes.xs,
    color: colors.gray[600],
  },
})
