import React, { useMemo, useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import Svg, { Circle, Defs, LinearGradient, Path, Polyline, Stop } from 'react-native-svg'

import { colors, radii, spacing } from '../../theme'
import { formatCurrency } from '../../utils/format'
import { buildWalletOverview, WALLET_OVERVIEW_RANGES } from '../../utils/wallet'
import Card from '../common/Card'
import PriceText from '../common/PriceText'

const CHART_HEIGHT = 154
const CHART_PADDING = 12

function BalanceChart({ series }) {
  const [width, setWidth] = useState(0)
  const points = useMemo(() => {
    if (!width || series.length < 2) return []
    const values = series.map((point) => point.value)
    const rawMin = Math.min(...values)
    const rawMax = Math.max(...values)
    const margin = rawMin === rawMax ? Math.max(Math.abs(rawMax) * 0.05, 1) : 0
    const min = rawMin - margin
    const max = rawMax + margin
    const usableWidth = width - CHART_PADDING * 2
    const usableHeight = CHART_HEIGHT - CHART_PADDING * 2
    return series.map((point, index) => ({
      ...point,
      x: CHART_PADDING + (index / (series.length - 1)) * usableWidth,
      y: CHART_PADDING + ((max - point.value) / (max - min)) * usableHeight,
    }))
  }, [series, width])

  const linePoints = points.map((point) => `${point.x},${point.y}`).join(' ')
  const areaPath = points.length
    ? `M ${points[0].x} ${CHART_HEIGHT - CHART_PADDING} ${points
        .map((point) => `L ${point.x} ${point.y}`)
        .join(' ')} L ${points[points.length - 1].x} ${CHART_HEIGHT - CHART_PADDING} Z`
    : ''

  return (
    <View
      style={styles.chart}
      onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
      accessible
      accessibilityLabel={`Wallet balance trend with ${series.length - 1} balance-affecting transactions`}
    >
      {[0, 25, 50, 75, 100].map((position) => (
        <View key={position} style={[styles.gridLine, { top: `${position}%` }]} />
      ))}
      {points.length ? (
        <Svg width={width} height={CHART_HEIGHT} style={styles.chartSvg}>
          <Defs>
            <LinearGradient id="walletChartFill" x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0%" stopColor={colors.primary} stopOpacity={0.18} />
              <Stop offset="100%" stopColor={colors.primary} stopOpacity={0} />
            </LinearGradient>
          </Defs>
          <Path d={areaPath} fill="url(#walletChartFill)" />
          <Polyline
            points={linePoints}
            fill="none"
            stroke={colors.primary}
            strokeWidth={2.5}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <Circle
            cx={points[points.length - 1].x}
            cy={points[points.length - 1].y}
            r={4}
            fill={colors.primary}
            stroke={colors.white}
            strokeWidth={2}
          />
        </Svg>
      ) : null}
    </View>
  )
}

export default function WalletOverviewCard({
  transactions,
  balance,
  rangeKey,
  onRangeChange,
  children,
}) {
  const overview = useMemo(
    () => buildWalletOverview(transactions, balance, rangeKey),
    [transactions, balance, rangeKey]
  )
  const positive = overview.net >= 0
  const changeLabel = overview.change === null
    ? '—'
    : `${overview.change >= 0 ? '+' : ''}${overview.change.toFixed(1)}%`
  const changeNote = !overview.transactions.length
    ? 'No completed activity in this range.'
    : overview.startBalance <= 0
      ? 'Percentage unavailable when the opening balance is zero.'
      : `${overview.transactions.length} balance-affecting ${overview.transactions.length === 1 ? 'transaction' : 'transactions'}.`

  return (
    <Card style={styles.card}>
      <View style={styles.header}>
        <Text style={styles.title}>Wallet Overview</Text>
        <View
          style={[
            styles.changePill,
            {
              backgroundColor: overview.change === null
                ? colors.gray[100]
                : positive ? colors.successBg : colors.dangerBg,
            },
          ]}
        >
          <Text
            style={[
              styles.changeText,
              { color: overview.change === null ? colors.gray[600] : positive ? colors.successDark : colors.danger },
            ]}
          >
            {changeLabel}
          </Text>
        </View>
      </View>

      <View style={styles.rangeRow} accessibilityRole="tablist">
        {WALLET_OVERVIEW_RANGES.map((range) => {
          const selected = range.key === rangeKey
          return (
            <Pressable
              key={range.key}
              accessibilityRole="tab"
              accessibilityState={{ selected }}
              hitSlop={4}
              onPress={() => onRangeChange(range.key)}
              style={[styles.rangeChip, selected && styles.rangeChipSelected]}
            >
              <Text style={[styles.rangeText, selected && styles.rangeTextSelected]}>{range.key}</Text>
            </Pressable>
          )
        })}
      </View>

      <Text style={styles.balanceLabel}>Total balance</Text>
      <PriceText amount={balance ?? '0.00'} decimals={2} size={28} style={styles.balance} />
      <View style={styles.netRow}>
        <Text style={[styles.netAmount, { color: positive ? colors.successDark : colors.danger }]}>
          {`${positive ? '+' : '-'}${formatCurrency(Math.abs(overview.net), { decimals: 2 })}`}
        </Text>
        <Text style={styles.netLabel}>net in this range</Text>
      </View>

      <Text style={styles.trendTitle}>Balance trend</Text>
      {overview.transactions.length ? (
        <BalanceChart series={overview.series} />
      ) : (
        <View style={styles.emptyChart}>
          <Text style={styles.emptyTitle}>No activity to chart</Text>
          <Text style={styles.emptyText}>Completed wallet activity in this range will appear here.</Text>
        </View>
      )}
      <View style={styles.chartLabels}>
        <View>
          <Text style={styles.axisLabel}>Range start</Text>
          <Text style={styles.axisValue}>{formatCurrency(overview.startBalance, { decimals: 2 })}</Text>
        </View>
        <View style={styles.chartLabelRight}>
          <Text style={styles.axisLabel}>Now</Text>
          <Text style={styles.axisValue}>{formatCurrency(balance ?? 0, { decimals: 2 })}</Text>
        </View>
      </View>
      <Text style={styles.changeNote}>{changeNote}</Text>

      {children ? <View style={styles.actions}>{children}</View> : null}
    </Card>
  )
}

const styles = StyleSheet.create({
  card: { marginBottom: 16, padding: 20 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { fontSize: 16, fontWeight: '700', color: colors.gray[900] },
  changePill: { minWidth: 62, paddingHorizontal: 10, paddingVertical: 6, borderRadius: radii.pill, alignItems: 'center' },
  changeText: { fontSize: 12, fontWeight: '700' },
  rangeRow: { flexDirection: 'row', gap: 6, marginTop: 16 },
  rangeChip: {
    flex: 1,
    minHeight: 36,
    borderRadius: radii.sm,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  rangeChipSelected: { borderColor: colors.primary, backgroundColor: colors.primaryLight },
  rangeText: { fontSize: 11, fontWeight: '600', color: colors.gray[600] },
  rangeTextSelected: { color: colors.primaryDark },
  balanceLabel: { fontSize: 12, color: colors.gray[600], marginTop: 20 },
  balance: { marginTop: 4 },
  netRow: { flexDirection: 'row', alignItems: 'baseline', gap: 6, marginTop: 4 },
  netAmount: { fontSize: 13, fontWeight: '700' },
  netLabel: { fontSize: 11, color: colors.gray[500] },
  trendTitle: { fontSize: 13, fontWeight: '700', color: colors.gray[900], marginTop: 20, marginBottom: 10 },
  chart: {
    height: CHART_HEIGHT,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.gray[50],
    overflow: 'hidden',
  },
  gridLine: { position: 'absolute', left: 0, right: 0, borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.gray[200] },
  chartSvg: { position: 'absolute', left: 0, top: 0 },
  emptyChart: {
    height: CHART_HEIGHT,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.gray[50],
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing[4],
  },
  emptyTitle: { fontSize: 13, fontWeight: '700', color: colors.gray[800] },
  emptyText: { fontSize: 12, lineHeight: 18, color: colors.gray[500], textAlign: 'center', marginTop: 6 },
  chartLabels: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 10 },
  chartLabelRight: { alignItems: 'flex-end' },
  axisLabel: { fontSize: 10, color: colors.gray[500] },
  axisValue: { fontSize: 12, fontWeight: '600', color: colors.gray[800], marginTop: 2 },
  changeNote: { fontSize: 11, lineHeight: 16, color: colors.gray[500], marginTop: 10 },
  actions: { flexDirection: 'row', gap: spacing[1], marginTop: spacing[3] },
})
