import { StyleSheet, Text, View } from 'react-native'

import { colors, radii, typography } from '../../theme'

const { fontFamily, sizes, weights } = typography

/**
 * StatusBadge — small pill/label with coloured text on a tinted background.
 *
 * `size` matches the website's two badge styles:
 *   - 'sm'  category/urgency tags: radius 4, uppercase option for urgency.
 *   - 'md'  status pills: pill radius, never uppercased.
 *
 * Colour comes from the caller (e.g. theme maps `colors.urgency`,
 * `colors.requestStatus`, `colors.category`) so no business mapping lives
 * inside this presentational component.
 */
export default function StatusBadge({ label, bg, color, size = 'md', uppercase = false }) {
  const fs = size === 'sm' ? 10.5 : sizes.xs
  return (
    <View style={[styles.base, styles[size], { backgroundColor: bg }]}>
      <Text
        style={[
          styles.label,
          { fontSize: fs, color, textTransform: uppercase ? 'uppercase' : 'none' },
        ]}
        numberOfLines={1}
      >
        {label}
      </Text>
    </View>
  )
}

const styles = StyleSheet.create({
  base: {
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'flex-start',
  },
  sm: {
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: radii.sm,
  },
  md: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: radii.pill,
  },
  label: {
    fontFamily,
    fontWeight: weights.semibold,
    lineHeight: 14,
    maxWidth: 140,
  },
})