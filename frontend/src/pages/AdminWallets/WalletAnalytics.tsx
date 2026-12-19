import { motion } from 'framer-motion'
import { PieChart, Pie, Cell, Tooltip, ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid } from 'recharts'

interface AnalyticsData {
  total_wallets: number
  total_balance: string
  status_distribution: Record<string, number>
  transactions_today: number
  transaction_volume_today: string
  transactions_this_week: number
  transaction_volume_week: string
  transactions_this_month: number
  transaction_volume_month: string
}

const STATUS_COLORS: Record<string, string> = {
  active: '#10b981',
  locked: '#ef4444',
  frozen: '#3b82f6',
  withdrawals_suspended: '#f97316',
}

const STATUS_LABELS: Record<string, string> = {
  active: 'Active',
  locked: 'Locked',
  frozen: 'Frozen',
  withdrawals_suspended: 'Withdrawals Suspended',
}

export default function WalletAnalytics({ data }: { data: AnalyticsData | undefined }) {
  if (!data) return null

  const pieData = Object.entries(data.status_distribution).map(([status, count]) => ({
    name: STATUS_LABELS[status] || status,
    value: count,
    color: STATUS_COLORS[status] || '#64748b',
  }))

  const volData = [
    { name: 'Today', count: data.transactions_today, volume: parseFloat(data.transaction_volume_today) },
    { name: 'This Week', count: data.transactions_this_week, volume: parseFloat(data.transaction_volume_week) },
    { name: 'This Month', count: data.transactions_this_month, volume: parseFloat(data.transaction_volume_month) },
  ]

  const total = pieData.reduce((s, d) => s + d.value, 0)

  return (
    <motion.div
      className="ad-wl-analytics-grid"
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3 }}
    >
      <div className="ad-wl-chart-card">
        <div className="ad-wl-chart-title">Wallet Status Distribution</div>
        <ResponsiveContainer width="100%" height={240}>
          <PieChart>
            <Pie data={pieData} cx="50%" cy="50%" innerRadius={60} outerRadius={90} dataKey="value" stroke="none">
              {pieData.map((entry, i) => (
                <Cell key={i} fill={entry.color} />
              ))}
            </Pie>
            <Tooltip
              contentStyle={{ background: '#1e293b', border: '1px solid #334155', borderRadius: 8, fontSize: 12 }}
              formatter={(value: any, name: any) => [`${value} wallets`, name]}
            />
          </PieChart>
        </ResponsiveContainer>
        <div style={{ display: 'flex', justifyContent: 'center', gap: 16, flexWrap: 'wrap', marginTop: 8 }}>
          {pieData.map((d) => (
            <div key={d.name} style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 11, color: '#94a3b8' }}>
              <span style={{ width: 8, height: 8, borderRadius: '50%', background: d.color }} />
              {d.name}: {total > 0 ? Math.round((d.value / total) * 100) : 0}%
            </div>
          ))}
        </div>
      </div>

      <div className="ad-wl-chart-card">
        <div className="ad-wl-chart-title">Transaction Volume</div>
        <ResponsiveContainer width="100%" height={240}>
          <BarChart data={volData}>
            <CartesianGrid strokeDasharray="3 3" stroke="#1a2332" />
            <XAxis dataKey="name" tick={{ fill: '#64748b', fontSize: 11 }} axisLine={false} tickLine={false} />
            <YAxis tick={{ fill: '#64748b', fontSize: 11 }} axisLine={false} tickLine={false} />
            <Tooltip
              contentStyle={{ background: '#1e293b', border: '1px solid #334155', borderRadius: 8, fontSize: 12 }}
              formatter={(value: any) => [`₦${Number(value).toLocaleString('en-US', { minimumFractionDigits: 2 })}`, 'Volume']}
            />
            <Bar dataKey="volume" fill="#06b6d4" radius={[4, 4, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </motion.div>
  )
}
