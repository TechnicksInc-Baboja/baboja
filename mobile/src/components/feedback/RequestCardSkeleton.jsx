import { StyleSheet, View } from 'react-native'

import { colors, radii, shadows, spacing } from '../../theme'

/**
 * RequestCardSkeleton — loading placeholder shaped like the marketplace
 * RequestCard, including its image, price, metadata and optional feed actions.
 */
export default function RequestCardSkeleton({
  count = 4,
  showSaveAction = false,
  showOfferAction = false,
}) {
  return (
    <View
      accessibilityLabel="Loading demands"
      accessibilityRole="progressbar"
      accessibilityState={{ busy: true }}
    >
      {Array.from({ length: count }, (_, i) => (
        <View key={i} style={styles.card}>
          <View style={styles.header}>
            <View style={[styles.circle, styles.block]} />
            <View style={styles.headerLines}>
              <View style={[styles.line, styles.buyerName]} />
              <View style={[styles.line, styles.meta, styles.mt6]} />
            </View>
            <View style={[styles.pill, styles.block]} />
          </View>

          <View style={[styles.image, styles.block]} />

          <View style={[styles.row, styles.mt12]}>
            <View style={[styles.line, styles.title]} />
            <View style={[styles.pillSmall, styles.block]} />
          </View>

          <View style={[styles.row, styles.mt8]}>
            <View style={[styles.line, styles.price]} />
            <View style={[styles.pill, styles.block]} />
          </View>

          <View style={[styles.line, styles.description, styles.mt10]} />
          <View style={[styles.line, styles.descriptionSecond, styles.mt6]} />

          <View style={[styles.row, styles.metaRow]}>
            <View style={[styles.line, styles.metaItem]} />
            <View style={[styles.line, styles.metaItemShort]} />
            <View style={[styles.line, styles.metaItemShort]} />
          </View>

          {showSaveAction || showOfferAction ? (
            <View style={styles.actions}>
              {showSaveAction ? <View style={[styles.saveAction, styles.block]} /> : null}
              {showOfferAction ? <View style={[styles.actionWide, styles.block]} /> : null}
            </View>
          ) : null}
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
    padding: 16,
    marginBottom: spacing[2],
    ...shadows.sm,
  },
  block: {
    backgroundColor: colors.gray[100],
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[1],
  },
  circle: {
    width: 40,
    height: 40,
    borderRadius: radii.full,
  },
  headerLines: {
    flex: 1,
  },
  line: {
    height: 12,
    borderRadius: 6,
    backgroundColor: colors.gray[100],
  },
  buyerName: {
    width: '46%',
    height: 13,
  },
  meta: {
    width: '28%',
    height: 10,
  },
  pill: {
    width: 64,
    height: 24,
    borderRadius: radii.pill,
  },
  pillSmall: {
    width: 52,
    height: 20,
    borderRadius: radii.pill,
  },
  image: {
    width: '100%',
    aspectRatio: 16 / 9,
    borderRadius: radii.md,
    marginTop: spacing[1],
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing[1],
  },
  title: {
    width: '66%',
    height: 16,
  },
  price: {
    width: '34%',
    height: 17,
  },
  description: {
    width: '94%',
  },
  descriptionSecond: {
    width: '62%',
  },
  metaRow: {
    justifyContent: 'flex-start',
    gap: 12,
    marginTop: 10,
  },
  metaItem: {
    width: '31%',
    height: 10,
  },
  metaItemShort: {
    width: '19%',
    height: 10,
  },
  actions: {
    flexDirection: 'row',
    gap: 8,
    borderTopWidth: 1,
    borderTopColor: colors.gray[100],
    marginTop: 14,
    paddingTop: 14,
  },
  saveAction: {
    width: 40,
    height: 40,
    borderRadius: radii.sm,
  },
  actionWide: {
    flex: 1,
    height: 40,
    borderRadius: radii.sm,
  },
  mt6: {
    marginTop: 6,
  },
  mt8: {
    marginTop: 8,
  },
  mt10: {
    marginTop: 10,
  },
  mt12: {
    marginTop: 12,
  },
})
