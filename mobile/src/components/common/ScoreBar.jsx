import React from 'react'
import { View, Text, StyleSheet } from 'react-native'
import { colors } from '../../theme/colors'

export default function ScoreBar({ label, value, max = 5, percent, variant = 'star' }) {
  const v = Number(value) || 0
  const m = Number(max) || 5
  const p = percent !== undefined ? Math.max(0, Math.min(100, Number(percent))) : (v / m) * 100

  return (
    <View style={styles.row}>
      <Text style={styles.label}>{label}</Text>
      <View style={styles.barWrap}>
        <View style={[styles.bar, { width: `${p}%` }]} />
      </View>
      <Text style={styles.value}>{variant === 'percent' ? `${Math.round(p)}%` : `${v.toFixed(1)}/${m}`}</Text>
    </View>
  )
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', marginVertical: 4 },
  label: { flex: 1.2, fontSize: 12, color: colors.gray[700] },
  barWrap: { flex: 2, height: 6, backgroundColor: colors.gray[200], borderRadius: 3, overflow: 'hidden' },
  bar: { height: 6, backgroundColor: colors.amber },
  value: { flex: 0.8, textAlign: 'right', fontSize: 12, color: colors.gray[700] },
})
