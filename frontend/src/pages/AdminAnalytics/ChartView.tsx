import { useCallback, useMemo, type ReactNode } from 'react'
import {
  AreaChart, Area, BarChart, Bar, ComposedChart, Line,
  XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend,
} from 'recharts'
import { motion } from 'framer-motion'

interface ChartDatum {
  key: string
  count?: number
  total?: string
  open?: number
  matched?: number
  accepted?: number
  completed?: number
  cancelled?: number
  pending?: number
  rejected?: number
  withdrawn?: number
  locked_count?: number
  locked_volume?: string
  released_count?: number
  released_volume?: string
  buyers?: number
  sellers?: number
  order_commissions?: string
  seller_contact_fees?: string
  buyer_contact_fees?: string
  reel_post_fees?: string
  reel_comment_fees?: string
  deposit_vol?: string
  withdrawal_vol?: string
  escrow_lock_vol?: string
  escrow_release_vol?: string
  demands_created?: number
  offers_received?: number
  orders_created?: number
  escrows_funded?: number
  escrows_released?: number
  demand_to_offer_rate?: number
  demand_to_order_rate?: number
  demand_to_release_rate?: number
}

interface ChartConfig {
  title: string
  metric: string
  full?: boolean
  render: (data: ChartDatum[]) => ReactNode
}

const AXIS_STYLE = { fontSize: 10, fill: '#64748b' }
const GRID_STYLE = '#e8edf4'

function fmtNum(n: number) { return n.toLocaleString() }
function fmtNgn(s: string) {
  const n = parseFloat(s)
  return '₦' + n.toLocaleString('en-US', { minimumFractionDigits: 2 })
}

function ChartTooltip({ active, payload, label, formatter }: any) {
  if (!active || !payload?.length) return null
  return (
    <div className="aa-tooltip">
      <div className="aa-tooltip-label">{label}</div>
      {payload.map((entry: any, i: number) => (
        <div key={i} className="aa-tooltip-row" style={{ color: entry.color }}>
          {entry.name}: {formatter ? formatter(entry.value, entry.name) : entry.value}
        </div>
      ))}
    </div>
  )
}

