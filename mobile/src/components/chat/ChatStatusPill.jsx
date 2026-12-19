import { StyleSheet, Text, View } from 'react-native'

import { radii, typography } from '../../theme'

const { fontFamily, sizes, weights } = typography

const STYLES = {
  active: { bg: '#DCFCE7', color: '#15803D', label: 'Active' },
  pending: { bg: '#FEF3C7', color: '#B45309', label: 'Pending' },
  rejected: { bg: '#FEE2E2', color: '#B91C1C', label: 'Rejected' },
}

/** Small uppercase conversation-status pill from the website chat header. */
export default function ChatStatusPill({ status, style }) {
  const theme = STYLES[status]
  if (!theme) return null
  return (
    <View style={[styles.pill, { backgroundColor: theme.bg }, style]}>
      <Text style={[styles.label, { color: theme.color }]}>{theme.label}</Text>
    </View>
  )
}

const styles = StyleSheet.create({
  pill: {
    alignSelf: 'flex-start',
    paddingHorizontal: 7,
    paddingVertical: 1,
    borderRadius: radii.full,
  },
  label: {
    fontFamily,
    fontSize: sizes.xs - 2,
    fontWeight: weights.bold,
    letterSpacing: 0.4,
    textTransform: 'uppercase',
  },
})
