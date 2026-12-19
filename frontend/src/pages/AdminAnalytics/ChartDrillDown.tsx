import { useEffect, useState } from 'react'
import { X } from 'lucide-react'
import {
  BarChart, Bar, AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
} from 'recharts'
import { adminService } from '../../services/adminService'

interface DrillDownProps {
  metric: string
  periodKey: string
  onClose: () => void
}

const AXIS_STYLE = { fontSize: 10, fill: '#64748b' }
const GRID_STYLE = '#1e293b'

function ChartTooltip({ active, payload, label }: any) {
  if (!active || !payload?.length) return null
  return (
    <div className="aa-tooltip">
      <div className="aa-tooltip-label">{label}</div>
      {payload.map((entry: any, i: number) => (
        <div key={i} className="aa-tooltip-row" style={{ color: entry.color }}>
          {entry.name}: {typeof entry.value === 'number' ? entry.value.toLocaleString() : entry.value}
        </div>
      ))}
    </div>
  )
}

export default function ChartDrillDown({ metric, periodKey, onClose }: DrillDownProps) {
  const [data, setData] = useState<any[] | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    setLoading(true)
    adminService.analyticsDrillDown({ metric, period_start: periodKey, granularity: 'daily' })
      .then((res: any) => setData(res.data ?? []))
      .catch(() => setData([]))
      .finally(() => setLoading(false))
  }, [metric, periodKey])

  const title = metric.charAt(0).toUpperCase() + metric.slice(1)

  const hasTotal = data?.some(d => d.total !== undefined)
  const hasCount = data?.some(d => d.count !== undefined)
  const chartKey = hasTotal ? 'total' : hasCount ? 'count' : 'count'

  return (
    <div className="aa-modal-overlay" onClick={onClose}>
      <div className="aa-modal" onClick={e => e.stopPropagation()}>
        <div className="aa-modal-header">
          <h2>{title} — Daily Breakdown: {periodKey}</h2>
          <button className="aa-modal-close" onClick={onClose}><X size={16} /></button>
        </div>

        {loading && (
          <div style={{ padding: 40, textAlign: 'center', color: '#64748b', fontSize: 13 }}>Loading…</div>
        )}

        {!loading && (!data || data.length === 0) && (
          <div className="aa-empty-state">No data available for this period.</div>
        )}

        {!loading && data && data.length > 0 && (
          <ResponsiveContainer width="100%" height={300}>
            {hasTotal ? (
              <AreaChart data={data}>
                <defs>
                  <linearGradient id="ddFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#6366F1" stopOpacity={0.25} />
                    <stop offset="100%" stopColor="#6366F1" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke={GRID_STYLE} vertical={false} />
                <XAxis dataKey="key" tick={AXIS_STYLE} axisLine={false} tickLine={false} />
                <YAxis tick={AXIS_STYLE} axisLine={false} tickLine={false} tickFormatter={(v: number) => '₦' + v.toFixed(0)} />
                <Tooltip content={<ChartTooltip />} />
                <Area type="monotone" dataKey="total" name="Total" stroke="#6366F1" strokeWidth={2} fill="url(#ddFill)" />
              </AreaChart>
            ) : (
              <BarChart data={data} barCategoryGap="20%">
                <CartesianGrid strokeDasharray="3 3" stroke={GRID_STYLE} vertical={false} />
                <XAxis dataKey="key" tick={AXIS_STYLE} axisLine={false} tickLine={false} />
                <YAxis tick={AXIS_STYLE} axisLine={false} tickLine={false} />
                <Tooltip content={<ChartTooltip />} />
                <Bar dataKey={chartKey} name="Count" fill="#6366F1" radius={[3, 3, 0, 0]} maxBarSize={20} />
              </BarChart>
            )}
          </ResponsiveContainer>
        )}
      </div>
    </div>
  )
}
