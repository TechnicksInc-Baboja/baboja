import { StyleSheet, Text, View } from 'react-native'
import { Feather } from '@expo/vector-icons'

import { colors, radii, spacing, typography } from '../../theme'
import ScreenContainer from './ScreenContainer'

const { fontFamily, sizes, weights } = typography

/**
 * PlaceholderScreen — consistent "not built yet" state.
 * Every route that has no real UI yet renders this so navigation can be
 * verified end-to-end without dozens of bespoke screens.
 */
export default function PlaceholderScreen({ title, description, icon = 'tool' }) {
  return (
    <ScreenContainer>
      <View style={styles.wrap}>
        <View style={styles.iconCircle}>
          <Feather name={icon} size={26} color={colors.primary} />
        </View>
        <Text style={styles.title}>{title}</Text>
        {description ? <Text style={styles.description}>{description}</Text> : null}
        <View style={styles.badge}>
          <Text style={styles.badgeText}>Coming soon</Text>
        </View>
      </View>
    </ScreenContainer>
  )
}

const styles = StyleSheet.create({
  wrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing[1],
  },
  iconCircle: {
    width: 64,
    height: 64,
    borderRadius: radii.full,
    backgroundColor: colors.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing[1],
  },
  title: {
    fontFamily,
    fontSize: sizes.lg,
    fontWeight: weights.bold,
    color: colors.secondary,
    textAlign: 'center',
  },
  description: {
    fontFamily,
    fontSize: sizes.sm,
    lineHeight: sizes.sm * 1.5,
    color: colors.gray[600],
    textAlign: 'center',
    maxWidth: 320,
  },
  badge: {
    marginTop: spacing[1],
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: radii.pill,
    backgroundColor: colors.gray[100],
  },
  badgeText: {
    fontFamily,
    fontSize: sizes.xs,
    fontWeight: weights.semibold,
    color: colors.gray[500],
  },
})
