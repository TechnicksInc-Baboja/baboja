import { StyleSheet, Text, View } from 'react-native'

import { colors, radii, spacing, typography } from '../../theme'
import StatusBadge from './StatusBadge'

const { fontFamily, weights } = typography

/**
 * StatusBreakdown — a compact "status → count" summary list for dashboards.
 * `items` are already-resolved rows ({ label, count, bg, color }); the count
 * must be a real, derived value from the local records. Renders nothing when
 * every count is zero so callers can rely on their own empty state.
 */
export default function StatusBreakdown({ items = [] }) {
  const visible = items.filter((item) => item.count > 0)
  if (visible.length === 0) return null

  return (
    <View style={styles.wrap} accessibilityRole="summary">
      {visible.map((item) => (
        <View key={item.label} style={styles.row}>
          <StatusBadge label={item.label} bg={item.bg} color={item.color} size="md" />
          <Text style={styles.count}>{item.count}</Text>
        </View>
      ))}
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing[1],
  },
  row: {
    flexGrow: 1,
    flexBasis: '45%',
    minWidth: 140,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 48,
    paddingHorizontal: spacing[2],
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.lg,
    backgroundColor: colors.white,
  },
  count: {
    fontFamily,
    fontSize: 15,
    fontWeight: weights.bold,
    color: colors.secondary,
  },
})
