import React from 'react'
import { View, Text, StyleSheet } from 'react-native'
import Card from './Card'
import RatingStars from './RatingStars'
import { formatRelativeShort } from '../../utils/format'
import { colors } from '../../theme/colors'

export default function ReviewCard({ review }) {
  if (!review) return null
  const name = review.reviewer_name || review.buyer_name || review.seller_name || 'User'
  const comment = review.comment || ''
  const created = review.created_at || review.date
  return (
    <Card style={styles.card}>
      <View style={styles.header}>
        <Text style={styles.name}>{name}</Text>
        <RatingStars rating={review.rating} size={12} />
      </View>
      {comment ? <Text style={styles.comment}>{comment}</Text> : null}
      {created ? <Text style={styles.meta}>{formatRelativeShort(created)}</Text> : null}
    </Card>
  )
}

const styles = StyleSheet.create({
  card: { marginBottom: 8 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 },
  name: { fontWeight: '600', color: colors.gray[900] },
  comment: { fontSize: 13, color: colors.gray[800], marginBottom: 4 },
  meta: { fontSize: 11, color: colors.gray[500] },
})
