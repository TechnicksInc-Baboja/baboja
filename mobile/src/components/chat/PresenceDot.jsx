import { StyleSheet, View } from 'react-native'

import { colors } from '../../theme'

/**
 * PresenceDot — green when the other party is online, red otherwise. The dot
 * is decorative: every place that uses it also renders the text label so the
 * state is never communicated by colour alone.
 */
export default function PresenceDot({ online = false, size = 10, ring = true, style }) {
  return (
    <View
      style={[
        styles.dot,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: online ? colors.success : colors.danger,
        },
        ring && styles.ring,
        style,
      ]}
      accessibilityElementsHidden
      importantForAccessibility="no"
    />
  )
}

const styles = StyleSheet.create({
  dot: {
    flexShrink: 0,
  },
  ring: {
    borderWidth: 2,
    borderColor: colors.white,
  },
})
