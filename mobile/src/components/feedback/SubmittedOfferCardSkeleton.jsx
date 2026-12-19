import { StyleSheet, View } from 'react-native'

import { colors, radii, spacing } from '../../theme'

export default function SubmittedOfferCardSkeleton({ count = 3 }) {
  return (
    <View
      accessibilityLabel="Loading your offers"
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
                <View style={[styles.pill, styles.block]} />
              </View>
              <View style={[styles.line, styles.price, styles.mt10]} />
              <View style={[styles.row, styles.mt10]}>
                <View style={[styles.line, styles.meta]} />
                <View style={[styles.line, styles.metaShort]} />
              </View>
            </View>
          </View>

          <View style={[styles.line, styles.message]} />
          <View style={styles.actions}>
            <View style={[styles.action, styles.block]} />
            <View style={[styles.action, styles.block]} />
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
    padding: spacing[2],
    marginBottom: spacing[2],
  },
  block: {
    backgroundColor: colors.gray[100],
  },
  top: {
    flexDirection: 'row',
    gap: spacing[2],
  },
  image: {
    width: 76,
    height: 76,
    borderRadius: radii.md,
  },
  details: {
    flex: 1,
    minWidth: 0,
    gap: 6,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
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
  pill: {
    width: 64,
    height: 24,
    borderRadius: radii.pill,
  },
  price: {
    width: '42%',
    height: 16,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  meta: {
    width: '42%',
    height: 10,
  },
  metaShort: {
    width: '31%',
    height: 10,
  },
  message: {
    width: '86%',
    marginTop: spacing[2],
    paddingTop: spacing[1],
    borderTopWidth: 1,
    borderTopColor: colors.gray[100],
  },
  actions: {
    flexDirection: 'row',
    gap: spacing[1],
    borderTopWidth: 1,
    borderTopColor: colors.gray[100],
    marginTop: spacing[2],
    paddingTop: spacing[2],
  },
  action: {
    flex: 1,
    height: 34,
    borderRadius: radii.md,
  },
  mt10: {
    marginTop: 10,
  },
})
