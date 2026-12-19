import React from 'react'
import { View, Text, StyleSheet } from 'react-native'
import { Feather } from '@expo/vector-icons'
import { Card, PriceText } from '../common'
import { formatFullDateTime } from '../../utils/format'
import {
  isDebitTransaction,
  walletTransactionLabel,
  walletTransactionStatusLabel,
} from '../../utils/wallet'
import { colors } from '../../theme/colors'

const TX_ICON = {
  deposit: 'arrow-down-circle',
  withdrawal: 'arrow-up-circle',
  escrow_lock: 'lock',
  escrow_release: 'unlock',
  refund: 'refresh-ccw',
  commission: 'percent',
  admin_credit: 'plus-circle',
  admin_debit: 'minus-circle',
}

export default function WalletTransactionRow({ tx }) {
  if (!tx) return null
  const icon = TX_ICON[tx.type] || 'file-text'
  // Backend amounts are unsigned; the type decides whether money left the
  // wallet. Never infer direction from the amount string.
  const isDebit = isDebitTransaction(tx.type)
  const status = String(tx.status || '').toLowerCase()
  const statusColor = colors.walletTxStatus[status] || colors.gray[500]

  return (
    <Card style={styles.card}>
      <View style={styles.row}>
        <View
          style={[
            styles.iconWrap,
            { backgroundColor: (colors.walletTx[tx.type] || colors.gray[400]) + '22' },
          ]}
        >
          <Feather name={icon} size={16} color={colors.walletTx[tx.type] || colors.gray[700]} />
        </View>
        <View style={styles.info}>
          <Text style={styles.desc}>{walletTransactionLabel(tx)}</Text>
          <Text style={styles.meta} numberOfLines={1}>
            {formatFullDateTime(tx.created_at)}
            {tx.reference ? ` • ${tx.reference}` : ''}
          </Text>
          {status && status !== 'completed' ? (
            <Text style={[styles.status, { color: statusColor }]}>
              {walletTransactionStatusLabel(status)}
            </Text>
          ) : null}
        </View>
        <View style={styles.amountWrap}>
          <Text style={[styles.sign, isDebit ? styles.debit : styles.credit]}>
            {isDebit ? '-' : '+'}
          </Text>
          <PriceText
            amount={tx.amount}
            color={isDebit ? colors.danger : colors.success}
            style={styles.amount}
          />
        </View>
      </View>
    </Card>
  )
}

const styles = StyleSheet.create({
  card: { marginBottom: 8 },
  row: { flexDirection: 'row', alignItems: 'center' },
  iconWrap: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', marginRight: 10 },
  info: { flex: 1 },
  desc: { fontWeight: '600', color: colors.gray[900] },
  meta: { fontSize: 11, color: colors.gray[500], marginTop: 2 },
  status: { fontSize: 10.5, fontWeight: '700', marginTop: 2 },
  amountWrap: { flexDirection: 'row', alignItems: 'center' },
  sign: { fontSize: 14, fontWeight: '700', marginRight: 1 },
  debit: { color: colors.danger },
  credit: { color: colors.success },
  amount: { fontWeight: '700' },
})
