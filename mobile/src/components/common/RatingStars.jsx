import React from 'react'
import { View, Text, StyleSheet } from 'react-native'
import { Feather } from '@expo/vector-icons'
import { colors } from '../../theme/colors'

export default function RatingStars({ rating = 0, size = 14 }) {
  const r = Math.max(0, Math.min(5, Number(rating) || 0))
  const full = Math.floor(r)
  const half = r - full >= 0.5 ? 1 : 0
  const empty = 5 - full - half
  const stars = []
  for (let i = 0; i < full; i++) stars.push('star')
  if (half) stars.push('star')
  for (let i = 0; i < empty; i++) stars.push('star')
  // simpler: render by index
  const items = []
  for (let i = 1; i <= 5; i++) {
    if (i <= full) items.push('fill')
    else if (i === full + 1 && half) items.push('half')
    else items.push('empty')
  }
  return (
    <View style={styles.row}>
      {items.map((t, idx) => (
        <Feather
          key={idx}
          name={t === 'fill' ? 'star' : t === 'half' ? 'star' : 'star'}
          size={size}
          color={colors.amber}
          style={[styles.star, t === 'empty' ? styles.empty : null]}
        />
      ))}
      <Text style={styles.text}>{r.toFixed(1)}</Text>
    </View>
  )
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  star: { marginRight: 2 },
  empty: { opacity: 0.4 },
  text: { marginLeft: 4, fontSize: 12, color: colors.gray[700] },
})
