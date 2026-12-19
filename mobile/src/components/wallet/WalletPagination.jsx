import React from 'react'
import { Feather } from '@expo/vector-icons'
import { Pressable, StyleSheet, Text, View } from 'react-native'

import { colors, radii, spacing } from '../../theme'

export default function WalletPagination({
  currentPage,
  totalPages,
  totalCount,
  pageSize,
  loading,
  onPageChange,
}) {
  if (totalPages <= 0) return null

  const first = Math.min((currentPage - 1) * pageSize + 1, totalCount)
  const last = Math.min(currentPage * pageSize, totalCount)
  const previousDisabled = currentPage <= 1 || loading
  const nextDisabled = currentPage >= totalPages || loading

  return (
    <View style={styles.bar}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Previous transaction page"
        accessibilityState={{ disabled: previousDisabled }}
        disabled={previousDisabled}
        onPress={() => onPageChange(currentPage - 1)}
        style={[styles.button, previousDisabled && styles.buttonDisabled]}
      >
        <Feather name="chevron-left" size={16} color={previousDisabled ? colors.gray[400] : colors.gray[700]} />
        <Text style={[styles.buttonText, previousDisabled && styles.buttonTextDisabled]}>Previous</Text>
      </Pressable>

      <View style={styles.info}>
        <Text style={styles.page}>Page {currentPage} of {totalPages}</Text>
        <Text style={styles.count}>
          Showing {first}–{last} of {totalCount.toLocaleString('en-NG')}
        </Text>
      </View>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Next transaction page"
        accessibilityState={{ disabled: nextDisabled }}
        disabled={nextDisabled}
        onPress={() => onPageChange(currentPage + 1)}
        style={[styles.button, nextDisabled && styles.buttonDisabled]}
      >
        <Text style={[styles.buttonText, nextDisabled && styles.buttonTextDisabled]}>Next</Text>
        <Feather name="chevron-right" size={16} color={nextDisabled ? colors.gray[400] : colors.gray[700]} />
      </Pressable>
    </View>
  )
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[1],
    marginTop: spacing[3],
    paddingTop: spacing[3],
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  button: {
    flex: 1,
    minHeight: 44,
    borderRadius: radii.sm,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  buttonDisabled: { backgroundColor: colors.gray[50], borderColor: colors.gray[200] },
  buttonText: { fontSize: 11, fontWeight: '600', color: colors.gray[700] },
  buttonTextDisabled: { color: colors.gray[400] },
  info: { flex: 1.4, alignItems: 'center', paddingHorizontal: 4 },
  page: { fontSize: 11, fontWeight: '700', color: colors.gray[800] },
  count: { fontSize: 9.5, color: colors.gray[500], textAlign: 'center', marginTop: 2 },
})
