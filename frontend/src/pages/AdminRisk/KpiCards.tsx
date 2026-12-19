import { AlertTriangle, Flag, Ban, ShieldAlert } from 'lucide-react'

interface KpiData {
  total_flagged: number
  open_alerts: number
  failed_logins_24h: number
  high_risk_users: number
}

interface Props {
  data: KpiData | null
}

const ITEMS = [
  { key: 'total_flagged' as const, label: 'Flagged Users', icon: Flag, iconClass: 'risk-kpi-icon-critical' },
  { key: 'open_alerts' as const, label: 'Open Alerts', icon: AlertTriangle, iconClass: 'risk-kpi-icon-warning' },
  { key: 'failed_logins_24h' as const, label: 'Failed Logins (24h)', icon: Ban, iconClass: 'risk-kpi-icon-muted' },
  { key: 'high_risk_users' as const, label: 'High-Risk Users', icon: ShieldAlert, iconClass: 'risk-kpi-icon-info' },
]

export default function KpiCards({ data }: Props) {
  if (!data) return null
  return (
    <div className="risk-kpi-grid">
      {ITEMS.map(({ key, label, icon: Icon, iconClass }) => (
        <div key={key} className="risk-kpi-card">
          <div className={`risk-kpi-icon ${iconClass}`}><Icon size={20} /></div>
          <div className="risk-kpi-info">
            <h3>{data[key].toLocaleString()}</h3>
            <p>{label}</p>
          </div>
        </div>
      ))}
    </div>
  )
}
