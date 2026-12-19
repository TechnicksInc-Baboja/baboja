import { Feather } from '@expo/vector-icons'
import { StyleSheet, Text, View } from 'react-native'

import { colors, radii, typography } from '../../theme'

const { fontFamily, sizes } = typography

/**
 * FormError — inline banner for a failed form submission (server validation
 * or network error). Renders nothing when there is no message.
 */
export default function FormError({ message, style }) {
  if (!message) return null

  return (
    <View style={[styles.wrap, style]} accessibilityRole="alert">
      <Feather name="alert-circle" size={15} color={colors.danger} />
      <Text style={styles.text}>{message}</Text>
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    backgroundColor: colors.dangerBg,
    borderWidth: 1,
    borderColor: 'rgba(220,38,38,0.25)',
    borderRadius: radii.sm,
    paddingVertical: 10,
    paddingHorizontal: 12,
  },
  text: {
    flex: 1,
    fontFamily,
    fontSize: sizes.xs + 0.5,
    lineHeight: 18,
    color: colors.dangerDark,
  },
})
