import React from 'react'
import { View, Text, StyleSheet, Pressable } from 'react-native'
import { Feather } from '@expo/vector-icons'
import { Card, StatusBadge } from '../common'
import { formatRelativeShort } from '../../utils/format'
import { colors } from '../../theme/colors'

export default function DisputeCard({ dispute, onPress }) {
  if (!dispute) return null
  const status = colors.disputeStatus[dispute.status]
  return (
    <Pressable onPress={onPress}>
      <Card style={styles.card}>
        <View style={styles.row}>
          <Text style={styles.order}>{dispute.buyer_request_title || 'Buyer demand'}</Text>
          {status ? (
            <StatusBadge label={status.label} bg={status.bg} color={status.color} size="sm" />
          ) : null}
        </View>
        <Text style={styles.reason}>{dispute.reason || 'Dispute'}</Text>
        {dispute.description ? <Text style={styles.desc} numberOfLines={2}>{dispute.description}</Text> : null}
        <View style={styles.metaRow}>
          <Feather name="calendar" size={12} color={colors.gray[500]} />
          <Text style={styles.meta}>{formatRelativeShort(dispute.created_at)}</Text>
        </View>
      </Card>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  card: { marginBottom: 10 },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 },
  order: { fontWeight: '700', color: colors.gray[900] },
  reason: { fontSize: 14, fontWeight: '600', color: colors.gray[800], marginBottom: 4 },
  desc: { fontSize: 12, color: colors.gray[700], marginBottom: 6 },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  meta: { fontSize: 11, color: colors.gray[500] },
})
