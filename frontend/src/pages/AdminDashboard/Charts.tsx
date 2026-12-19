import { useMemo } from 'react'
import { motion } from 'framer-motion'
import {
  AreaChart, Area, BarChart, Bar, ComposedChart, Line, XAxis, YAxis,
  CartesianGrid, Tooltip, ResponsiveContainer, Legend,
} from 'recharts'
import { cn } from '../../lib/utils'

interface ChartDatum {
  month: string
  count?: number
  submitted?: number
  accepted?: number
  locked?: string
  released?: string
  buyers?: number
  sellers?: number
  volume?: string
}

interface ChartsProps {
  data: Record<string, ChartDatum[]> | undefined
}

function fmt(n: number) { return n.toLocaleString() }

function fmtNgn(s: string) {
  const n = parseFloat(s)
  return '₦' + n.toLocaleString('en-US', { minimumFractionDigits: 2 })
}

function CustomTooltip({ active, payload, label, formatter }: any) {
  if (!active || !payload?.length) return null
  return (
    <div className="ad-chart-tooltip">
      <div className="ad-chart-tooltip-label">{label}</div>
      {payload.map((entry: any, i: number) => (
        <div key={i} className="ad-chart-tooltip-row" style={{ color: entry.color }}>
          {entry.name}: {formatter ? formatter(entry.value, entry.name) : entry.value}
        </div>
      ))}
    </div>
  )
}

export default function Charts({ data }: ChartsProps) {
  const charts = useMemo(() => [
    {
      title: 'Demand Growth', key: 'demand_growth', full: false,
      render: (d: ChartDatum[]) => (
        <ResponsiveContainer width="100%" height={240}>
          <AreaChart data={d}>
            <defs>
              <linearGradient id="dgFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#10B981" stopOpacity={0.25} />
                <stop offset="100%" stopColor="#10B981" stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" stroke="#e8edf4" vertical={false} />
            <XAxis dataKey="month" tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
            <YAxis tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
            <Tooltip content={<CustomTooltip formatter={(v: number) => fmt(v)} />} />
            <Area type="monotone" dataKey="count" name="New Demands" stroke="#10B981" strokeWidth={2.5} fill="url(#dgFill)" dot={false} />
          </AreaChart>
        </ResponsiveContainer>
      ),
    },
    {
      title: 'Offer Activity', key: 'offer_activity', full: false,
      render: (d: ChartDatum[]) => (
        <ResponsiveContainer width="100%" height={240}>
          <BarChart data={d} barGap={4} barCategoryGap="20%">
            <CartesianGrid strokeDasharray="3 3" stroke="#e8edf4" vertical={false} />
            <XAxis dataKey="month" tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
            <YAxis tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
            <Tooltip content={<CustomTooltip formatter={(v: number) => fmt(v)} />} />
            <Legend wrapperStyle={{ fontSize: 11, paddingTop: 4 }} />
            <Bar dataKey="submitted" name="Submitted" fill="#6366F1" radius={[4, 4, 0, 0]} maxBarSize={24} />
            <Bar dataKey="accepted" name="Accepted" fill="#10B981" radius={[4, 4, 0, 0]} maxBarSize={24} />
          </BarChart>
        </ResponsiveContainer>
      ),
    },
    {
      title: 'Escrow Volume', key: 'escrow_volume', full: false,
      render: (d: ChartDatum[]) => (
        <ResponsiveContainer width="100%" height={240}>
          <AreaChart data={d}>
            <defs>
              <linearGradient id="evLock" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#8B5CF6" stopOpacity={0.25} />
                <stop offset="100%" stopColor="#8B5CF6" stopOpacity={0} />
              </linearGradient>
              <linearGradient id="evRel" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#06B6D4" stopOpacity={0.25} />
                <stop offset="100%" stopColor="#06B6D4" stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" stroke="#e8edf4" vertical={false} />
            <XAxis dataKey="month" tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
            <YAxis tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} tickFormatter={(v) => '₦' + (v / 1000).toFixed(0) + 'k'} />
            <Tooltip content={<CustomTooltip formatter={(v: string, n: string) => n === 'locked' || n === 'released' ? fmtNgn(v) : v} />} />
            <Legend wrapperStyle={{ fontSize: 11, paddingTop: 4 }} />
            <Area type="monotone" dataKey="locked" name="Locked" stroke="#8B5CF6" strokeWidth={2.5} fill="url(#evLock)" dot={false} />
            <Area type="monotone" dataKey="released" name="Released" stroke="#06B6D4" strokeWidth={2.5} fill="url(#evRel)" dot={false} />
          </AreaChart>
        </ResponsiveContainer>
      ),
    },
    {
      title: 'User Registrations', key: 'user_registrations', full: false,
      render: (d: ChartDatum[]) => (
        <ResponsiveContainer width="100%" height={240}>
          <BarChart data={d} barGap={4} barCategoryGap="20%">
            <CartesianGrid strokeDasharray="3 3" stroke="#e8edf4" vertical={false} />
            <XAxis dataKey="month" tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
            <YAxis tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
            <Tooltip content={<CustomTooltip formatter={(v: number) => fmt(v)} />} />
            <Legend wrapperStyle={{ fontSize: 11, paddingTop: 4 }} />
            <Bar dataKey="buyers" name="Buyers" fill="#3B82F6" radius={[4, 4, 0, 0]} maxBarSize={24} />
            <Bar dataKey="sellers" name="Sellers" fill="#F59E0B" radius={[4, 4, 0, 0]} maxBarSize={24} />
          </BarChart>
        </ResponsiveContainer>
      ),
    },
    {
      title: 'Marketplace Transactions', key: 'marketplace_transactions', full: true,
      render: (d: ChartDatum[]) => (
        <ResponsiveContainer width="100%" height={260}>
          <ComposedChart data={d}>
            <CartesianGrid strokeDasharray="3 3" stroke="#e8edf4" vertical={false} />
            <XAxis dataKey="month" tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
            <YAxis yAxisId="left" tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
            <YAxis yAxisId="right" orientation="right" tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} tickFormatter={(v) => '₦' + (v / 1000).toFixed(0) + 'k'} />
            <Tooltip content={<CustomTooltip formatter={(v: any, n: string) => n === 'volume' ? fmtNgn(v) : fmt(v)} />} />
            <Legend wrapperStyle={{ fontSize: 11, paddingTop: 4 }} />
            <Bar yAxisId="left" dataKey="count" name="Transaction Count" fill="#6366F1" radius={[4, 4, 0, 0]} maxBarSize={20} />
            <Line yAxisId="right" type="monotone" dataKey="volume" name="Volume" stroke="#F43F5E" strokeWidth={2.5} dot={false} />
          </ComposedChart>
        </ResponsiveContainer>
      ),
    },
  ], [])

  if (!data) return null

  return (
    <div className="ad-charts-grid">
      {charts.map((chart, i) => (
        <motion.div
          key={chart.key}
          className={cn('ad-chart-card', chart.full && 'ad-chart-full')}
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.35, delay: 0.4 + i * 0.08 }}
        >
          <h3 className="ad-chart-title">{chart.title}</h3>
          {chart.render(data[chart.key] ?? [])}
        </motion.div>
      ))}
    </div>
  )
}
