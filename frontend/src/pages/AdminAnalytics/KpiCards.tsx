import { useEffect, useState, useRef, type ReactNode } from 'react'
import { motion } from 'framer-motion'
import { TrendingUp, Tag, Lock, Wallet, Users, Banknote, GitFork, type LucideIcon } from 'lucide-react'

interface KpiData {
  current: number | string
  previous?: number | string
  change_pct?: number | null
}

interface OverviewData {
  kpis: Record<string, KpiData>
  conversion: Record<string, number>
}

export interface KpiCardProps {
  title: string
  value: string | ReactNode
  icon: LucideIcon
  color: string
  change?: number | null | undefined
  delay?: number
}

const KPI_CONFIG = [
  { key: 'demands', icon: TrendingUp, color: '#10B981', label: 'Demands', fmt: 'number' },
  { key: 'offers', icon: Tag, color: '#F59E0B', label: 'Offers', fmt: 'number' },
  { key: 'escrow_volume', icon: Lock, color: '#8B5CF6', label: 'Escrow Volume', fmt: 'currency' },
  { key: 'wallet_volume', icon: Wallet, color: '#06B6D4', label: 'Wallet Volume', fmt: 'currency' },
  { key: 'user_acquisition', icon: Users, color: '#3B82F6', label: 'New Users', fmt: 'number' },
  { key: 'revenue', icon: Banknote, color: '#F43F5E', label: 'Platform Revenue', fmt: 'currency' },
  { key: 'conversion', icon: GitFork, color: '#F97316', label: 'Conv. Rate', fmt: 'pct' },
]

function fmtValue(val: number | string, fmt: string): string {
  const n = typeof val === 'string' ? parseFloat(val) : val
  if (fmt === 'currency') {
    return '\u20A6' + n.toLocaleString('en-US', { minimumFractionDigits: 2 })
  }
  if (fmt === 'pct') {
    return n.toFixed(1) + '%'
  }
  return n.toLocaleString()
}

function CountUp({ value, fmt }: { value: number; fmt: string }) {
  const [display, setDisplay] = useState(0)
  const raf = useRef<number>(0)
  const startMs = useRef<number>(0)

  useEffect(() => {
    startMs.current = 0
    const duration = Math.min(800, Math.max(300, value * 2))
    const from = 0

    function tick(now: number) {
      if (!startMs.current) startMs.current = now
      const elapsed = now - startMs.current
      const progress = Math.min(elapsed / duration, 1)
      const eased = 1 - Math.pow(1 - progress, 3)
      setDisplay(from + (value - from) * eased)
      if (progress < 1) {
        raf.current = requestAnimationFrame(tick)
      }
    }
    raf.current = requestAnimationFrame(tick)
    return () => { if (raf.current) cancelAnimationFrame(raf.current) }
  }, [value])

  return <>{fmtValue(display, fmt)}</>
}

export function KpiCard({ title, value, icon: Icon, color, change, delay = 0 }: KpiCardProps) {
  return (
    <motion.div
      className="aa-kpi-card"
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, delay, ease: 'easeOut' }}
    >
      <div className="aa-kpi-indicator" style={{ backgroundColor: color }} />
      <div className="aa-kpi-icon-col">
        <div className="aa-kpi-icon" style={{ color }}>
          <Icon size={20} strokeWidth={1.5} />
        </div>
      </div>
      <div className="aa-kpi-divider" />
      <div className="aa-kpi-body">
        <span className="aa-kpi-title">{title}</span>
        <span className="aa-kpi-number">{value}</span>
        {change != null && (
          <span className={`aa-kpi-change2 aa-kpi-change2--${change > 0 ? 'up' : change < 0 ? 'down' : 'flat'}`}>
            {change > 0 ? '\u25B2' : change < 0 ? '\u25BC' : '\u2013'} {Math.abs(change).toFixed(1)}%
          </span>
        )}
      </div>
    </motion.div>
  )
}

export default function KpiCards({ data }: { data: OverviewData | null }) {
  const conv = data?.conversion
  const convRate = conv?.demand_to_order_rate ?? 0

  return (
    <div className="aa-kpi-grid">
      {KPI_CONFIG.map((cfg, i) => {
        if (cfg.key === 'conversion') {
          return (
            <KpiCard
              key={cfg.key}
              title={cfg.label}
              value={fmtValue(convRate, 'pct')}
              icon={cfg.icon}
              color={cfg.color}
              delay={i * 0.05}
              change={undefined}
            />
          )
        }

        const raw = data?.kpis?.[cfg.key]
        if (!raw) return null

        const val = typeof raw.current === 'string' ? parseFloat(raw.current) : (raw.current ?? 0)

        return (
          <KpiCard
            key={cfg.key}
            title={cfg.label}
            value={<CountUp value={val} fmt={cfg.fmt} />}
            icon={cfg.icon}
            color={cfg.color}
            change={raw.change_pct}
            delay={i * 0.05}
          />
        )
      })}
    </div>
  )
}
