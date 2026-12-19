import { Feather } from '@expo/vector-icons'
import { StyleSheet, Text, View } from 'react-native'

import { colors, radii, shadows, spacing, typography } from '../../theme'

const { fontFamily, weights } = typography

/**
 * SummaryStatCard — a single dashboard count tile (website's .kpi-card).
 * Purely presentational: the caller supplies a value that must be a real,
 * derivable count (never an invented metric).
 */
export default function SummaryStatCard({ icon, label, value, color = colors.primary, bg = colors.primaryLight }) {
  return (
    <View style={styles.card} accessibilityLabel={`${label}: ${value}`}>
      <View style={[styles.iconBox, { backgroundColor: bg }]}>
        <Feather name={icon} size={16} color={color} />
      </View>
      <Text style={styles.value} numberOfLines={1}>
        {value}
      </Text>
      <Text style={styles.label} numberOfLines={2}>
        {label}
      </Text>
    </View>
  )
}

const styles = StyleSheet.create({
  card: {
    flexGrow: 1,
    flexBasis: '45%',
    minWidth: 140,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.lg,
    padding: spacing[2],
    gap: 6,
    ...shadows.sm,
  },
  iconBox: {
    width: 32,
    height: 32,
    borderRadius: radii.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  value: {
    fontFamily,
    fontSize: 22,
    fontWeight: weights.bold,
    color: colors.secondary,
  },
  label: {
    fontFamily,
    fontSize: 12.5,
    fontWeight: weights.medium,
    color: colors.gray[500],
  },
})
