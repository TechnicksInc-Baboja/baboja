import { StyleSheet, View } from 'react-native'

import { colors, radii, spacing } from '../../theme'

export default function OwnerPostCardSkeleton({ count = 3 }) {
  return (
    <View
      accessibilityLabel="Loading your posts"
      accessibilityRole="progressbar"
      accessibilityState={{ busy: true }}
    >
      {Array.from({ length: count }, (_, index) => (
        <View key={index} style={styles.card}>
          <View style={styles.top}>
            <View style={[styles.image, styles.block]} />
            <View style={styles.details}>
              <View style={styles.titleRow}>
                <View style={[styles.line, styles.title]} />
                <View style={[styles.pillSmall, styles.block]} />
              </View>
              <View style={[styles.line, styles.price, styles.mt8]} />
              <View style={[styles.row, styles.mt10]}>
                <View style={[styles.pill, styles.block]} />
                <View style={[styles.line, styles.location]} />
                <View style={[styles.line, styles.time]} />
              </View>
              <View style={[styles.line, styles.status, styles.mt8]} />
            </View>
          </View>

          <View style={styles.stats}>
            {Array.from({ length: 5 }, (_, statIndex) => (
              <View key={statIndex} style={styles.stat}>
                <View style={[styles.line, styles.statValue]} />
                <View style={[styles.statIcon, styles.block]} />
                <View style={[styles.line, styles.statLabel]} />
              </View>
            ))}
          </View>

          <View style={styles.actions}>
            {Array.from({ length: 4 }, (_, actionIndex) => (
              <View key={actionIndex} style={styles.action}>
                <View style={[styles.actionIcon, styles.block]} />
                <View style={[styles.line, styles.actionLabel]} />
              </View>
            ))}
          </View>
        </View>
      ))}
    </View>
  )
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.white,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: spacing[2],
  },
  block: {
    backgroundColor: colors.gray[100],
  },
  top: {
    flexDirection: 'row',
    gap: spacing[2],
    padding: spacing[2],
  },
  image: {
    width: 76,
    height: 76,
    borderRadius: radii.md,
  },
  details: {
    flex: 1,
    minWidth: 0,
    justifyContent: 'center',
  },
  line: {
    height: 12,
    borderRadius: 6,
    backgroundColor: colors.gray[100],
  },
  title: {
    flex: 1,
    height: 16,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  pillSmall: {
    width: 48,
    height: 20,
    borderRadius: radii.pill,
  },
  price: {
    width: '42%',
    height: 15,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  pill: {
    width: 72,
    height: 20,
    borderRadius: radii.pill,
  },
  location: {
    width: '40%',
    height: 10,
  },
  time: {
    width: '30%',
    height: 10,
  },
  stats: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    borderTopColor: colors.gray[100],
    paddingVertical: spacing[1],
    paddingHorizontal: spacing[2],
  },
  stat: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    minWidth: 0,
  },
  statValue: {
    width: 15,
    height: 13,
    flexShrink: 0,
  },
  statIcon: {
    width: 13,
    height: 13,
    borderRadius: radii.full,
    flexShrink: 0,
  },
  statLabel: {
    width: 30,
    height: 10,
    flexShrink: 1,
  },
  actions: {
    flexDirection: 'row',
    gap: spacing[1],
    padding: spacing[2],
    borderTopWidth: 1,
    borderTopColor: colors.gray[100],
  },
  action: {
    flex: 1,
    height: 34,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.gray[200],
    backgroundColor: colors.white,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    minWidth: 0,
  },
  actionIcon: {
    width: 14,
    height: 14,
    borderRadius: 3,
    flexShrink: 0,
  },
  actionLabel: {
    width: 30,
    height: 10,
    flexShrink: 1,
  },
  status: {
    width: 78,
    height: 22,
    borderRadius: radii.pill,
  },
  mt8: {
    marginTop: 8,
  },
  mt10: {
    marginTop: 10,
  },
})