export default function ChartViews({
  data,
  onDrillDown,
}: {
  data: Record<string, ChartDatum[]>
  onDrillDown?: (metric: string, key: string) => void
}) {
  const handleClick = useCallback((metric: string, entry: any) => {
    if (onDrillDown && entry?.key) {
      onDrillDown(metric, entry.key)
    }
  }, [onDrillDown])

  const charts: ChartConfig[] = useMemo(() => [
    {
      title: 'Demand Growth', metric: 'demands', full: false,
      render: (d: ChartDatum[]) => (
        <ResponsiveContainer width="100%" height={220}>
          <AreaChart data={d} onClick={(e: any) => e?.activePayload && handleClick('demands', e.activePayload[0]?.payload)}>
            <defs><linearGradient id="aaDgFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#10B981" stopOpacity={0.3} /><stop offset="100%" stopColor="#10B981" stopOpacity={0} /></linearGradient></defs>
            <CartesianGrid strokeDasharray="3 3" stroke={GRID_STYLE} vertical={false} />
            <XAxis dataKey="key" tick={AXIS_STYLE} axisLine={false} tickLine={false} />
            <YAxis tick={AXIS_STYLE} axisLine={false} tickLine={false} />
            <Tooltip content={<ChartTooltip formatter={(v: number) => fmtNum(v)} />} />
            <Area type="monotone" dataKey="count" name="Total" stroke="#10B981" strokeWidth={2} fill="url(#aaDgFill)" dot={false} cursor="pointer" />
          </AreaChart>
        </ResponsiveContainer>
      ),
    },
    {
      title: 'Offer Activity', metric: 'offers', full: false,
      render: (d: ChartDatum[]) => (
        <ResponsiveContainer width="100%" height={220}>
          <BarChart data={d} barGap={3} barCategoryGap="20%" onClick={(e: any) => e?.activePayload && handleClick('offers', e.activePayload[0]?.payload)}>
            <CartesianGrid strokeDasharray="3 3" stroke={GRID_STYLE} vertical={false} />
            <XAxis dataKey="key" tick={AXIS_STYLE} axisLine={false} tickLine={false} />
            <YAxis tick={AXIS_STYLE} axisLine={false} tickLine={false} />
            <Tooltip content={<ChartTooltip formatter={(v: number) => fmtNum(v)} />} />
            <Legend wrapperStyle={{ fontSize: 10, paddingTop: 4, color: '#94a3b8' }} iconType="rect" />
            <Bar dataKey="pending" name="Pending" fill="#F59E0B" radius={[3, 3, 0, 0]} maxBarSize={18} cursor="pointer" />
            <Bar dataKey="accepted" name="Accepted" fill="#10B981" radius={[3, 3, 0, 0]} maxBarSize={18} cursor="pointer" />
            <Bar dataKey="rejected" name="Rejected" fill="#EF4444" radius={[3, 3, 0, 0]} maxBarSize={18} cursor="pointer" />
          </BarChart>
        </ResponsiveContainer>
      ),
    },
    {
      title: 'Escrow Volume', metric: 'escrows', full: false,
      render: (d: ChartDatum[]) => (
        <ResponsiveContainer width="100%" height={220}>
          <AreaChart data={d} onClick={(e: any) => e?.activePayload && handleClick('escrows', e.activePayload[0]?.payload)}>
            <defs>
              <linearGradient id="aaEvLock" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#8B5CF6" stopOpacity={0.3} /><stop offset="100%" stopColor="#8B5CF6" stopOpacity={0} /></linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" stroke={GRID_STYLE} vertical={false} />
            <XAxis dataKey="key" tick={AXIS_STYLE} axisLine={false} tickLine={false} />
            <YAxis tick={AXIS_STYLE} axisLine={false} tickLine={false} tickFormatter={(v) => '₦' + (v / 1000).toFixed(0) + 'k'} />
            <Tooltip content={<ChartTooltip formatter={(v: string, n: string) => n.includes('volume') ? fmtNgn(v) : v} />} />
            <Legend wrapperStyle={{ fontSize: 10, paddingTop: 4, color: '#94a3b8' }} iconType="line" />
            <Area type="monotone" dataKey="locked_volume" name="Locked Volume" stroke="#8B5CF6" strokeWidth={2} fill="url(#aaEvLock)" dot={false} cursor="pointer" />
            <Area type="monotone" dataKey="released_volume" name="Released Volume" stroke="#06B6D4" strokeWidth={2} fill="none" dot={false} cursor="pointer" />
          </AreaChart>
        </ResponsiveContainer>
      ),
    },
    {
      title: 'Wallet Transactions', metric: 'wallets', full: false,
      render: (d: ChartDatum[]) => (
        <ResponsiveContainer width="100%" height={220}>
          <BarChart data={d} barGap={3} barCategoryGap="20%" onClick={(e: any) => e?.activePayload && handleClick('wallets', e.activePayload[0]?.payload)}>
            <CartesianGrid strokeDasharray="3 3" stroke={GRID_STYLE} vertical={false} />
            <XAxis dataKey="key" tick={AXIS_STYLE} axisLine={false} tickLine={false} />
            <YAxis tick={AXIS_STYLE} axisLine={false} tickLine={false} />
            <Tooltip content={<ChartTooltip formatter={(v: any, n: string) => n === 'total' ? fmtNgn(v) : fmtNum(v)} />} />
            <Legend wrapperStyle={{ fontSize: 10, paddingTop: 4, color: '#94a3b8' }} iconType="rect" />
            <Bar dataKey="count" name="Count" fill="#6366F1" radius={[3, 3, 0, 0]} maxBarSize={18} cursor="pointer" />
          </BarChart>
        </ResponsiveContainer>
      ),
    },
    {
      title: 'User Acquisition', metric: 'users', full: false,
      render: (d: ChartDatum[]) => (
        <ResponsiveContainer width="100%" height={220}>
          <BarChart data={d} barGap={3} barCategoryGap="20%" onClick={(e: any) => e?.activePayload && handleClick('users', e.activePayload[0]?.payload)}>
            <CartesianGrid strokeDasharray="3 3" stroke={GRID_STYLE} vertical={false} />
            <XAxis dataKey="key" tick={AXIS_STYLE} axisLine={false} tickLine={false} />
            <YAxis tick={AXIS_STYLE} axisLine={false} tickLine={false} />
            <Tooltip content={<ChartTooltip formatter={(v: number) => fmtNum(v)} />} />
            <Legend wrapperStyle={{ fontSize: 10, paddingTop: 4, color: '#94a3b8' }} iconType="rect" />
            <Bar dataKey="buyers" name="Buyers" fill="#3B82F6" radius={[3, 3, 0, 0]} maxBarSize={18} cursor="pointer" />
            <Bar dataKey="sellers" name="Sellers" fill="#F59E0B" radius={[3, 3, 0, 0]} maxBarSize={18} cursor="pointer" />
          </BarChart>
        </ResponsiveContainer>
      ),
    },
    {
      title: 'Platform Revenue', metric: 'revenue', full: false,
      render: (d: ChartDatum[]) => (
        <ResponsiveContainer width="100%" height={220}>
          <ComposedChart data={d} onClick={(e: any) => e?.activePayload && handleClick('revenue', e.activePayload[0]?.payload)}>
            <CartesianGrid strokeDasharray="3 3" stroke={GRID_STYLE} vertical={false} />
            <XAxis dataKey="key" tick={AXIS_STYLE} axisLine={false} tickLine={false} />
            <YAxis tick={AXIS_STYLE} axisLine={false} tickLine={false} tickFormatter={(v) => '₦' + v.toFixed(0)} />
            <Tooltip content={<ChartTooltip formatter={(v: string) => fmtNgn(v)} />} />
            <Legend wrapperStyle={{ fontSize: 10, paddingTop: 4, color: '#94a3b8' }} iconType="rect" />
            <Bar dataKey="order_commissions" name="Order Commissions" fill="#818cf8" radius={[3, 3, 0, 0]} maxBarSize={18} cursor="pointer" />
            <Bar dataKey="seller_contact_fees" name="Seller Contact Fees" fill="#22c55e" radius={[3, 3, 0, 0]} maxBarSize={18} cursor="pointer" />
            <Bar dataKey="buyer_contact_fees" name="Buyer Contact Fees" fill="#38bdf8" radius={[3, 3, 0, 0]} maxBarSize={18} cursor="pointer" />
            <Bar dataKey="reel_post_fees" name="Reel Posting Fees" fill="#f59e0b" radius={[3, 3, 0, 0]} maxBarSize={18} cursor="pointer" />
            <Bar dataKey="reel_comment_fees" name="Reel Comment Fees" fill="#f472b6" radius={[3, 3, 0, 0]} maxBarSize={18} cursor="pointer" />
            <Line type="monotone" dataKey="total" name="Total" stroke="#10B981" strokeWidth={2} dot={false} cursor="pointer" />
          </ComposedChart>
        </ResponsiveContainer>
      ),
    },
    {
      title: 'Conversion Funnel', metric: 'conversion', full: true,
      render: (d: ChartDatum[]) => (
        <ResponsiveContainer width="100%" height={240}>
          <ComposedChart data={d}>
            <CartesianGrid strokeDasharray="3 3" stroke={GRID_STYLE} vertical={false} />
            <XAxis dataKey="key" tick={AXIS_STYLE} axisLine={false} tickLine={false} />
            <YAxis yAxisId="left" tick={AXIS_STYLE} axisLine={false} tickLine={false} />
            <YAxis yAxisId="right" orientation="right" tick={AXIS_STYLE} axisLine={false} tickLine={false} tickFormatter={(v) => v + '%'} domain={[0, 100]} />
            <Tooltip content={<ChartTooltip formatter={(v: any, n: string) => n.includes('rate') ? v + '%' : fmtNum(v)} />} />
            <Legend wrapperStyle={{ fontSize: 10, paddingTop: 4, color: '#94a3b8' }} iconType="rect" />
            <Bar yAxisId="left" dataKey="demands_created" name="Demands" fill="#10B981" radius={[3, 3, 0, 0]} maxBarSize={14} />
            <Bar yAxisId="left" dataKey="offers_received" name="+ Offers" fill="#3B82F6" radius={[3, 3, 0, 0]} maxBarSize={14} />
            <Bar yAxisId="left" dataKey="orders_created" name="+ Orders" fill="#F59E0B" radius={[3, 3, 0, 0]} maxBarSize={14} />
            <Bar yAxisId="left" dataKey="escrows_funded" name="+ Funded" fill="#8B5CF6" radius={[3, 3, 0, 0]} maxBarSize={14} />
            <Bar yAxisId="left" dataKey="escrows_released" name="+ Released" fill="#06B6D4" radius={[3, 3, 0, 0]} maxBarSize={14} />
            <Line yAxisId="right" type="monotone" dataKey="demand_to_release_rate" name="Release Rate" stroke="#F43F5E" strokeWidth={2} dot={false} />
          </ComposedChart>
        </ResponsiveContainer>
      ),
    },
  ], [handleClick])

  return (
    <div className="aa-charts-grid">
      {charts.map((chart, i) => (
        <motion.div
          key={chart.metric}
          className={`aa-chart-card ${chart.full ? 'aa-chart-full' : ''}`}
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.35, delay: 0.3 + i * 0.06, ease: 'easeOut' }}
        >
          <h3 className="aa-chart-title">
            {chart.title}
            <span className="aa-chart-drill-hint">click data points to drill down</span>
          </h3>
          {chart.render(data[chart.metric] ?? [])}
        </motion.div>
      ))}
    </div>
  )
}
