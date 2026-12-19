import { motion } from 'framer-motion'
import { Users, Store, FileText, BadgePercent, ShieldCheck, ArrowLeftRight, Scale, ClipboardCheck } from 'lucide-react'

interface KpiConfig {
  key: string
  icon: any
  gradient: string
  label: string
}

const KPI_CONFIG: KpiConfig[] = [
  { key: 'active_buyers',           icon: Users,          gradient: 'linear-gradient(135deg, #3B82F6, #2563EB)', label: 'Active Buyers' },
  { key: 'active_sellers',          icon: Store,          gradient: 'linear-gradient(135deg, #6366F1, #4F46E5)', label: 'Active Sellers' },
  { key: 'active_demands',          icon: FileText,       gradient: 'linear-gradient(135deg, #10B981, #059669)', label: 'Active Demands' },
  { key: 'active_offers',           icon: BadgePercent,   gradient: 'linear-gradient(135deg, #F59E0B, #D97706)', label: 'Active Offers' },
  { key: 'escrow_funds_held',       icon: ShieldCheck,    gradient: 'linear-gradient(135deg, #8B5CF6, #7C3AED)', label: 'Escrow Funds Held' },
  { key: 'wallet_transactions_today', icon: ArrowLeftRight, gradient: 'linear-gradient(135deg, #06B6D4, #0891B2)', label: 'Transactions Today' },
  { key: 'open_disputes',           icon: Scale,          gradient: 'linear-gradient(135deg, #F43F5E, #E11D48)', label: 'Open Disputes' },
  { key: 'listings_awaiting_review', icon: ClipboardCheck, gradient: 'linear-gradient(135deg, #F97316, #EA580C)', label: 'Pending Review' },
]

function formatKpiValue(key: string, value: number | string): string {
  if (key === 'escrow_funds_held') {
    const n = typeof value === 'string' ? parseFloat(value) : value
    return '₦' + n.toLocaleString('en-US', { minimumFractionDigits: 2 })
  }
  return (value as number).toLocaleString()
}

export default function KpiCards({ data }: { data: Record<string, number | string> | undefined }) {
  return (
    <div className="ad-kpi-grid">
      {KPI_CONFIG.map((cfg, i) => {
        const raw = data?.[cfg.key] ?? 0
        const val = typeof raw === 'string' ? parseFloat(raw) : raw
        const Icon = cfg.icon
        return (
          <motion.div
            key={cfg.key}
            className="ad-kpi-card"
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.3, delay: i * 0.05 }}
          >
            <div className="ad-kpi-icon-wrap" style={{ background: cfg.gradient }}>
              <Icon size={16} strokeWidth={2.5} color="#fff" />
            </div>
            <div className="ad-kpi-label">{cfg.label}</div>
            <div className="ad-kpi-value">{formatKpiValue(cfg.key, val)}</div>
          </motion.div>
        )
      })}
    </div>
  )
}
